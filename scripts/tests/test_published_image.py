import importlib.util,unittest,copy
from pathlib import Path
spec=importlib.util.spec_from_file_location('published',Path(__file__).parents[1]/'verify_published_image.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class PublishedTests(unittest.TestCase):
 def setUp(self):
  self.app={'digest':'sha256:'+'1'*64,'platform':{'architecture':'amd64','os':'linux'}}
  self.attestation={'digest':'sha256:'+'2'*64,'platform':{'architecture':'unknown','os':'unknown'},'annotations':{'vnd.docker.reference.type':'attestation-manifest','vnd.docker.reference.digest':self.app['digest']}}
 def test_single_platform_with_or_without_bound_provenance(self):
  for entries in ([self.app],[self.app,self.attestation]):self.assertEqual(m.application_descriptor({'manifests':entries}),self.app)
 def test_extra_runnable_unbound_provenance_and_missing_platform_reject(self):
  for entry in ({'digest':'sha256:'+'3'*64,'platform':{'architecture':'arm64','os':'linux'}},{**self.attestation,'annotations':{}},{**self.attestation,'platform':{}}):
   with self.subTest(entry=entry),self.assertRaises(ValueError):m.application_descriptor({'manifests':[self.app,entry]})
  for entries in ([],[self.app,copy.deepcopy(self.app)]):
   with self.assertRaises(ValueError):m.application_descriptor({'manifests':entries})
 def test_unexpected_registry_and_malformed_config_reject_before_network(self):
  for image,config in [('https://example.test','sha256:'+'1'*64),('ghcr.io/smsflow-za/whatomate:managed-'+'a'*40,'invalid')]:
   with self.assertRaises(ValueError):m.verify(image,config)
if __name__=='__main__':unittest.main()
