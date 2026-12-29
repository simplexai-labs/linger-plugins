import subprocess
import unittest

from scripts.catalog import ROOT


class PluginPrograms(unittest.TestCase):
    def test_bundled_programs(self):
        suites = sorted(ROOT.glob("plugins/*/*/tests/*.test.mjs"))
        self.assertTrue(suites)
        subprocess.run(["node", "--test", *suites], cwd=ROOT, check=True, timeout=120)
