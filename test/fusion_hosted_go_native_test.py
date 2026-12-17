import importlib.util
import io
import json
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
    def test_creation_receipt_failure_removes_only_the_created_container(self):
        from unittest.mock import patch
        calls = []
        container = 'a' * 64
        write_json = native.write_json

        def command(args, **kwargs):
            calls.append(args)
            if args[1] == 'create':
                return container.encode()
            return b''

        def write(path, value):
            if path.name == 'created.json':
                raise OSError('creation receipt failed')
            write_json(path, value)

        with tempfile.TemporaryDirectory() as tmp, patch.object(native, 'command', command), \
                patch.object(native, 'write_json', write), patch.object(native.subprocess, 'run') as start:
            output = Path(tmp) / 'run'
            with self.assertRaisesRegex(OSError, 'creation receipt failed'):
                native.run_container(['image', 'true'], output, 1, [])
            start.assert_not_called()
            self.assertEqual([args for args in calls if args[1] == 'rm'],
                             [['docker', 'rm', '-f', container]])
            self.assertTrue((output / 'creation-intent.json').exists())
            self.assertFalse((output / 'created.json').exists())
            self.assertEqual(json.loads((output / 'removed.json').read_text())['containerId'], container)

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


class PhaseWorkspaceCleanup(unittest.TestCase):
    def fixture(self, root):
        stage = root / 'stage'
        private = stage / 'private'
        original = private / 'source-archive/go-zero-base'
        original.mkdir(parents=True)
        (original / 'source.go').write_text('package example\n')
        for name in ('seed', 'modules'):
            (private / name).mkdir()
            (private / name / 'kept').write_text(name)
        files = native.inventory(original)
        (private / 'source-files.json').write_text(json.dumps(files))
        (private / 'row.json').write_text(json.dumps({'base': {'sha': 'base'}}))
        config = {'baseCommit': 'base', 'patchSha256': {}, 'identitySourceFiles': files}
        config_path = root / 'config.json'
        config_path.write_text(json.dumps(config))
        network = root / 'scripts/fusion-hosted-go-network.cjs'
        network.parent.mkdir()
        network.write_text('network check')
        profile = {'nativeSha256': native.digest(Path(native.__file__).read_bytes()),
                   'configSha256': native.digest(config_path.read_bytes()),
                   'sourceFilesSha256': native.digest(json.dumps(files, sort_keys=True).encode()),
                   'seedSha256': native.digest(json.dumps(native.inventory(private / 'seed'), sort_keys=True).encode()),
                   'moduleCacheSha256': native.digest(json.dumps(native.inventory(private / 'modules'), sort_keys=True).encode()),
                   'networkCheckSha256': native.digest(network.read_bytes()), 'image': 'fixture-image'}
        (stage / 'profile.json').write_text(json.dumps(profile))
        return stage, config, config_path, network

    def test_preparation_failure_removes_workspace_and_preserves_seed(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            stage, config, config_path, network = self.fixture(root)
            network.write_text('changed')
            with patch.object(native, 'ROOT', root), patch.object(native, 'CONFIG', config_path), \
                    patch.object(native, 'run_container') as run:
                with self.assertRaisesRegex(ValueError, 'network_checker_changed'):
                    native.phase(stage, config, '1', 'base')
                run.assert_not_called()
            self.assertFalse((stage / 'private/1-base/work').exists())
            self.assertEqual((stage / 'private/seed/kept').read_text(), 'seed')
            self.assertTrue((stage / 'private/1-base/source/source.go').exists())

    def test_partial_build_copy_is_removed_before_launch(self):
        from unittest.mock import patch
        copytree = native.shutil.copytree

        def copy(source, target, *args, **kwargs):
            if Path(target).name == 'build':
                Path(target).mkdir()
                (Path(target) / 'partial').write_text('partial')
                raise OSError('copy interrupted')
            return copytree(source, target, *args, **kwargs)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            stage, config, config_path, _ = self.fixture(root)
            with patch.object(native, 'ROOT', root), patch.object(native, 'CONFIG', config_path), \
                    patch.object(native.shutil, 'copytree', copy), patch.object(native, 'run_container') as run:
                with self.assertRaisesRegex(OSError, 'copy interrupted'):
                    native.phase(stage, config, '1', 'base')
                run.assert_not_called()
            self.assertFalse((stage / 'private/1-base/work').exists())
            self.assertTrue((stage / 'private/seed/kept').exists())

    def test_retired_container_failure_cleans_but_unknown_retirement_retains(self):
        from unittest.mock import patch
        for retired in (False, True):
            with self.subTest(retired=retired), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                stage, config, config_path, _ = self.fixture(root)

                def run(args, output, *rest):
                    receipt = {'name': 'fixture-container', 'containerId': 'a' * 64}
                    (output / 'created.json').write_text(json.dumps(receipt))
                    if retired:
                        (output / 'removed.json').write_text(json.dumps({**receipt, 'state': 'removed'}))
                    raise native.subprocess.TimeoutExpired('docker', 1)

                with patch.object(native, 'ROOT', root), patch.object(native, 'CONFIG', config_path), \
                        patch.object(native, 'run_container', run):
                    with self.assertRaises(native.subprocess.TimeoutExpired):
                        native.phase(stage, config, '1', 'base')
                result = stage / 'private/1-base'
                self.assertEqual((result / 'work/build').exists(), not retired)
                self.assertTrue((result / 'created.json').exists())
                self.assertTrue((stage / 'private/seed/kept').exists())

    def test_success_removes_build_and_temporary_files(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            stage, config, config_path, _ = self.fixture(root)

            def run(args, output, *rest):
                receipt = {'name': 'fixture-container', 'containerId': 'a' * 64}
                for name, value in [('created.json', receipt), ('removed.json', {**receipt, 'state': 'removed'})]:
                    (output / name).write_text(json.dumps(value))
                (output / 'stdout').write_text('passed')
                (output / 'stderr').write_text('')
                (output / 'work/tmp/output').write_text('temporary')
                return 0

            with patch.object(native, 'ROOT', root), patch.object(native, 'CONFIG', config_path), \
                    patch.object(native, 'run_container', run):
                native.phase(stage, config, '1', 'base')
            result = stage / 'private/1-base'
            self.assertFalse((result / 'work').exists())
            self.assertTrue((result / 'receipt.json').exists())
            self.assertEqual((result / 'stdout').read_text(), 'passed')

    def test_retirement_receipt_must_match_the_created_container(self):
        with tempfile.TemporaryDirectory() as tmp:
            result = Path(tmp)
            created = {'name': 'fixture', 'containerId': 'a' * 64}
            (result / 'created.json').write_text(json.dumps(created))
            for value in [{**created, 'containerId': 'b' * 64, 'state': 'removed'},
                          {**created, 'name': 'different', 'state': 'removed'},
                          {**created, 'state': 'running'}, [], None]:
                (result / 'removed.json').write_text(json.dumps(value))
                self.assertFalse(native.phase_container_removed(result))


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


class CandidateFiles(unittest.TestCase):
    def manifest(self):
        item = {'files': [{'path': 'rest/handler/tracinghandler.go', 'content': 'package handler\n'}]}
        return {'schema': 'fusion.sealed-go-pair.v1', 'instanceId': 'task', 'baseCommit': 'base',
                'artifacts': {'cheap': item, 'control': item}}

    def test_exact_existing_source_only(self):
        config = {'instanceId': 'task', 'baseCommit': 'base'}
        self.assertEqual(len(native.validate_candidate(self.manifest(), config, 'cheap')), 1)
        for path in ['../escape', 'rest/handler/tracinghandler_test.go', 'rest/other.go']:
            value = self.manifest()
            value['artifacts']['cheap']['files'][0]['path'] = path
            with self.assertRaisesRegex(ValueError, 'invalid_candidate_files'):
                native.validate_candidate(value, config, 'cheap')

    def test_wrong_task_and_oversized_source_rejected(self):
        config = {'instanceId': 'task', 'baseCommit': 'base'}
        value = self.manifest()
        value['baseCommit'] = 'changed'
        with self.assertRaisesRegex(ValueError, 'invalid_candidate_manifest'):
            native.validate_candidate(value, config, 'cheap')
        value = self.manifest()
        value['artifacts']['cheap']['files'][0]['content'] = '界' * 65536
        with self.assertRaisesRegex(ValueError, 'invalid_candidate_files'):
            native.validate_candidate(value, config, 'cheap')


class EvidenceIsolation(unittest.TestCase):
    def test_only_nested_workspace_is_writable(self):
        result = Path('/stage/private/candidate')
        args = native.phase_mounts(result, result / 'source', Path('/stage/modules'), Path('/runner/network.cjs'))
        mounts = [dict(part.split('=', 1) if '=' in part else (part, True) for part in value.split(','))
                  for value in args[1::2]]
        writable = [mount for mount in mounts if not mount.get('readonly')]
        self.assertEqual(writable, [{'type': 'bind', 'src': str(result / 'work'), 'dst': '/work'}])
        for name in ['stdout', 'stderr', 'receipt.json', 'api-inspection']:
            evidence = result / name
            self.assertFalse(any(evidence.is_relative_to(Path(mount['src'])) for mount in writable))
        self.assertTrue(next(m for m in mounts if m['dst'] == '/work/source')['readonly'])


class MappingProfile(unittest.TestCase):
    def test_profile_selection_is_explicit(self):
        from unittest.mock import patch
        with patch.dict(native.os.environ, {'FUSION_GO_PROFILE': 'mapping'}):
            module = importlib.util.module_from_spec(SPEC)
            SPEC.loader.exec_module(module)
            self.assertEqual(module.CONFIG.name, 'go-zero-options-qualification.json')
        with patch.dict(native.os.environ, {'FUSION_GO_PROFILE': '../other'}):
            module = importlib.util.module_from_spec(SPEC)
            with self.assertRaisesRegex(ValueError, 'invalid_go_profile'):
                SPEC.loader.exec_module(module)

    def test_mapping_control_adapters_reject_opposite_behaviors(self):
        for mode, expected in [('contract-noop', 'return nil'), ('contract-broad', 'return errors.New')]:
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as tmp:
                source = Path(tmp)
                (source / 'core/mapping').mkdir(parents=True)
                sha = native.install_mapping_control(source, mode)
                content = (source / 'core/mapping/fusion_control_test.go').read_text()
                self.assertIn(expected, content)
                self.assertEqual(native.digest(content.encode()), sha)
                with self.assertRaisesRegex(ValueError, 'mapping_control_already_exists'):
                    native.install_mapping_control(source, mode)

    def test_probe_path_stays_in_the_source_tree(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp)
            probe = source / 'probe.go'
            probe.write_text('package mapping_test\n')
            for path in ['../outside_test.go', '/outside_test.go', 'not-go']:
                with self.assertRaisesRegex(ValueError, 'invalid_probe_path'):
                    native.install_probe(source, probe, native.digest(probe.read_bytes()), path)


class CanonicalIdentity(unittest.TestCase):
    def test_only_canonical_phases_use_the_pinned_patched_source(self):
        config = {'identitySourceFiles': {'source_test.go': 'original'},
                  'canonicalIdentitySourceFiles': {'source_test.go': 'patched'}}
        self.assertEqual(native.identity_sources(config), {'source_test.go': 'original'})
        self.assertEqual(native.identity_sources(config, True), {'source_test.go': 'patched'})
        config['canonicalIdentitySourceFiles'] = {}
        with self.assertRaisesRegex(ValueError, 'invalid_canonical_identity_contract'):
            native.identity_sources(config, True)
        del config['canonicalIdentitySourceFiles']
        self.assertEqual(native.identity_sources(config, True), {'source_test.go': 'original'})


class ToolchainProfile(unittest.TestCase):
    def test_default_and_historical_runtime_limits(self):
        self.assertEqual(native.go_toolchain({}), ('1.21.13', 70 * 1024**2, 300 * 1024**2))
        self.assertEqual(native.go_toolchain({'goVersion': '1.17.5', 'goArchiveMaxBytes': 134808667,
            'goExtractMaxBytes': 600 * 1024**2}), ('1.17.5', 134808667, 600 * 1024**2))
        for config in [{'goVersion': '../go'}, {'goVersion': 'latest'}, {'goArchiveMaxBytes': 0},
                       {'goArchiveMaxBytes': 257 * 1024**2}, {'goExtractMaxBytes': 2 * 1024**3}]:
            with self.subTest(config=config), self.assertRaisesRegex(ValueError, 'invalid_go_toolchain'):
                native.go_toolchain(config)
