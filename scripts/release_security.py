"""Fail-closed image release policy. Reports never print matched secret values."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import tarfile
import urllib.request


def timestamp(value):
    parsed=dt.datetime.fromisoformat(value.replace('Z','+00:00'))
    if parsed.tzinfo is None:raise ValueError('Timezone required')
    return parsed


def fresh(value,now,hours=24):
    age=(now-timestamp(value)).total_seconds()
    if not -300 <= age <= hours*3600:raise ValueError('Stale or future scan evidence')


GO_DB_URL='https://vuln.go.dev/index/db.json'


def collect_go_database(folder):
    # A database can be unchanged for days. Fetch its current version rather
    # than treating its last advisory modification as a download timestamp.
    request=urllib.request.Request(GO_DB_URL,headers={'Cache-Control':'no-cache'})
    with urllib.request.urlopen(request,timeout=30) as response:
        if response.geturl()!=GO_DB_URL:raise ValueError('Unexpected Go database endpoint')
        raw=response.read(4097)
    if len(raw)>4096:raise ValueError('Oversized Go database metadata')
    modified=json.loads(raw)['modified'];timestamp(modified)
    evidence={'url':GO_DB_URL,'checked_utc':dt.datetime.now(dt.timezone.utc).isoformat(),'modified':modified}
    (folder/'govulndb.json').write_text(json.dumps(evidence,indent=2)+'\n')


def validate_go_database(config,evidence,now):
    if not isinstance(evidence,dict) or set(evidence)!={'url','checked_utc','modified'}:
        raise ValueError('Missing official Go database verification')
    if config.get('db')!='https://vuln.go.dev' or evidence['url']!=GO_DB_URL:
        raise ValueError('Untrusted Go database endpoint')
    fresh(evidence['checked_utc'],now)
    modified=timestamp(evidence['modified'])
    if modified>now+dt.timedelta(seconds=300):raise ValueError('Future Go database metadata')
    if timestamp(config['db_last_modified'])!=modified:
        raise ValueError('Scanned Go database differs from freshly retrieved official version')


OPENSSL_BACKPORT_FINGERPRINT = '8f86543c5af12c039508f16966e686e68b54c18d66749cda4b6a8ed1c2e5a539'
OPENSSL_BACKPORT_VERSION = '3.5.7-1~deb13u3+smsflow1'
OPENSSL_BACKPORT_PACKAGES = {'libssl3t64', 'openssl', 'openssl-provider-legacy'}
OPENSSL_BACKPORT_CVES = {
    'CVE-2026-107496', 'CVE-2026-88822', 'CVE-2026-88823',
    'CVE-2026-95691', 'CVE-2026-95692',
}


def evaluate(report,go,policy,image,now,go_db,openssl_fingerprint=None,expected_os="debian"):
    if timestamp(policy['expires_utc']) <= now:raise ValueError('Residual review expired')
    if report.get('SchemaVersion')!=2 or report.get('ArtifactType')!='container_image':
        raise ValueError('Unsupported image report')
    fresh(report['CreatedAt'],now)
    meta=report['Metadata']
    if expected_os not in ('debian','alpine') or meta.get('ImageID')!=image or meta.get('OS',{}).get('Family')!=expected_os:
        raise ValueError('Scan candidate identity or OS differs')
    results=report['Results']
    if not results or not any(r.get('Type')==expected_os for r in results) or not any(r.get('Type')=='gobinary' for r in results):
        raise ValueError('Missing OS or application scan')
    configs=[v['config'] for v in go if 'config' in v]
    sboms=[v['SBOM'] for v in go if 'SBOM' in v]
    if len(configs)!=1 or len(sboms)!=1 or not sboms[0].get('go_version') or not sboms[0].get('modules'):
        raise ValueError('Incomplete Go binary scan')
    config=configs[0]
    if config.get('scanner_name')!='govulncheck' or config.get('scanner_version')!='v1.9.0' or config.get('scan_level')!='package':
        raise ValueError('Wrong Go scanner/version/level')
    validate_go_database(config,go_db,now)
    unused={tuple(v) for v in policy['reviewed_unused_go']}
    aliases={v['osv']['id']:v['osv'].get('aliases',[]) for v in go if isinstance(v.get('osv'),dict)}
    resolved_unused=set()
    for entry in go:
        if 'finding' not in entry:continue
        finding=entry['finding'];trace=finding['trace']
        if not trace or any(frame.get('package') or frame.get('function') for frame in trace):
            raise ValueError('Affected Go package or symbol')
        if any((finding['osv'],frame['module'],frame['version']) not in unused for frame in trace):
            raise ValueError('Unreviewed Go module advisory')
        for frame in trace:
            resolved_unused.add((finding['osv'],frame['module'],frame['version']))
            if config.get('db')=='https://vuln.go.dev':
                resolved_unused.update((alias,frame['module'],frame['version'])
                                       for alias in aliases.get(finding['osv'],[]))
    reviewed={tuple(v) for v in policy['reviewed_high']}
    residual=0
    verified_backports=0
    for result in results:
        if result.get('Secrets'):raise ValueError('Embedded secret detected; see restricted report')
        for vuln in result.get('Vulnerabilities') or []:
            severity=vuln['Severity']
            if severity not in ('UNKNOWN','LOW','MEDIUM','HIGH','CRITICAL'):raise ValueError('Unknown severity schema')
            if severity=='CRITICAL':raise ValueError('Critical image vulnerability')
            identity=(result['Type'],vuln['PkgName'],vuln['InstalledVersion'],vuln['VulnerabilityID'])
            if severity=='HIGH':
                if vuln.get('FixedVersion') or identity not in reviewed:
                    raise ValueError('Fixable or unreviewed high image vulnerability')
                residual+=1
            elif severity=='UNKNOWN':
                if (openssl_fingerprint == OPENSSL_BACKPORT_FINGERPRINT
                        and result['Type'] == 'debian'
                        and vuln['PkgName'] in OPENSSL_BACKPORT_PACKAGES
                        and vuln['InstalledVersion'] == OPENSSL_BACKPORT_VERSION
                        and vuln['VulnerabilityID'] in OPENSSL_BACKPORT_CVES
                        and not vuln.get('FixedVersion')):
                    verified_backports += 1
                    continue
                if ((result['Type']!='gobinary' or (vuln['VulnerabilityID'],vuln['PkgName'],vuln['InstalledVersion']) not in resolved_unused)
                        and identity not in {tuple(v) for v in policy.get('reviewed_unknown',[])}):
                    raise ValueError('Unreviewed unknown-severity vulnerability')
    return {'reviewed_unfixed_high_entries':residual,'affected_go_packages':0,'embedded_secrets':0,'verified_openssl_backport_entries':verified_backports}


def stream_json(path):
    remaining=path.read_text(encoding='utf-8');decoder=json.JSONDecoder();values=[]
    while remaining.strip():
        remaining=remaining.lstrip();value,end=decoder.raw_decode(remaining);values.append(value);remaining=remaining[end:]
    return values


def sha(path):
    with path.open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()


def archive_config(path):
    with tarfile.open(path) as archive:
        manifests=json.load(archive.extractfile('manifest.json'))
        if len(manifests)!=1:raise ValueError('Exactly one saved image required')
        config=archive.extractfile(manifests[0]['Config']).read()
        return 'sha256:'+hashlib.sha256(config).hexdigest(),json.loads(config)


def safe_report(report):
    # Raw scanner output may contain actual secrets and image environment values.
    # Retain reviewable advisory identities and counts, never matched content.
    return {'SchemaVersion':report.get('SchemaVersion'),'CreatedAt':report.get('CreatedAt'),
            'ImageID':report.get('Metadata',{}).get('ImageID'),
            'Results':[{'Type':result.get('Type'),'Class':result.get('Class'),
                        'SecretCount':len(result.get('Secrets') or []),
                        'Vulnerabilities':[{k:v.get(k) for k in ('VulnerabilityID','PkgName',
                            'InstalledVersion','FixedVersion','Severity','Status')} for v in result.get('Vulnerabilities') or []]}
                       for result in report.get('Results') or []]}


def bind_candidate(config,local,identity):
    # Docker's containerd store can identify an image by its manifest/index,
    # rather than the config digest. Bind immutable rootfs and runtime settings
    # from inspection of that exact local ID to the saved archive before push.
    def present(values):return {k:v for k,v in values.items() if v is not None}
    if (local.get('Id')!=identity or local.get('Architecture')!=config.get('architecture')
            or local.get('Os')!=config.get('os')
            or present(local['Config'])!=present(config['config'])
            or local['RootFS']['Type']!=config['rootfs']['type']
            or local['RootFS']['Layers']!=config['rootfs']['diff_ids']):
        raise ValueError('Saved scan candidate differs from local publish image')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['approve','verify','redact','go-db'])
    parser.add_argument('--evidence',type=Path,required=True)
    parser.add_argument('--source')
    parser.add_argument('--local-id')
    parser.add_argument('--expected-os', choices=('debian','alpine'), default='debian')
    parser.add_argument('--policy',type=Path,default=Path(__file__).with_name('release-security-policy.json'))
    args=parser.parse_args();folder=args.evidence
    if args.mode=='go-db':
        collect_go_database(folder);return
    if args.mode=='redact':
        (folder/'trivy-safe.json').write_text(json.dumps(safe_report(json.loads((folder/'trivy.json').read_text())),indent=2)+'\n')
        return
    if not re.fullmatch('[a-f0-9]{40}',args.source) or not re.fullmatch('sha256:[a-f0-9]{64}',args.local_id):
        raise ValueError('Invalid candidate identity')
    names=['whatomate-image.tar','whatomate-binary','trivy.json','govulncheck.json','trivy-db.json','trivy-version.json','local-image.json','govulndb.json']
    backport = folder/'openssl-backport.fingerprint'
    if backport.exists():
        names.append(backport.name)
    hashes={name:sha(folder/name) for name in names}
    hashes['release-policy']=sha(args.policy)
    now=dt.datetime.now(dt.timezone.utc)
    if args.mode=='verify':
        approval=json.loads((folder/'security-approval.json').read_text())
        fresh(approval['checked_utc'],now)
        if approval.get('os')!=args.expected_os or approval['hashes']!=hashes or approval['source']!=args.source or approval['local_id']!=args.local_id:
            raise ValueError('Candidate changed after security approval')
        print('Scanned candidate unchanged');return
    image,config=archive_config(folder/'whatomate-image.tar')
    local=json.loads((folder/'local-image.json').read_text())
    if local.get('Id')!=args.local_id:raise ValueError('Frozen local image identity differs')
    # Classic Docker IDs are the raw config digest: equality binds every config
    # byte and layer cryptographically, without comparing its legacy inspection
    # defaults with OCI fields. Containerd index/manifest IDs need the detailed
    # runtime/rootfs comparison instead. Never weaken that path to a tag match.
    if image!=args.local_id:bind_candidate(config,local,args.local_id)
    if config.get('architecture')!='amd64' or config.get('os')!='linux' or config['config']['Labels'].get('org.opencontainers.image.revision')!=args.source:
        raise ValueError('Wrong candidate platform/source')
    version=json.loads((folder/'trivy-version.json').read_text())
    if version.get('Version')!='0.76.1':raise ValueError('Wrong Trivy version')
    fresh(json.loads((folder/'trivy-db.json').read_text())['UpdatedAt'],now,72)
    policy=json.loads(args.policy.read_text())
    result=evaluate(json.loads((folder/'trivy.json').read_text()),stream_json(folder/'govulncheck.json'),policy,image,now,json.loads((folder/'govulndb.json').read_text()),
                    backport.read_text().strip() if backport.exists() else None, args.expected_os)
    approval={**result,'os':args.expected_os,'checked_utc':now.isoformat(),'source':args.source,'local_id':args.local_id,'config_id':image,'hashes':hashes}
    (folder/'security-approval.json').write_text(json.dumps(approval,indent=2)+'\n')
    print(json.dumps(result))


if __name__=='__main__':main()
