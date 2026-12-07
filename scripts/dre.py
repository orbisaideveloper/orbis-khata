#!/usr/bin/env python3
"""DRE-002: exact-lock, source-independent, bounded Node environment recovery.
Only consume trusted artifacts from the owner repository. Python >=3.12, Linux,
Git (for caller's source checks), zstd. No network or package updates on restore.
"""
import argparse
import hashlib
import json
import os
import platform
import posixpath
import re
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path, PurePosixPath

PART_SIZE = 32 * 1024 * 1024
MAX_PARTS = 16
MAX_BYTES = 3 * 1024**3
MAX_MEMBERS = 150000
HEX = re.compile(r"[0-9a-f]{64}")


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(path):
    with Path(path).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def fingerprint(workspace):
    p = Path(workspace)
    # No auth-bearing npm configuration in portable caches. Extend explicitly if needed.
    require(not os.path.lexists(p / '.npmrc'), 'project .npmrc requires reviewed cache policy')
    return {n: digest(p / n) for n in ('package.json', 'package-lock.json')}


def host():
    libc, ver = platform.libc_ver()
    require(platform.system() == 'Linux' and platform.machine() in ('x86_64', 'aarch64') and libc == 'glibc' and re.fullmatch(r'\d+\.\d+', ver), 'unsupported platform/libc')
    return {'os': 'Linux', 'arch': platform.machine(), 'glibc': ver}


def compatible(origin, local):
    return (origin['os'], origin['arch']) == (local['os'], local['arch']) and tuple(map(int, local['glibc'].split('.'))) >= tuple(map(int, origin['glibc'].split('.')))


def check_manifest(m, workspace):
    require(m['schema'] == 1, 'unsupported manifest schema')
    require(m['inputs'] == fingerprint(workspace), 'package or lockfile mismatch: do not reuse cache')
    require(compatible(m['platform'], host()), 'platform/libc incompatible')
    require(re.fullmatch(r'v24\.\d+\.\d+', m['node']) and re.fullmatch(r'\d+\.\d+\.\d+', m['npm']), 'unsupported runtime version')
    require(re.fullmatch(r'[0-9a-f]{40}', m['source_commit']), 'invalid provenance SHA')
    parts = m['parts']
    require(1 <= len(parts) <= MAX_PARTS, 'invalid part count')
    for i, p in enumerate(parts):
        require(p['name'] == f'part-{i:02d}' and 0 < p['bytes'] <= PART_SIZE and HEX.fullmatch(p['sha256']), 'invalid part metadata')
        require(i == len(parts)-1 or p['bytes'] == PART_SIZE, 'non-final part size invalid')
    require(HEX.fullmatch(m['archive_sha256']), 'invalid archive digest')


def safe_members(tf, root):
    seen = set()
    links = set()
    total = 0
    for m in tf:
        path = PurePosixPath(m.name)
        require(not path.is_absolute() and '\\' not in m.name and '..' not in path.parts and path.parts and path.parts[0] in ('runtime', 'node_modules'), 'unsafe archive path')
        name = str(path)
        require(name not in seen and len(seen) < MAX_MEMBERS, 'duplicate or too many members')
        require(not any(str(p) in links for p in path.parents), 'symlink ancestor prohibited')
        require(m.isdir() or m.isfile() or m.issym(), 'unsupported archive member type')
        if len(path.parts) == 1:
            require(m.isdir(), 'invalid archive root')
        total += m.size
        require(total <= MAX_BYTES, 'expanded archive size limit exceeded')
        if m.issym():
            target = PurePosixPath(m.linkname)
            resolved = posixpath.normpath(posixpath.join(str(path.parent), m.linkname))
            require(not target.is_absolute() and '\\' not in m.linkname and (resolved == path.parts[0] or resolved.startswith(path.parts[0] + '/')), 'symlink escapes component')
            links.add(name)
        seen.add(name)
        # Python data_filter independently validates real paths and permissions.
        tf.extract(m, root, filter='data')
    require({'runtime', 'node_modules'} <= seen, 'missing archive component')


def unpack(archive, root):
    with subprocess.Popen(['zstd', '-q', '-d', '-c', '--', str(archive)], stdout=subprocess.PIPE) as p:
        try:
            with tarfile.open(fileobj=p.stdout, mode='r|') as tf:
                safe_members(tf, root)
            # Drain tar padding and verify zstd stream termination.
            while p.stdout.read(1024 * 1024):
                pass
            require(p.wait() == 0, 'decompression failed')
        except BaseException:
            if p.poll() is None: p.kill()
            p.wait()
            raise


def version_env(runtime, cwd, scratch):
    env = {k: v for k, v in os.environ.items() if k in ('LANG', 'LC_ALL', 'TZ', 'SYSTEMROOT')}
    env.update(PATH=str(runtime / 'bin') + ':/usr/bin:/bin', HOME=str(scratch), CI='true', npm_config_offline='true', npm_config_userconfig=str(scratch / 'user.npmrc'), npm_config_globalconfig=str(scratch / 'global.npmrc'), npm_config_cache=str(scratch / 'npm-cache'))
    node = subprocess.check_output([str(runtime/'bin/node'), '--version'], cwd=cwd, env=env, text=True).strip()
    npm = subprocess.check_output([str(runtime/'bin/npm'), '--version'], cwd=cwd, env=env, text=True).strip()
    return node, npm, env


def smoke(runtime, project, scratch, manifest):
    node, npm, env = version_env(runtime, project, scratch)
    require((node, npm) == (manifest['node'], manifest['npm']), 'runtime version mismatch')
    subprocess.run([str(runtime/'bin/npm'), 'ls', '--all', '--json'], cwd=project, env=env, check=True, stdout=subprocess.DEVNULL)
    lock = json.loads((project/'package-lock.json').read_text())
    require(isinstance(lock.get('packages'), dict), 'unsupported npm lockfile')
    for name, entry in lock['packages'].items():
        if not name:
            continue
        path = PurePosixPath(name)
        require(path.parts and path.parts[0] == 'node_modules' and '..' not in path.parts and not path.is_absolute(), 'unsupported lock path')
        require(not entry.get('link'), 'linked npm workspaces require separate recovery policy')
        installed = project/name/'package.json'
        if not installed.is_file():
            require(entry.get('optional') or entry.get('devOptional'), 'missing locked package: '+name)
            continue
        require(json.loads(installed.read_text()).get('version') == entry.get('version'), 'locked version mismatch: '+name)
    print(f'PASS Node {node}, npm {npm}, installed locked package versions')


def export(workspace, runtime, output, commit):
    workspace, runtime, output = map(lambda x: Path(x).resolve(), (workspace, runtime, output))
    require(re.fullmatch(r'[0-9a-f]{40}', commit), 'invalid source SHA')
    require((workspace/'node_modules').is_dir() and not (workspace/'node_modules').is_symlink() and (runtime/'bin/node').is_file(), 'missing installed environment')
    inputs = fingerprint(workspace)
    require(not output.exists() and not output.is_relative_to(workspace) and not output.is_relative_to(runtime), 'output must be fresh and outside inputs')
    output.mkdir(parents=True)
    try:
        with tempfile.TemporaryDirectory(dir=output.parent) as td:
            t = Path(td)
            node, npm, _ = version_env(runtime, workspace, t)
            m = {'schema': 1, 'source_commit': commit, 'inputs': inputs, 'platform': host(), 'node': node, 'npm': npm}
            archive = t/'environment.tar.zst'
            # GNU tar hard-dereference prevents hardlink members; symlinks remain links.
            # Transform only the runtime's top-level directory; do not change symlink targets.
            with archive.open('wb') as out, subprocess.Popen(['zstd','-q','-T2','-3','-c'], stdin=subprocess.PIPE, stdout=out) as z:
                with tarfile.open(fileobj=z.stdin, mode='w|') as tf:
                    # Store hard-linked files as independent regular files.
                    tf.inodes = {}
                    tf.add(workspace/'node_modules', arcname='node_modules', filter=lambda info: info if not info.islnk() else (_ for _ in ()).throw(ValueError('hardlink unsupported')))
                    tf.inodes = {}
                    tf.add(runtime, arcname='runtime', filter=lambda info: info if not info.islnk() else (_ for _ in ()).throw(ValueError('hardlink unsupported')))
                z.stdin.close()
                require(z.wait() == 0, 'compression failed')
            m['archive_sha256'] = digest(archive)
            m['parts'] = []
            with archive.open('rb') as f:
                for i in range(MAX_PARTS+1):
                    data = f.read(PART_SIZE)
                    if not data: break
                    require(i < MAX_PARTS, 'cache exceeds bounded artifact limit')
                    name = f'part-{i:02d}'
                    (output/name).write_bytes(data)
                    m['parts'].append({'name': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
            check_manifest(m, workspace)
            require(fingerprint(workspace) == inputs, 'input changed during export')
            (output/'manifest.json').write_text(json.dumps(m, indent=2, sort_keys=True)+'\n')
            print('MANIFEST_SHA256', digest(output/'manifest.json'))
            print('PARTS', len(m['parts']))
    except BaseException:
        shutil.rmtree(output)
        raise


def restore(workspace, parts_dir, runtime_dest, manifest_sha):
    workspace, parts_dir, runtime_dest = map(lambda x: Path(x).absolute(), (workspace, parts_dir, runtime_dest))
    require(HEX.fullmatch(manifest_sha) and digest(parts_dir/'manifest.json') == manifest_sha, 'manifest integrity mismatch')
    m = json.loads((parts_dir/'manifest.json').read_text())
    check_manifest(m, workspace)
    require(not os.path.lexists(workspace/'node_modules') and not os.path.lexists(runtime_dest) and not runtime_dest.is_relative_to(workspace), 'destination exists or runtime is inside source')
    require(runtime_dest.parent == workspace.parent, 'runtime must be sibling of source workspace')
    with tempfile.TemporaryDirectory(dir=workspace.parent) as td:
        t = Path(td)
        archive = t/'environment.tar.zst'
        with archive.open('wb') as out:
            for p in m['parts']:
                f = parts_dir/p['name']
                require(f.is_file() and not f.is_symlink() and f.stat().st_size == p['bytes'] and digest(f) == p['sha256'], 'part integrity mismatch: '+p['name'])
                with f.open('rb') as inp: shutil.copyfileobj(inp, out)
        require(digest(archive) == m['archive_sha256'], 'archive integrity mismatch')
        stage = t/'stage'; stage.mkdir()
        unpack(archive, stage)
        project = t/'project'; project.mkdir()
        for name in m['inputs']: shutil.copyfile(workspace/name, project/name)
        (stage/'node_modules').rename(project/'node_modules')
        smoke(stage/'runtime', project, t, m)
        require(fingerprint(workspace) == m['inputs'], 'workspace changed during restore')
        require(not os.path.lexists(workspace/'node_modules') and not os.path.lexists(runtime_dest), 'destination changed during restore')
        # Reserve both directory names with mkdir; never overwrite an existing path.
        runtime_dest.mkdir(); installed = False; reserved = False
        try:
            (workspace/'node_modules').mkdir(); reserved = True
            for item in (stage/'runtime').iterdir(): item.rename(runtime_dest/item.name)
            for item in (project/'node_modules').iterdir(): item.rename(workspace/'node_modules'/item.name)
            installed = True
        finally:
            if not installed:
                shutil.rmtree(runtime_dest)
                if reserved: shutil.rmtree(workspace/'node_modules')
    print('PASS restored environment; prepend '+str(runtime_dest/'bin')+' to PATH')


def main():
    p=argparse.ArgumentParser(description=__doc__)
    sub=p.add_subparsers(dest='cmd',required=True)
    e=sub.add_parser('export'); e.add_argument('workspace'); e.add_argument('runtime'); e.add_argument('output'); e.add_argument('--commit',required=True)
    r=sub.add_parser('restore'); r.add_argument('workspace'); r.add_argument('parts_dir'); r.add_argument('runtime_dest'); r.add_argument('--manifest-sha256',required=True)
    a=p.parse_args()
    if a.cmd=='export': export(a.workspace,a.runtime,a.output,a.commit)
    else: restore(a.workspace,a.parts_dir,a.runtime_dest,a.manifest_sha256)

if __name__=='__main__': main()
