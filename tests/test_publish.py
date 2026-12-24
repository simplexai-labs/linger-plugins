import hashlib
import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from scripts import publish


def asset(name, digest):
    return {"name": name, "digest": "sha256:" + digest, "state": "uploaded"}


@patch.dict(os.environ, GITHUB_SHA="abc", GITHUB_REF="refs/heads/main")
class Release(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.out = Path(tmp.name)
        self.item = {"asset": "notes-1.0.0.zip", "sha256": "abc"}
        self.catalog = {"release": "catalog-abc", "plugins": [self.item]}
        path = self.out / "catalog.json"
        path.write_text(json.dumps(self.catalog))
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
