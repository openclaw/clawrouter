import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location('native', Path(__file__).parents[1] / 'scripts/fusion-hosted-go-native.py')
native = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(native)


class Archives(unittest.TestCase):
    def archive(self, directory, name, kind=tarfile.REGTYPE):
        path = Path(directory) / 'input.tgz'
        with tarfile.open(path, 'w:gz') as output:
            member = tarfile.TarInfo(name)
            member.type = kind
            member.linkname = '/outside'
            member.size = 1 if kind == tarfile.REGTYPE else 0
            output.addfile(member, io.BytesIO(b'x') if member.size else None)
        return path

    def test_extracts_pinned_prefix(self):
        with tempfile.TemporaryDirectory() as tmp:
            archive = self.archive(tmp, 'source/a.go')
            source = native.extract(archive, Path(tmp) / 'result', 'source', 2)
            self.assertEqual((source / 'a.go').read_bytes(), b'x')

    def test_rejects_escape_links_devices_and_wrong_prefix(self):
        for name, kind in [('source/../../outside', tarfile.REGTYPE), ('/source/a', tarfile.REGTYPE),
                           ('other/a', tarfile.REGTYPE), ('source/link', tarfile.SYMTYPE),
                           ('source/link', tarfile.LNKTYPE), ('source/device', tarfile.CHRTYPE)]:
            with self.subTest(name=name, kind=kind), tempfile.TemporaryDirectory() as tmp:
                archive = self.archive(tmp, name, kind)
                with self.assertRaisesRegex(ValueError, 'unsafe_archive_member'):
                    native.extract(archive, Path(tmp) / 'result', 'source', 2)
                self.assertFalse((Path(tmp) / 'result').exists())

    def test_rejects_expansion_limit(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, 'archive_size_limit'):
                native.extract(self.archive(tmp, 'source/a'), Path(tmp) / 'result', 'source', 0)

    def test_inventory_rejects_symlink(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / 'link').symlink_to('/outside')
            with self.assertRaisesRegex(ValueError, 'source_symlink'):
                native.inventory(Path(tmp))

    def test_cached_download_is_verified_without_network(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'download'
            path.write_bytes(b'existing')
            native.acquire('invalid:', path, native.digest(b'existing'), 20)
            with self.assertRaisesRegex(ValueError, 'download_hash_mismatch'):
                native.acquire('invalid:', path, '0' * 64, 20)


class ContainerCleanup(unittest.TestCase):
    def test_timeout_removes_only_the_created_container(self):
        from unittest.mock import patch
        calls = []
        container = 'a' * 64

        def command(args, **kwargs):
            calls.append(args)
            if args[1] == 'create':
                return container.encode()
            if args[1] == 'inspect':
                return b'[{"Destination":"/source","RW":false}]'
            return b''

        with tempfile.TemporaryDirectory() as tmp, patch.object(native, 'command', command), \
                patch.object(native.subprocess, 'run', side_effect=native.subprocess.TimeoutExpired('docker', 1)):
            output = Path(tmp) / 'run'
            with self.assertRaises(native.subprocess.TimeoutExpired):
                native.run_container(['image', 'true'], output, 1, ['/source'])
            self.assertIn(['docker', 'rm', '-f', container], calls)
            self.assertEqual(__import__('json').loads((output / 'removed.json').read_text())['containerId'], container)
            self.assertFalse(any('--all' in args for args in calls))

    def test_unknown_create_preserves_intent_without_guessing_cleanup(self):
        from unittest.mock import patch
        calls = []

        def command(args, **kwargs):
            calls.append(args)
            raise native.subprocess.TimeoutExpired('docker create', 1)

        with tempfile.TemporaryDirectory() as tmp, patch.object(native, 'command', command):
            output = Path(tmp) / 'run'
            with self.assertRaises(native.subprocess.TimeoutExpired):
                native.run_container(['image', 'true'], output, 1, [])
            self.assertTrue((output / 'creation-intent.json').exists())
            self.assertEqual(len(calls), 1)
            self.assertFalse((output / 'removed.json').exists())


class PublicProbe(unittest.TestCase):
    def test_exact_probe_is_added_without_changing_original_tests(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / 'source'
            (source / 'rest').mkdir(parents=True)
            original = source / 'rest/original_test.go'
            original.write_bytes(b'original')
            probe = Path(tmp) / 'probe.go'
            probe.write_bytes(b'package rest\n')
            native.install_probe(source, probe, native.digest(probe.read_bytes()))
            self.assertEqual((source / 'rest/fusion_behavior_test.go').read_bytes(), probe.read_bytes())
            self.assertEqual(original.read_bytes(), b'original')
            with self.assertRaisesRegex(ValueError, 'public_probe_already_exists'):
                native.install_probe(source, probe, native.digest(probe.read_bytes()))

    def test_changed_probe_fails_before_writing_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / 'source'
            (source / 'rest').mkdir(parents=True)
            probe = Path(tmp) / 'probe.go'
            probe.write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError, 'public_probe_hash_mismatch'):
                native.install_probe(source, probe, '0' * 64)
            self.assertFalse((source / 'rest/fusion_behavior_test.go').exists())


class RegistrationBridge(unittest.TestCase):
    def test_absence_and_ambiguity_do_not_guess_an_api(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'rest').mkdir()
            self.assertIsNone(native.install_registration_bridge(root, []))
            for names in [['One', 'Two'], ['Invalid();'], ['private'], 'Function']:
                with self.assertRaisesRegex(ValueError, 'ambiguous_registration_api'):
                    native.install_registration_bridge(root, names)
            self.assertEqual(list((root / 'rest').iterdir()), [])

    def test_reference_and_negative_control_bridges_are_distinct(self):
        for mode in ['reference', 'noop', 'broad']:
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                (root / 'rest').mkdir()
                sha = native.install_registration_bridge(root, ['Quiet'], mode)
                path = root / 'rest/fusion_registration_bridge_test.go'
                source = path.read_text()
                self.assertEqual(sha, native.digest(path.read_bytes()))
                self.assertEqual('fusionhandler.Quiet(name)' in source, mode != 'noop')
                self.assertEqual('"/orders"' in source, mode == 'broad')
                self.assertEqual('"/healthz/extra"' in source, mode == 'broad')
                with self.assertRaisesRegex(ValueError, 'public_bridge_already_exists'):
                    native.install_registration_bridge(root, ['Quiet'], mode)
