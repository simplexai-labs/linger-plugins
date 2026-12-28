import hashlib
import json
import os
import shutil
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from scripts.catalog import CATEGORIES, ROOT, build, read_json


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
        path = self.source / template / read_json(src / "manifest.json")["id"]
        shutil.copytree(src, path)
        return path

    def catalog(self):
        return build(self.root, self.out, "abc123")

    def test_empty_market_ignores_templates_and_unrelated_files(self):
        (self.source / "mcp").mkdir()
        (self.source / "mcp" / ".gitkeep").touch()
        shutil.copytree(ROOT / "templates", self.root / "templates")
        self.assertEqual(self.catalog()["plugins"], [])
        self.assertEqual(self.catalog()["withdrawn"], [])
        self.assertEqual(list(self.out.iterdir()), [self.out / "catalog.json"])

    def test_all_templates_import_into_desktop(self):
        for kind in CATEGORIES:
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
                "project-search": ["connector"],
                "sample-chat": ["channel"],
            },
        )

        by_id = {p["id"]: p for p in result["plugins"]}
        self.assertEqual(by_id["project-cli"]["requirements"], ["project"])
        self.assertEqual(
            by_id["sample-agent"]["npm_packages"], ["@example/sample-agent@1.0.0"]
        )
        self.assertEqual(
            by_id["project-search"]["npm_packages"], ["@example/project-files@1.0.0"]
        )
        self.assertEqual(by_id["sample-chat"]["requirements"], ["node"])
        self.assertEqual(by_id["sample-chat"]["platforms"], ["macos", "linux"])
        for plugin_id, p in by_id.items():
            self.assertEqual(p["manifest_version"], 1)
            self.assertEqual(p["runs_local_code"], plugin_id != "meeting-notes")
            self.assertEqual(p["size"], (self.out / p["asset"]).stat().st_size)
            self.assertNotIn("icon_svg", p)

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

    def test_rejects_unknown_package_folders_but_allows_docs_and_tests(self):
        folder = self.add("mcp")
        before = self.catalog()["plugins"]
        for name in ["docs", "tests"]:
            (folder / name).mkdir()
            (folder / name / "example.md").write_text("not distributed")
        for parent in [self.source, folder.parent, folder, folder / "docs"]:
            (parent / ".DS_Store").touch()
        self.assertEqual(self.catalog()["plugins"], before)
        (folder / "skils").mkdir()
        (folder / "skils" / "SKILL.md").write_text("unintended omission")
        with self.assertRaisesRegex(ValueError, "skils"):
            self.catalog()

    def test_finder_metadata_is_excluded_from_packaged_trees(self):
        folder = self.add("skill")
        before = self.catalog()["plugins"]
        (folder / "skills" / "meeting-notes" / ".DS_Store").touch()
        self.assertEqual(self.catalog()["plugins"], before)

    def test_duplicate_id_cannot_hide_in_different_directory(self):
        folder = self.add("skill")
        for place, message in [
            (folder.parent / "different", "directory must match"),
            (self.source / "cli" / folder.name, "already uses this plugin ID"),
        ]:
            with (
                self.subTest(place=place.name),
                self.assertRaisesRegex(ValueError, message),
            ):
                shutil.copytree(folder, place)
                self.catalog()
            shutil.rmtree(place)

    def test_packages_need_a_known_category(self):
        folder = self.add("skill")
        before = self.catalog()["plugins"]
        for place in [self.source / folder.name, self.source / "tools" / folder.name]:
            with (
                self.subTest(place=place.parent.name),
                self.assertRaisesRegex(ValueError, "plugins/<category>/<id>/"),
            ):
                shutil.copytree(folder, place)
                self.catalog()
            shutil.rmtree(self.source / place.relative_to(self.source).parts[0])
        self.assertEqual(self.catalog()["plugins"], before)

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
        manifest = self.add("agent-runtime") / "manifest.json"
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

    def test_skill_with_bundled_helper_requires_local_execution(self):
        folder = self.add("skill") / "bin"
        folder.mkdir()
        (folder / "helper").write_text("inert fixture")
        plugin = self.catalog()["plugins"][0]
        self.assertEqual(plugin["capabilities"], ["skill"])
        self.assertTrue(plugin["runs_local_code"])

    def test_metadata_comes_from_the_discovered_package(self):
        folder = self.add("skill")
        manifest = folder / "manifest.json"
        icon = '<svg><path d="M1 2"/></svg>'
        (folder / "icon.svg").write_text("  " + icon + "\n")
        manifest.write_text(
            json.dumps(
                {
                    **read_json(manifest),
                    "runtime": {"install_hint": "Documentation only"},
                    "capabilities": ["runtime"],
                    "docs_url": "https://example.org/docs/",
                }
            )
        )
        plugin = self.catalog()["plugins"][0]
        self.assertEqual(plugin["capabilities"], ["skill"])
        self.assertFalse(plugin["runs_local_code"])
        self.assertEqual(plugin["docs_url"], "https://example.org/docs/")
        self.assertEqual(plugin["platforms"], [])
        self.assertEqual((self.out / plugin["icon"]).read_text(), icon)
        self.assertEqual(
            plugin["icon_sha256"], hashlib.sha256(icon.encode()).hexdigest()
        )
        self.assertNotIn("icon_svg", plugin)
        script = folder / "skills/meeting-notes/scripts/command.sh"
        script.parent.mkdir()
        script.write_text("exit 1")
        self.assertTrue(self.catalog()["plugins"][0]["runs_local_code"])
        (folder / "icon.svg").write_text("<svg><script/></svg>")
        with self.assertRaisesRegex(ValueError, "SVG"):
            self.catalog()

    def test_published_manifest_requires_an_explicit_supported_protocol(self):
        manifest = self.add("skill") / "manifest.json"
        data = read_json(manifest)
        del data["manifest_version"]
        for fields in (
            {},
            {"manifest_version": 2},
            {"manifest_version": 0},
            {"manifest_version": None},
        ):
            with (
                self.subTest(fields=fields),
                self.assertRaisesRegex(ValueError, "manifest_version"),
            ):
                manifest.write_text(json.dumps({**data, **fields}))
                self.catalog()

    def test_public_commands_cannot_publish_local_paths(self):
        manifest = self.add("agent-runtime") / "manifest.json"
        data = read_json(manifest)
        data["runtime"]["command"] = "/opt/example/sample-agent"
        manifest.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "bare command name"):
            self.catalog()

    def test_bundled_command_follows_declared_platform(self):
        folder = self.add("agent-runtime")
        manifest = folder / "manifest.json"
        data = read_json(manifest)
        del data["runtime"]["npm_package"]
        (folder / "bin").mkdir()
        (folder / "bin/sample-agent.exe").write_text("test")
        for platforms, expected in [
            (["windows"], []),
            (["linux"], ["sample-agent"]),
            (["linux", "windows"], ["sample-agent"]),
        ]:
            with self.subTest(platforms=platforms):
                data["platforms"] = platforms
                manifest.write_text(json.dumps(data))
                self.assertEqual(self.catalog()["plugins"][0]["requirements"], expected)

    def test_pinned_dependencies_are_reported_without_provisioning(self):
        folder = self.add("agent-runtime")
        manifest = folder / "manifest.json"
        data = read_json(manifest)
        runtime = data["runtime"]
        for spec in ("pkg", "pkg@latest", "pkg@^1.2.3", "@org/pkg@1.2"):
            runtime["npm_package"] = spec
            manifest.write_text(json.dumps(data))
            with (
                self.subTest(spec=spec),
                self.assertRaisesRegex(ValueError, "exact version"),
            ):
                self.catalog()
        runtime["npm_package"] = "@org/pkg@1.2.3"
        data["connectors"] = [
            {
                "id": "search",
                "name": "Search",
                "transport": "stdio",
                "command": "search",
                "npm_package": "search@latest",
            }
        ]
        manifest.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "npm_package"):
            self.catalog()
        data["connectors"][0]["npm_package"] = "search@1.2.3"
        manifest.write_text(json.dumps(data))
        record = self.catalog()["plugins"][0]
        self.assertEqual(record["capabilities"], ["runtime", "connector"])
        self.assertEqual(record["npm_packages"], ["@org/pkg@1.2.3", "search@1.2.3"])
        self.assertEqual(record["requirements"], [])
        (folder / "bin").mkdir()
        (folder / "bin/sample-agent").write_text("exit 1")
        self.assertEqual(self.catalog()["plugins"][0]["npm_packages"], ["search@1.2.3"])

    def test_withdrawals_do_not_conflict_with_a_fixed_version(self):
        self.add("skill")
        file = self.root / "marketplace.json"
        market = read_json(file)
        previous = {
            "id": "meeting-notes",
            "versions": ["0.1.0", "0.2.0"],
            "reason": "Incorrect output",
        }

        def declare(entries):
            file.write_text(json.dumps({**market, "withdrawn": entries}))
            return self.catalog()

        self.assertEqual(declare([previous])["withdrawn"], [previous])
        for fields in (
            {"versions": ["1.0.0"]},
            {"id": "../demo"},
            {"versions": []},
            {"versions": ["latest"]},
            {"versions": "0.1.0"},
            {"reason": " "},
            {"extra": True},
        ):
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                declare([{**previous, **fields}])
        with self.assertRaisesRegex(ValueError, "already withdrawn"):
            declare([previous, previous])
