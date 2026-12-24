import hashlib
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from scripts import publish
from scripts.catalog import catalog_bytes


def asset(name, digest):
    return {"name": name, "digest": "sha256:" + digest, "state": "uploaded"}


@patch.dict(os.environ, GITHUB_SHA="abc", GITHUB_REF="refs/heads/main")
class Release(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.out = Path(tmp.name)
        self.item = {
            "id": "notes",
            "version": "1.0.0",
            "asset": "notes-1.0.0.zip",
            "sha256": "abc",
        }
        self.catalog = {"release": "catalog-abc", "plugins": [self.item]}
        path = self.out / "catalog.json"
        path.write_bytes(catalog_bytes(self.catalog))
        self.draft = {
            "tag_name": "catalog-abc",
            "draft": True,
            "target_commitish": "abc",
            "assets": [
                asset("catalog.json", hashlib.sha256(path.read_bytes()).hexdigest()),
                asset(self.item["asset"], "abc"),
            ],
        }
        self.api = self.mock("api")
        self.api.side_effect = self.responses("abc", "abc")
        self.gh = self.mock("gh")
        self.mock("pages").return_value = [self.draft]

    def mock(self, name):
        stub = patch.object(publish, name)
        self.addCleanup(stub.stop)
        return stub.start()

    def responses(self, *commits):
        return [
            {"default_branch": "main"},
            *({"commit": {"sha": sha}} for sha in commits),
        ]

    def release(self, existing=()):
        publish.publish(self.out, self.catalog, existing)
        return [call.args[1] for call in self.gh.call_args_list]

    def test_older_release_still_owns_its_version(self):
        earlier = {**self.draft, "draft": False}
        history = [{**earlier, "assets": []}, earlier]
        publish.check_versions(history, [self.item])
        with self.assertRaisesRegex(ValueError, "Bump plugin_version"):
            publish.check_versions(history, [{**self.item, "sha256": "def"}])

    def test_only_verified_draft_reaches_latest(self):
        self.assertEqual(self.release(), ["create", "upload", "edit"])
        self.assertIn("--latest", self.gh.call_args.args)

    def test_failed_upload_can_resume_without_replacing_previous_release(self):
        self.gh.side_effect = [None, OSError("interrupted")]
        with self.assertRaises(OSError):
            self.release()
        self.assertEqual(self.gh.call_count, 2)
        self.gh.reset_mock(side_effect=True)
        self.api.side_effect = self.responses("abc", "abc")
        self.assertEqual(self.release([self.draft]), ["upload", "edit"])

    def test_incomplete_snapshot_stays_in_draft(self):
        self.draft["assets"].pop()
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            self.release()
        self.assertEqual(self.gh.call_args.args[1], "upload")

    def test_stale_job_never_becomes_latest(self):
        self.api.side_effect = self.responses("def")
        self.assertEqual(self.release(), [])
        self.api.side_effect = self.responses("abc", "def")
        self.assertEqual(self.release(), ["create", "upload"])

    def test_duplicate_dispatch_is_a_noop(self):
        self.assertEqual(self.release([{**self.draft, "draft": False}]), [])

    def test_wrong_branch_cannot_publish(self):
        with (
            patch.dict(os.environ, GITHUB_REF="refs/heads/topic"),
            self.assertRaisesRegex(ValueError, "default branch"),
        ):
            self.release()
        self.gh.assert_not_called()

    def test_versions_compare_numerically_across_delisting_and_prefixes(self):
        def record(name, draft=False):
            return {**self.draft, "draft": draft, "assets": [asset(name, "abc")]}

        history = [
            record("notes-9.0.0.zip", True),
            record("notes-extra-8.0.0.zip"),
            record("notes-1.9.0.zip"),
            record("catalog.json"),
        ]
        newer = {**self.item, "asset": "notes-1.10.0.zip", "version": "1.10.0"}
        publish.check_versions(history, [newer])
        with self.assertRaisesRegex(ValueError, "older than"):
            publish.check_versions(history, [self.item])
        with self.assertRaisesRegex(ValueError, "older than"):
            publish.check_versions(
                [record("notes-1.10.0.zip"), *history],
                [{**self.item, "asset": "notes-1.9.0.zip", "version": "1.9.0"}],
            )

    def test_missing_historical_digest_does_not_authorize_replacement(self):
        self.draft["assets"][1]["digest"] = None
        with self.assertRaisesRegex(ValueError, "different bytes"):
            publish.check_versions([{**self.draft, "draft": False}], [self.item])

    def previous(self):
        tag = "catalog-earlier"
        data = catalog_bytes({**self.catalog, "release": tag})
        return {
            "draft": False,
            "tag_name": tag,
            "assets": [
                dict(asset("catalog.json", hashlib.sha256(data).hexdigest()), id=42),
                asset(self.item["asset"], self.item["sha256"]),
            ],
        }

    def test_unchanged_snapshot_checks_latest_not_list_order(self):
        latest = self.previous()
        self.api.side_effect = [*self.responses("abc"), latest]
        self.assertEqual(self.release([{**latest, "assets": []}, latest]), [])
        self.api.assert_called_with("releases/latest")

    def test_withdrawal_alone_publishes_an_update(self):
        latest = self.previous()
        self.catalog["withdrawn"] = [
            {"id": "old", "versions": ["1.0.0"], "reason": "Broken"}
        ]
        data = catalog_bytes(self.catalog)
        (self.out / "catalog.json").write_bytes(data)
        self.draft["assets"][0] = asset(
            "catalog.json", hashlib.sha256(data).hexdigest()
        )
        self.api.side_effect = [
            *self.responses("abc"),
            latest,
            {"release": latest["tag_name"], "plugins": []},
            {"commit": {"sha": "abc"}},
        ]
        self.assertEqual(self.release([latest]), ["create", "upload", "edit"])

    def test_missing_withdrawal_blocks_deletion_and_identical_relisting(self):
        latest = self.previous()
        previous = {
            "release": latest["tag_name"],
            "plugins": [],
            "withdrawn": [{"id": "notes", "versions": ["1.0.0"], "reason": "Broken"}],
        }
        digest = hashlib.sha256(catalog_bytes(previous)).hexdigest()
        latest["assets"] = [dict(asset("catalog.json", digest), id=42)]
        for plugins in ([], [self.item]):
            with self.subTest(plugins=plugins):
                self.catalog.update(plugins=plugins, withdrawn=[])
                self.api.side_effect = [*self.responses("abc"), latest, previous]
                with self.assertRaisesRegex(ValueError, "notes.*1.0.0"):
                    self.release([latest])
                self.gh.assert_not_called()

    def test_withdrawal_reasons_and_grouping_can_change(self):
        latest = self.previous()
        self.catalog["withdrawn"] = [
            {"id": "other", "versions": ["1.0.0", "1.1.0"], "reason": "Updated"}
        ]
        previous = {
            "release": latest["tag_name"],
            "plugins": [],
            "withdrawn": [
                {"id": "other", "versions": [v], "reason": "Old"}
                for v in ["1.1.0", "1.0.0"]
            ],
        }
        self.api.side_effect = [latest, previous]
        self.assertFalse(publish.check_latest([latest], self.catalog))
        self.api.assert_called_with(
            "releases/assets/42", "-H", "Accept: application/octet-stream"
        )
        self.catalog["withdrawn"][0]["versions"].remove("1.1.0")
        self.api.side_effect = [latest, previous]
        with self.assertRaisesRegex(ValueError, "other.*1.1.0"):
            publish.check_latest([latest], self.catalog)

    def test_unrelated_latest_release_cannot_reset_history(self):
        latest = dict(self.previous(), published_at="2026-01-02", assets=[])
        older = dict(self.previous(), published_at="2026-01-01")
        self.api.side_effect = [*self.responses("abc"), {"tag_name": "other"}]
        with self.assertRaisesRegex(ValueError, "missing catalog.json"):
            self.release([older, latest])
        self.gh.assert_not_called()

    def test_unreadable_previous_catalog_blocks_publication(self):
        latest = self.previous()
        self.catalog["description"] = "changed"
        self.api.side_effect = [
            *self.responses("abc"),
            latest,
            OSError("download failed"),
        ]
        with self.assertRaises(OSError):
            self.release([latest])
        self.gh.assert_not_called()

    def test_missing_icon_blocks_publication(self):
        self.item.update(icon="notes-1.0.0.svg", icon_sha256="def")
        data = catalog_bytes(self.catalog)
        self.draft["assets"][0] = asset(
            "catalog.json", hashlib.sha256(data).hexdigest()
        )
        (self.out / "catalog.json").write_bytes(data)
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            self.release()
        self.assertIn(str(self.out / self.item["icon"]), self.gh.call_args.args)

    def test_wrong_draft_target_is_not_modified(self):
        with self.assertRaisesRegex(ValueError, "different commit"):
            self.release([{**self.draft, "target_commitish": "other"}])
        self.gh.assert_not_called()
