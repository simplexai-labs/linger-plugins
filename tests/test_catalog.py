import json
import os
import shutil
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from scripts.catalog import ROOT, build, read_json


class Marketplace(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.source = self.root / "plugins"
        self.source.mkdir()
        self.out = self.root / "dist"
        self.out.mkdir()
        (self.root / "marketplace.json").write_text(
            '{"name":"Fork","description":"Local test"}'
        )

    def add(self, template):
        src = ROOT / "templates" / template
        path = self.source / read_json(src / "manifest.json")["id"]
        shutil.copytree(src, path)
        return path

    def catalog(self):
        return build(self.root, self.out, "abc123")

    def test_empty_market_ignores_templates_and_unrelated_files(self):
        (self.source / ".gitkeep").touch()
        shutil.copytree(ROOT / "templates", self.root / "templates")
        self.assertEqual(self.catalog()["plugins"], [])
        self.assertEqual(list(self.out.iterdir()), [self.out / "catalog.json"])

    def test_all_templates_import_into_desktop(self):
        for kind in ("runtime", "mcp", "cli", "skill", "channel"):
            self.add(kind)
        result = self.catalog()
        self.assertEqual(result["name"], "Fork")
        self.assertEqual(result["release"], "catalog-abc123")
        self.assertEqual(result, read_json(self.out / "catalog.json"))
        self.assertEqual(
            {p["id"]: p["capabilities"] for p in result["plugins"]},
            {
                "project-cli": ["skill"],
                "meeting-notes": ["skill"],
                "sample-agent": ["runtime"],
                "project-search": ["mcp"],
                "sample-chat": ["channel"],
            },
        )

    def test_reproducible_zip_excludes_local_data_and_docs(self):
        path = self.add("skill")
        first = self.catalog()["plugins"][0]
        os.utime(path / "manifest.json", (123456, 123456))
        for name in [".env", "README.md", "test.log", "private.zip"]:
            (path / name).write_text("exclude")
        self.assertEqual(first, self.catalog()["plugins"][0])
        with ZipFile(self.out / first["asset"]) as archive:
            self.assertEqual(
                archive.namelist(), ["manifest.json", "skills/meeting-notes/SKILL.md"]
            )

    def test_duplicate_id_cannot_hide_in_different_directory(self):
        shutil.copytree(self.add("skill"), self.source / "different")
        with self.assertRaisesRegex(ValueError, "directory must match"):
            self.catalog()

    def test_ambiguous_json_and_invalid_versions_fail(self):
        manifest = self.add("skill") / "manifest.json"
        original = read_json(manifest)
        manifest.write_text('{"id":"one","id":"two"}')
        with self.assertRaisesRegex(ValueError, "duplicate JSON"):
            self.catalog()
        manifest.write_text(json.dumps({**original, "plugin_version": "../unstable"}))
        with self.assertRaisesRegex(ValueError, "version"):
            self.catalog()

    def test_host_rejects_self_declared_trust(self):
        manifest = self.add("runtime") / "manifest.json"
        manifest.write_text(json.dumps({**read_json(manifest), "trusted": True}))
        with self.assertRaisesRegex(ValueError, "cannot declare trust"):
            self.catalog()

    def test_reject_private_symlink_and_oversized_files(self):
        folder = self.add("channel") / "bin"
        private = folder / ".env"
        private.touch()
        with self.assertRaisesRegex(ValueError, "private"):
            self.catalog()
        private.unlink()
        link = folder / "alias"
        link.symlink_to(folder / "channel.mjs")
        with self.assertRaisesRegex(ValueError, "symbolic"):
            self.catalog()
        link.unlink()
        with (folder / "large").open("wb") as stream:
            stream.truncate(8 * 1024 * 1024 + 1)
        with self.assertRaisesRegex(ValueError, "limits"):
            self.catalog()

    def test_channel_requires_packaged_command(self):
        (self.add("channel") / "bin/channel.mjs").unlink()
        with self.assertRaisesRegex(ValueError, "channel executable"):
            self.catalog()
