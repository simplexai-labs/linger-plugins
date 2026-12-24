"""Check released versions and publish only a complete, verified snapshot."""

import argparse
import hashlib
import json
import os
import subprocess
from pathlib import Path
from urllib.parse import quote


def gh(*args):
    return subprocess.check_output(["gh", *args], text=True)


def api(path, *args):
    return json.loads(
        gh("api", f"repos/{os.environ['GITHUB_REPOSITORY']}/{path}".rstrip("/"), *args)
    )


def pages(path):
    for page in api(f"{path}?per_page=100", "--paginate", "--slurp"):
        yield from page


def hashes(release):
    assets = release["assets"]
    if len(assets) >= 30:
        assets = pages(f"releases/{release['id']}/assets")
    return {a["name"]: a.get("digest") for a in assets if a["state"] == "uploaded"}


def check_versions(releases, plugins):
    # Keep this invariant even if an ID disappeared from the latest catalog.
    wanted = {p["asset"]: "sha256:" + p["sha256"] for p in plugins}
    for release in releases:
        if release["draft"] or not release["tag_name"].startswith("catalog-"):
            continue
        for filename, digest in hashes(release).items():
            if filename in wanted and digest != wanted[filename]:
                raise ValueError(
                    f"{filename} already released with different bytes. Bump plugin_version."
                )


def publish(directory, catalog, releases):
    sha = os.environ["GITHUB_SHA"]
    tag = f"catalog-{sha}"
    if catalog["release"] != tag:
        raise ValueError("Catalog came from a different commit")
    branch = api("")["default_branch"]
    if os.environ["GITHUB_REF"] != f"refs/heads/{branch}":
        raise ValueError("Only the default branch can publish")

    def is_current():
        return api("branches/" + quote(branch, safe=""))["commit"]["sha"] == sha

    if not is_current():
        print("Skipping a superseded commit")
        return

    expected = {
        "catalog.json": "sha256:"
        + hashlib.sha256((directory / "catalog.json").read_bytes()).hexdigest()
    }
    expected.update({p["asset"]: "sha256:" + p["sha256"] for p in catalog["plugins"]})
    current = next((r for r in releases if r["tag_name"] == tag), None)
    if current and not current["draft"]:
        if hashes(current) != expected:
            raise ValueError("Published snapshot differs from this build")
        print("Already published", tag)
        return

    if not current:
        gh(
            "release",
            "create",
            tag,
            "--target",
            sha,
            "--draft",
            "--title",
            tag,
            "--notes",
            f"Plugin catalog built from {sha}.",
        )
    # A retry can replace assets only on an unpublished draft of this commit.
    gh(
        "release",
        "upload",
        tag,
        "--clobber",
        *(str(directory / name) for name in expected),
    )
    draft = next(r for r in pages("releases") if r["tag_name"] == tag)
    if (
        not draft["draft"]
        or draft["target_commitish"] != sha
        or hashes(draft) != expected
    ):
        raise ValueError("Incomplete or mismatched draft release")
    if is_current():
        gh("release", "edit", tag, "--draft=false", "--latest")
    else:
        print("A newer commit arrived. Leaving this snapshot as a draft.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--publish", action="store_true")
    args = parser.parse_args()
    directory = Path("dist")
    catalog = json.loads((directory / "catalog.json").read_text())
    releases = list(pages("releases"))
    check_versions(releases, catalog["plugins"])
    if args.publish:
        publish(directory, catalog, releases)
