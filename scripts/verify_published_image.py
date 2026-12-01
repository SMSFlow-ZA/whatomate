"""Bind published amd64 code to the scanned config; permit only bound provenance."""
import argparse,json,re,subprocess

def application_descriptor(index):
    entries=index['manifests']
    candidates=[e for e in entries if e.get('platform')=={'architecture':'amd64','os':'linux'}]
    if len(candidates)!=1:raise ValueError('Exactly one reviewed runnable platform required')
    application=candidates[0]
    for entry in entries:
        if not re.fullmatch(r'sha256:[a-f0-9]{64}',entry['digest']):raise ValueError('Invalid manifest identity')
        if entry is application:continue
        annotations=entry.get('annotations',{})
        if (entry.get('platform')!={'architecture':'unknown','os':'unknown'}
                or annotations.get('vnd.docker.reference.type')!='attestation-manifest'
                or annotations.get('vnd.docker.reference.digest')!=application['digest']):
            raise ValueError('Unexpected executable platform or unbound provenance')
    return application

def verify(image,expected):
    if not re.fullmatch(r'ghcr.io/smsflow-za/whatomate(?::managed-[a-f0-9]{40}|@sha256:[a-f0-9]{64})',image):raise ValueError('Unexpected registry reference')
    if not re.fullmatch(r'sha256:[a-f0-9]{64}',expected):raise ValueError('Invalid scanned config')
    def read(reference):return json.loads(subprocess.check_output(['docker','buildx','imagetools','inspect',reference,'--raw'],timeout=60))
    manifest=read(image)
    if 'manifests' in manifest:manifest=read('ghcr.io/smsflow-za/whatomate@'+application_descriptor(manifest)['digest'])
    if manifest['config']['digest']!=expected:raise ValueError('Published executable differs from scanned config')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('image');p.add_argument('config');a=p.parse_args()
    verify(a.image,a.config);print('Published executable matches scanned config; provenance is bound.')
