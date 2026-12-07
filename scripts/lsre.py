#!/usr/bin/env python3
"""ORBIS-SETUP01-C-LSRE-001: exact-source snapshot and restore, no network or writes to remote."""
import argparse, hashlib, json, os, pathlib, re, shutil, subprocess, tarfile, tempfile, zipfile
from datetime import datetime, timezone
P = pathlib.Path
SHA = re.compile(r'[0-9a-f]{40}')
MAX_BYTES = 512 * 1024 * 1024

def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args], stderr=subprocess.STDOUT).decode().strip()

def digest(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for b in iter(lambda: f.read(1024*1024), b''): h.update(b)
    return h.hexdigest()

def require(ok, msg):
    if not ok: raise ValueError(msg)

def extract_source(archive, dest):
    # Fail closed on unsupported types, traversal, duplicate paths or oversized contents.
    with tarfile.open(archive, 'r:*') as t:
        seen=set(); total=0
        for m in t:
            name=m.name.rstrip('/')
            p=pathlib.PurePosixPath(name)
            require(name and not p.is_absolute() and all(x not in ('..','.git') for x in p.parts), 'Unsafe archive path')
            require('\\' not in name and name not in seen, 'Duplicate/ambiguous path')
            seen.add(name)
            require(m.isdir() or m.isfile(), 'Unsupported archive member (links/devices not allowed)')
            target=dest.joinpath(*p.parts)
            if m.isdir(): target.mkdir(parents=True, exist_ok=True); continue
            total+=m.size; require(total<=MAX_BYTES,'Source size exceeds limit')
            target.parent.mkdir(parents=True, exist_ok=True)
            with t.extractfile(m) as src, open(target,'xb') as out: shutil.copyfileobj(src,out)
            target.chmod(0o755 if m.mode & 0o111 else 0o644)

def tree_of(root):
    git(root,'init','-q'); git(root,'config','core.autocrlf','false'); git(root,'config','core.filemode','true')
    git(root,'add','-f','--all'); return git(root,'write-tree')

def restore(package, dest, expected_commit, expected_tree):
    require(SHA.fullmatch(expected_commit) and SHA.fullmatch(expected_tree),'Expected remote SHA/tree required')
    require(not dest.exists(),'Destination already exists; never overwrite')
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='lsre-',dir=dest.parent) as td:
        temp=P(td); arc=temp/'source.tar.gz'
        with zipfile.ZipFile(package) as z:
            require(sorted(z.namelist())==['manifest.json','source.tar.gz'],'Unexpected package members')
            require(z.getinfo('manifest.json').file_size<=65536,'Manifest too large')
            require(z.getinfo('source.tar.gz').file_size<=MAX_BYTES,'Source archive too large')
            m=json.loads(z.read('manifest.json'))
            require(m.get('format')=='ORBIS-LSRE-1' and m.get('commit')==expected_commit and m.get('tree')==expected_tree,'Snapshot does not match current remote')
            with z.open('source.tar.gz') as src, arc.open('wb') as out: shutil.copyfileobj(src,out)
        require(digest(arc)==m['source_sha256'],'Source archive checksum mismatch')
        work=temp/'workspace'; work.mkdir(); extract_source(arc,work)
        require(tree_of(work)==expected_tree,'Restored Git tree mismatch')
        lock=work/'package-lock.json'; actual=digest(lock) if lock.is_file() else None
        require(actual==m.get('lock_sha256'),'Lockfile checksum mismatch')
        # Create an honest local-only baseline, not a counterfeit remote commit.
        local=git(work,'-c','user.name=ORBIS Recovery','-c','user.email=recovery@invalid','commit-tree',expected_tree,'-m',f'Local recovery of remote {expected_commit}')
        git(work,'update-ref','refs/heads/recovered',local); git(work,'symbolic-ref','HEAD','refs/heads/recovered')
        require(not git(work,'status','--porcelain'),'Restored source is not clean')
        work.rename(dest)
    print(json.dumps({'status':'PASS','remote_commit':expected_commit,'tree':expected_tree,'local_baseline':local,'lock_sha256':actual,'workspace':str(dest)},indent=2))

def export(repo, out, commit, tree, staged=False):
    require(SHA.fullmatch(commit) and SHA.fullmatch(tree),'Expected SHA/tree required')
    if staged: require(git(repo,'write-tree')==tree,'Index tree mismatch')
    else: require(git(repo,'rev-parse','HEAD')==commit and git(repo,'rev-parse','HEAD^{tree}')==tree and not git(repo,'status','--porcelain'),'Not exact clean checkout')
    # Only tracked tree objects; no .git credentials, node_modules, env files or live data.
    tracked=git(repo,'ls-tree','-r','--name-only',tree).splitlines()
    forbidden=[x for x in tracked if any(p=='.env' or p.startswith('.env.') or p in ('node_modules','.git') for p in P(x).parts) or P(x).suffix.lower() in ('.jks','.keystore','.p12','.pem')]
    require(not forbidden,'Sensitive/tracked dependency paths require manual review')
    require(not out.exists(),'Output already exists')
    with tempfile.TemporaryDirectory(prefix='lsre-export-') as td:
        tmp=P(td); arc=tmp/'source.tar.gz'
        with arc.open('wb') as f: subprocess.run(['git','-C',str(repo),'archive','--format=tar.gz',tree],stdout=f,check=True)
        lock=repo/'package-lock.json'
        m={'format':'ORBIS-LSRE-1','commit':commit,'tree':tree,'source_sha256':digest(arc),'lock_sha256':digest(lock) if lock.is_file() else None,'created_utc':datetime.now(timezone.utc).isoformat(),'tracked_files':len(tracked)}
        candidate=tmp/'candidate.zip'
        with zipfile.ZipFile(candidate,'w',compression=zipfile.ZIP_STORED) as z:
            z.writestr('manifest.json',json.dumps(m,indent=2)+'\n'); z.write(arc,'source.tar.gz')
        restore(candidate,tmp/'verification',commit,tree)
        out.parent.mkdir(parents=True,exist_ok=True); shutil.copyfile(candidate,out)
    print('PACKAGE SHA256:',digest(out))

if __name__=='__main__':
    p=argparse.ArgumentParser(); sub=p.add_subparsers(dest='op',required=True)
    e=sub.add_parser('export');e.add_argument('repo',type=P);e.add_argument('output',type=P);e.add_argument('--commit',required=True);e.add_argument('--tree',required=True);e.add_argument('--staged-verified-tree',action='store_true')
    r=sub.add_parser('restore');r.add_argument('package',type=P);r.add_argument('destination',type=P);r.add_argument('--commit',required=True);r.add_argument('--tree',required=True)
    a=p.parse_args()
    if a.op=='export':export(a.repo,a.output,a.commit,a.tree,a.staged_verified_tree)
    else:restore(a.package,a.destination,a.commit,a.tree)
