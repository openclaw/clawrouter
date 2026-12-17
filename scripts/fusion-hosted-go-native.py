"""Offline Go qualification runner. Network is used only by prepare()."""
import hashlib
import json
import os
import re
from pathlib import Path, PurePosixPath
import shutil
import shlex
import subprocess
import sys
import tarfile
import time
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
PROFILES = {'trace': 'go-zero-hosted-qualification.json', 'mapping': 'go-zero-options-qualification.json'}
PROFILE = os.environ.get('FUSION_GO_PROFILE', 'trace')
if PROFILE not in PROFILES:
    raise ValueError('invalid_go_profile')
CONFIG = ROOT / 'benchmarks/fusion' / PROFILES[PROFILE]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def write_json(path, value):
    with path.open('x') as stream:
        json.dump(value, stream, indent=2)
        stream.write('\n')


def command(args, cwd=None, env=None, timeout=600):
    result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, timeout=timeout)
    if result.returncode:
        # Tool output can contain raw tests or credentials; keep it private.
        raise RuntimeError('command_failed:' + Path(args[0]).name)
    return result.stdout


def run_container(args, output, timeout, readonly):
    output.mkdir(exist_ok=True)
    name = 'fusion-hosted-' + uuid.uuid4().hex
    write_json(output / 'creation-intent.json', {'name': name, 'state': 'creating'})
    container = command(['docker', 'create', '--name', name, *args]).decode().strip()
    if len(container) != 64 or any(c not in '0123456789abcdef' for c in container):
        raise ValueError('container_identity_unknown')
    try:
        write_json(output / 'created.json', {'name': name, 'containerId': container})
        mounts = json.loads(command(['docker', 'inspect', '--format', '{{json .Mounts}}', container]))
        for destination in readonly:
            if not any(m['Destination'] == destination and m['RW'] is False for m in mounts):
                raise ValueError('mount_not_readonly')
        with (output / 'stdout').open('xb') as out, (output / 'stderr').open('xb') as err:
            subprocess.run(['docker', 'start', '-a', container], stdout=out, stderr=err, timeout=timeout)
        state = json.loads(command(['docker', 'inspect', '--format', '{{json .State}}', container]))
        if state['Running'] or state['Status'] != 'exited' or state['OOMKilled']:
            raise ValueError('container_incomplete')
        return state['ExitCode']
    finally:
        command(['docker', 'rm', '-f', container], timeout=30)
        if command(['docker', 'ps', '-a', '--filter', 'id=' + container, '--format', '{{.ID}}']).strip():
            raise ValueError('container_cleanup_unverified')
        write_json(output / 'removed.json', {'name': name, 'containerId': container, 'state': 'removed'})


def acquire(url, path, expected, limit):
    if not path.exists():
        with urllib.request.urlopen(url, timeout=60) as response, path.open('xb') as out:
            size = 0
            while block := response.read(1024 * 1024):
                size += len(block)
                if size > limit:
                    raise ValueError('download_size_limit')
                out.write(block)
    if path.is_symlink() or digest(path.read_bytes()) != expected:
        raise ValueError('download_hash_mismatch')


def extract(archive, destination, prefix, limit):
    with tarfile.open(archive) as tar:
        members = tar.getmembers()
        size = 0
        names = set()
        for member in members:
            parts = PurePosixPath(member.name).parts
            if (not parts or parts[0] != prefix or '..' in parts or member.name.startswith('/')
                    or not (member.isfile() or member.isdir()) or member.name in names):
                raise ValueError('unsafe_archive_member')
            names.add(member.name)
            size += member.size
            if size > limit:
                raise ValueError('archive_size_limit')
        destination.mkdir()
        tar.extractall(destination, filter='data')
    return destination / prefix


def inventory(source):
    result = {}
    for path in sorted(source.rglob('*')):
        if path.is_symlink():
            raise ValueError('source_symlink')
        if path.is_file():
            result[path.relative_to(source).as_posix()] = digest(path.read_bytes())
    return result


def go_toolchain(config):
    version = config.get('goVersion', '1.21.13')
    compressed = config.get('goArchiveMaxBytes', 70 * 1024**2)
    expanded = config.get('goExtractMaxBytes', 300 * 1024**2)
    if (not isinstance(version, str) or not re.fullmatch(r'1\.\d{1,2}\.\d{1,2}', version)
            or not isinstance(compressed, int) or not 1024**2 <= compressed <= 256 * 1024**2
            or not isinstance(expanded, int) or not 1024**2 <= expanded <= 1024**3):
        raise ValueError('invalid_go_toolchain')
    return version, compressed, expanded


def prepare(stage, config):
    if os.getuid() == 0 or os.getgid() == 0:
        raise ValueError('nonroot_host_identity_required')
    # A new profile gets one immutable directory. Never resume a partial build.
    stage.mkdir(parents=True, exist_ok=False)
    private = stage / 'private'
    private.mkdir()
    source_zip, dataset, go_zip = [private / name for name in ('source.tgz', 'dataset.jsonl', 'go.tgz')]
    commit, revision = config['baseCommit'], config['binding']['revision']
    acquire('https://codeload.github.com/zeromicro/go-zero/tar.gz/' + commit,
            source_zip, config['sourceArchiveSha256'], 2 * 1024**2)
    acquire('https://huggingface.co/datasets/ByteDance-Seed/Multi-SWE-bench/resolve/'
            + revision + '/go/zeromicro__go-zero_dataset.jsonl', dataset,
            config['binding']['artifactSha256'], 8 * 1024**2)
    go_version, archive_limit, extract_limit = go_toolchain(config)
    acquire('https://go.dev/dl/go' + go_version + '.linux-amd64.tar.gz', go_zip,
            config['goArchiveSha256'], archive_limit)
    source = extract(source_zip, private / 'source-archive', 'go-zero-' + commit, 8 * 1024**2)
    extract(go_zip, private / 'toolchain', 'go', extract_limit)
    rows = [line for line in dataset.read_bytes().splitlines()
            if json.loads(line)['instance_id'] == config['instanceId']]
    if len(rows) != 1 or digest(rows[0]) != config['binding']['rowSha256']:
        raise ValueError('row_hash_mismatch')
    row = json.loads(rows[0])
    if row['base']['sha'] != commit:
        raise ValueError('base_mismatch')
    for field, expected in config['patchSha256'].items():
        if digest(row[field].encode()) != expected:
            raise ValueError('patch_hash_mismatch')
    (private / 'row.json').write_text(json.dumps(row))
    files = inventory(source)
    for path, expected in config['identitySourceFiles'].items():
        if files.get(path) != expected:
            raise ValueError('identity_source_mismatch')
    write_json(private / 'source-files.json', files)
    build = private / 'image'
    build.mkdir()
    inspector_build = ''
    if config['publicContract'].get('kind', 'trace') == 'trace':
        inspector = ROOT / 'scripts/fusion-go-trace-api.go'
        if digest(inspector.read_bytes()) != config['publicContract']['inspectorSha256']:
            raise ValueError('public_inspector_hash_mismatch')
        (build / 'api-inspector.go').write_bytes(inspector.read_bytes())
        inspector_build = ('COPY api-inspector.go /opt/api-inspector.go\n'
            'RUN GOMAXPROCS=2 CGO_ENABLED=0 GOTOOLCHAIN=local GOPROXY=off /opt/go/bin/go build -p=1 '
            '-o /usr/local/bin/fusion-api-inspector /opt/api-inspector.go\n')
    (build / 'Dockerfile').write_text('FROM ' + config['baseImage'] + '\n'
        'RUN apt-get update && apt-get install -y --no-install-recommends '
        'iproute2 openssh-client util-linux ca-certificates && rm -rf /var/lib/apt/lists/*\n'
        'COPY --from=toolchain /go /opt/go\n' + inspector_build
        + 'ENV GOROOT=/opt/go\nENV PATH=/opt/go/bin:$PATH\n')
    tag = 'fusion-hosted-go:' + uuid.uuid4().hex
    command(['docker', 'build', '--platform=linux/amd64', '--build-context',
             'toolchain=' + str(private / 'toolchain'), '-t', tag, str(build)], timeout=900)
    image = command(['docker', 'image', 'inspect', tag, '--format', '{{.Id}}']).decode().strip()
    info = json.loads(command(['docker', 'image', 'inspect', image]))[0]
    if info['Architecture'] != 'amd64' or info['Os'] != 'linux':
        raise ValueError('runtime_architecture_mismatch')
    # Only original source warms dependencies/builds. Never use reference caches.
    modules, cache = private / 'modules', private / 'seed'
    modules.mkdir()
    cache.mkdir()
    environment = ['-e', 'GOTOOLCHAIN=local', '-e', 'CGO_ENABLED=0', '-e', 'GOMAXPROCS=2',
                   '-e', 'GOMODCACHE=/modules', '-e', 'GOCACHE=/cache', '-e', 'GOFLAGS=-mod=readonly -p=1']
    setup_dir = private / 'preparation'
    code = run_container(['--cpus=2', '--memory=2g', '--pids-limit=256',
                     '--mount', 'type=bind,src=' + str(source) + ',dst=/source,readonly',
                     '--mount', 'type=bind,src=' + str(modules) + ',dst=/modules',
                     '--mount', 'type=bind,src=' + str(cache) + ',dst=/cache',
                     '-w', '/source', *environment, image, 'sh', '-ec',
                     'go version; dpkg-query -W; go mod download; go test -exec=/bin/true -run=^$ -vet=off ./...'],
                         setup_dir, 900, ['/source'])
    if code != 0:
        raise ValueError('preparation_failed')
    setup = (setup_dir / 'stdout').read_bytes()
    if not setup.startswith(('go version go' + go_version + ' linux/amd64\n').encode()):
        raise ValueError('go_toolchain_version_mismatch')
    if inventory(source) != files:
        raise ValueError('preparation_changed_source')
    code = run_container(['--mount', 'type=bind,src=' + str(private) + ',dst=/private',
                          image, 'chown', '-R', str(os.getuid()) + ':' + str(os.getgid()),
                          '/private/modules', '/private/seed'], private / 'ownership', 120, [])
    if code != 0:
        raise ValueError('cache_ownership_failed')
    write_json(stage / 'profile.json', {
        'schema': 'fusion.hosted-go-profile.v1', 'configSha256': digest(CONFIG.read_bytes()),
        'nativeSha256': digest(Path(__file__).read_bytes()), 'image': image,
        'networkCheckSha256': digest((ROOT / 'scripts/fusion-hosted-go-network.cjs').read_bytes()),
        'jsonFramingSha256': digest((ROOT / 'scripts/fusion-go-profiles.mjs').read_bytes()),
        'baseImage': config['baseImage'], 'architecture': 'linux/amd64', 'goVersion': go_version,
        'preparationSha256': digest(setup), 'sourceFilesSha256': digest(json.dumps(files, sort_keys=True).encode()),
        'seedSha256': digest(json.dumps(inventory(cache), sort_keys=True).encode()),
        'moduleCacheSha256': digest(json.dumps(inventory(modules), sort_keys=True).encode()),
        'rounds': 2, 'cpus': 2, 'memoryBytes': 2147483648, 'goMaxProcs': 2, 'packageParallelism': 1,
        'modelCalls': 0,
    })


def install_probe(source, probe, expected, target_path='rest/fusion_behavior_test.go'):
    data = probe.read_bytes()
    if digest(data) != expected:
        raise ValueError('public_probe_hash_mismatch')
    relative = PurePosixPath(target_path)
    if relative.is_absolute() or any(part in ('.', '..') for part in relative.parts) or not target_path.endswith('_test.go'):
        raise ValueError('invalid_probe_path')
    target = source / target_path
    if target.exists() or target.is_symlink():
        raise ValueError('public_probe_already_exists')
    target.write_bytes(data)


def install_registration_bridge(source, names, mode='reference'):
    if (not isinstance(names, list) or len(names) > 1
            or any(not isinstance(name, str) or not re.fullmatch(r'[A-Z][A-Za-z0-9_]*', name) for name in names)):
        raise ValueError('ambiguous_registration_api')
    if not names:
        return None
    target = source / 'rest/fusion_registration_bridge_test.go'
    if target.exists() or target.is_symlink():
        raise ValueError('public_bridge_already_exists')
    if mode not in ('reference', 'noop', 'broad'):
        raise ValueError('invalid_bridge_mode')
    if mode == 'noop':
        content = 'package rest\nfunc init() { fusionIgnoreSpanName = func(name string) {} }\n'
    else:
        calls = 'fusionhandler.' + names[0] + '(name)'
        if mode == 'broad':
            calls += '; fusionhandler.' + names[0] + '("/orders"); fusionhandler.' + names[0] + '("/healthz/extra")'
        content = ('package rest\nimport fusionhandler "github.com/zeromicro/go-zero/rest/handler"\n'
                   'func init() { fusionIgnoreSpanName = func(name string) { ' + calls + ' } }\n')
    target.write_text(content)
    return digest(content.encode())


def install_mapping_control(source, mode):
    if mode not in ('contract-noop', 'contract-broad'):
        raise ValueError('invalid_mapping_control')
    target = source / 'core/mapping/fusion_control_test.go'
    if target.exists() or target.is_symlink():
        raise ValueError('mapping_control_already_exists')
    result = 'nil' if mode == 'contract-noop' else 'errors.New("rejected by control")'
    content = 'package mapping_test\n'
    if mode == 'contract-broad':
        content += 'import "errors"\n'
    content += 'func init() { fusionUnmarshal = func([]byte, interface{}) error { return ' + result + ' } }\n'
    target.write_text(content)
    return digest(content.encode())


def validate_candidate(manifest, config, arm):
    if (not isinstance(manifest, dict) or manifest.get('schema') != 'fusion.sealed-go-pair.v1'
            or manifest.get('instanceId') != config['instanceId']
            or manifest.get('baseCommit') != config['baseCommit']
            or set(manifest.get('artifacts', {})) != {'cheap', 'control'}
            or arm not in ('cheap', 'control')):
        raise ValueError('invalid_candidate_manifest')
    candidate = manifest['artifacts'][arm]
    files = candidate.get('files') if isinstance(candidate, dict) else None
    if (not isinstance(files, list) or len(files) != 1 or not isinstance(files[0], dict)
            or set(files[0]) != {'path', 'content'}
            or files[0]['path'] != config.get('candidateEditPath', 'rest/handler/tracinghandler.go')
            or not isinstance(files[0]['content'], str)
            or len(files[0]['content'].encode()) > 65536):
        raise ValueError('invalid_candidate_files')
    return files


def identity_sources(config, canonical=False):
    original = config['identitySourceFiles']
    if not canonical or 'canonicalIdentitySourceFiles' not in config:
        return original
    expected = config['canonicalIdentitySourceFiles']
    if set(expected) != set(original):
        raise ValueError('invalid_canonical_identity_contract')
    return expected


def phase_mounts(result, source, modules, network):
    # Test code owns only /work. Evidence stays outside every writable bind.
    pairs = [(result / 'work', '/work', False), (source, '/work/source', True),
             (modules, '/modules', True), (result / 'passwd', '/etc/passwd', True),
             (network, '/network.cjs', True)]
    args = []
    for path, destination, readonly in pairs:
        args += ['--mount', 'type=bind,src=' + str(path) + ',dst=' + destination
                 + (',readonly' if readonly else '')]
    return args


def phase_container_removed(result):
    try:
        created = json.loads((result / 'created.json').read_text())
        removed = json.loads((result / 'removed.json').read_text())
    except (OSError, ValueError):
        return False
    if not isinstance(created, dict) or not isinstance(removed, dict):
        return False
    container = created.get('containerId')
    return (isinstance(container, str) and re.fullmatch(r'[0-9a-f]{64}', container) is not None
            and isinstance(created.get('name'), str) and bool(created['name'])
            and removed.get('name') == created['name']
            and removed.get('containerId') == container and removed.get('state') == 'removed')


def phase(stage, config, round_number, name, candidate=None):
    candidate_kind = None
    if candidate is not None:
        arm, candidate_kind, candidate_files = candidate
        if arm not in ('cheap', 'control') or candidate_kind not in ('original', 'canonical', 'public'):
            raise ValueError('invalid_candidate_phase')
        if name != 'candidate-' + arm + '-' + candidate_kind:
            raise ValueError('candidate_phase_mismatch')
    if round_number not in ('1', '2') or candidate is None and name not in ('base', 'empty', 'reference', 'original', 'contract-negative', 'contract-reference', 'contract-noop', 'contract-broad'):
        raise ValueError('invalid_phase')
    profile = json.loads((stage / 'profile.json').read_text())
    if profile['nativeSha256'] != digest(Path(__file__).read_bytes()) or profile['configSha256'] != digest(CONFIG.read_bytes()):
        raise ValueError('profile_changed')
    private = stage / 'private'
    original = private / 'source-archive' / ('go-zero-' + config['baseCommit'])
    files = json.loads((private / 'source-files.json').read_text())
    if digest(json.dumps(files, sort_keys=True).encode()) != profile['sourceFilesSha256']:
        raise ValueError('source_inventory_changed')
    if inventory(original) != files:
        raise ValueError('original_source_changed')
    result = private / (round_number + '-' + name)
    result.mkdir()
    source = result / 'source'
    shutil.copytree(original, source)
    row = json.loads((private / 'row.json').read_text())
    if row['base']['sha'] != config['baseCommit']:
        raise ValueError('base_mismatch')
    for field, expected in config['patchSha256'].items():
        if digest(row[field].encode()) != expected:
            raise ValueError('patch_hash_mismatch')
    patch_fields = (['test_patch'] if candidate_kind == 'canonical' else []) if candidate else {'base': [], 'empty': ['test_patch'], 'reference': ['test_patch', 'fix_patch'], 'original': ['fix_patch'], 'contract-negative': [], 'contract-reference': ['fix_patch'], 'contract-noop': ['fix_patch'], 'contract-broad': ['fix_patch']}[name]
    for field in patch_fields:
        patch = result / (field + '.patch')
        patch.write_text(row[field])
        command(['git', 'apply', '--check', str(patch)], cwd=source)
        command(['git', 'apply', str(patch)], cwd=source)
    if candidate is not None:
        for item in candidate_files:
            target = source / item['path']
            if not target.is_file() or target.is_symlink():
                raise ValueError('candidate_target_missing')
            target.write_text(item['content'])
    bridge_hash = None
    api_hash = None
    if name.startswith('contract-') or candidate_kind == 'public':
        install_probe(source, ROOT / config['publicContract'].get('probeFile', 'benchmarks/fusion/probes/gozero-trace-ignore_test.go'),
                      config['publicContract']['sha256'], config['publicContract'].get('testFile', 'rest/fusion_behavior_test.go'))
        if config['publicContract'].get('kind', 'trace') == 'mapping':
            if name in ('contract-noop', 'contract-broad'):
                bridge_hash = install_mapping_control(source, name)
        else:
            api_output = result / 'api-inspection'
            code = run_container(['--network=none', '--read-only', '--cap-drop=ALL',
                                  '--security-opt=no-new-privileges', '--cpus=2', '--memory=2g', '--pids-limit=256',
                                  '--user=' + str(os.getuid()) + ':' + str(os.getgid()), '-e', 'CGO_ENABLED=0',
                                  '--mount', 'type=bind,src=' + str(original) + ',dst=/base,readonly',
                                  '--mount', 'type=bind,src=' + str(source) + ',dst=/source,readonly',
                                  profile['image'], 'fusion-api-inspector', '/base/rest/handler', '/source/rest/handler'],
                                 api_output, 30, ['/base', '/source'])
            data = (api_output / 'stdout').read_bytes()
            if code != 0 or len(data) > 16384:
                raise ValueError('public_api_inspection_failed')
            api_hash = digest(data)
            bridge_hash = install_registration_bridge(source, json.loads(data),
                {'contract-noop': 'noop', 'contract-broad': 'broad'}.get(name, 'reference'))
    materialized = inventory(source)
    for path, expected in identity_sources(config, 'test_patch' in patch_fields).items():
        if materialized.get(path) != expected:
            raise ValueError('phase_identity_source_changed')
    if name == 'original' or candidate_kind == 'original':
        for path, expected in files.items():
            if path.endswith('_test.go') or any(part in ('testdata', 'fixtures') for part in PurePosixPath(path).parts):
                if materialized.get(path) != expected:
                    raise ValueError('original_tests_changed')
    if digest(json.dumps(inventory(private / 'seed'), sort_keys=True).encode()) != profile['seedSha256']:
        raise ValueError('seed_changed')
    if digest(json.dumps(inventory(private / 'modules'), sort_keys=True).encode()) != profile['moduleCacheSha256']:
        raise ValueError('module_cache_changed')
    work = result / 'work'
    work.mkdir()
    launch_started = False
    try:
        shutil.copytree(private / 'seed', work / 'build')
        (work / 'tmp').mkdir()
        uid, gid = os.getuid(), os.getgid()
        (result / 'passwd').write_text('root:x:0:0:root:/root:/bin/sh\n'
                                      + f'fixture:x:{uid}:{gid}:fixture:/work:/bin/sh\n')
        network = ROOT / 'scripts/fusion-hosted-go-network.cjs'
        if digest(network.read_bytes()) != profile['networkCheckSha256']:
            raise ValueError('network_checker_changed')
        args = ['--network=none', '--read-only', '--cap-drop=ALL',
                '--cap-add=NET_ADMIN', '--cap-add=SETUID', '--cap-add=SETGID', '--cap-add=SETPCAP',
                '--security-opt=no-new-privileges', '--cpus=2', '--memory=2g', '--pids-limit=256',
                '--user=0:0', '--tmpfs=/tmp:rw,nosuid,size=256m',
                *phase_mounts(result, source, private / 'modules', network),
                '-w', '/work/source']
        for key, value in {'HOME': '/work', 'TMPDIR': '/work/tmp', 'GOCACHE': '/work/build',
                           'GOMODCACHE': '/modules', 'GOTOOLCHAIN': 'local', 'CGO_ENABLED': '0',
                           'GOMAXPROCS': '2', 'GOFLAGS': '-mod=readonly -p=1', 'GOPROXY': 'off', 'GOSUMDB': 'off',
                           'FIXTURE_UID': str(uid), 'FIXTURE_GID': str(gid)}.items():
            args += ['-e', key + '=' + value]
        test_command = 'node /network.cjs; go version; timeout --signal=KILL 300s go test -json -v -vet=off -count=1 '
        if name.startswith('contract-') or candidate_kind == 'public':
            test_command += '-run ' + shlex.quote(config['publicContract'].get('testPattern', '^TestFusionTraceIgnore$')) + ' ' + shlex.quote(config['publicContract'].get('package', './rest'))
        else:
            test_command += './...'
        args += [profile['image'], 'sh', '-ec',
                 'ip link add dummy0 type dummy; ip addr add 192.0.2.1/32 dev dummy0; ip link set dummy0 up; '
                 f'exec setpriv --reuid={uid} --regid={gid} --clear-groups --inh-caps=-all --ambient-caps=-all '
                 '--bounding-set=-all --no-new-privs sh -ec '
                 + shlex.quote(test_command)]
        started = time.monotonic()
        launch_started = True
        code = run_container(args, result, 330, ['/work/source', '/modules', '/network.cjs', '/etc/passwd'])
        if inventory(source) != materialized:
            raise ValueError('materialized_source_changed')
        write_json(result / 'receipt.json', {'round': int(round_number), 'phase': name,
                   'exitCode': code, 'elapsedMs': round((time.monotonic() - started) * 1000),
                   'profileSha256': digest((stage / 'profile.json').read_bytes()),
                   'candidateFilesSha256': digest(json.dumps(candidate_files, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()) if candidate else None,
                   'apiInspectionSha256': api_hash, 'bridgeSha256': bridge_hash,
                   'stdoutSha256': digest((result / 'stdout').read_bytes()),
                   'stderrSha256': digest((result / 'stderr').read_bytes()),
                   'sourceUnchanged': True, 'sourceReadOnly': True, 'network': 'none', 'cleanupVerified': True})
    finally:
        # Before launch, only this phase owns the workspace. After launch, retain
        # mounts until matching native receipts prove the container was removed.
        if not launch_started or phase_container_removed(result):
            shutil.rmtree(work)


if __name__ == '__main__':
    operation, directory, *rest = sys.argv[1:]
    target = Path(directory).resolve()
    cfg = json.loads(CONFIG.read_text())
    if operation == 'prepare' and not rest:
        prepare(target, cfg)
    elif operation == 'phase' and len(rest) == 2:
        phase(target, cfg, *rest)
    elif operation == 'candidate' and len(rest) == 4:
        arm, kind, manifest_path, expected = rest
        data = Path(manifest_path).read_bytes()
        if digest(data) != expected:
            raise ValueError('candidate_manifest_changed')
        files = validate_candidate(json.loads(data), cfg, arm)
        phase(target, cfg, '1', 'candidate-' + arm + '-' + kind, (arm, kind, files))
    else:
        raise ValueError('invalid_operation')
