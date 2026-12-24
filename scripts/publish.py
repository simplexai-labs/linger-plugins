"""Check released versions and publish only a complete, verified snapshot."""

import argparse
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path
from urllib.parse import quote

if __package__:
    from .catalog import ID, VERSION, catalog_bytes, withdrawal_keys
else:
    from catalog import ID, VERSION, catalog_bytes, withdrawal_keys

ZIP = re.compile(rf"({ID.pattern})-({VERSION.pattern})\.zip")


def gh(*args):
    return subprocess.check_output(["gh", *args], text=True)


def api(path, *args):
    return json.loads(
        gh("api", f"repos/{os.environ['GITHUB_REPOSITORY']}/{path}".rstrip("/"), *args)
    )


def pages(path):
    for page in api(f"{path}?per_page=100", "--paginate", "--slurp"):
        yield from page


def uploaded(release):
    assets = release["assets"]
    if len(assets) >= 30:
        assets = pages(f"releases/{release['id']}/assets")
    return {a["name"]: a for a in assets if a["state"] == "uploaded"}


def hashes(assets):
    return {name: a.get("digest") for name, a in assets.items()}


def version_number(value):
    return tuple(map(int, value.split(".")))


def check_versions(releases, plugins):
    # Delisting does not free a version or move the highest version backwards.
    wanted = {p["id"]: p for p in plugins}
    for release in releases:
        if release["draft"] or not release["tag_name"].startswith("catalog-"):
            continue
        for filename, digest in hashes(uploaded(release)).items():
            match = ZIP.fullmatch(filename)
            if not match or match[1] not in wanted:
                continue
            plugin = wanted[match[1]]
            previous = version_number(match[2])
            proposed = version_number(plugin["version"])
            if proposed < previous:
                raise ValueError(
                    f"{plugin['asset']} is older than published {filename}"
                )
            if proposed == previous and digest != "sha256:" + plugin["sha256"]:
                raise ValueError(
                    f"{filename} already released with different bytes. Bump plugin_version."
                )


def snapshot(catalog):
    assets = {
        "catalog.json": "sha256:" + hashlib.sha256(catalog_bytes(catalog)).hexdigest()
    }
    for plugin in catalog["plugins"]:
        assets[plugin["asset"]] = "sha256:" + plugin["sha256"]
        if "icon" in plugin:
            assets[plugin["icon"]] = "sha256:" + plugin["icon_sha256"]
    return assets


def check_latest(releases, catalog):
    """Validate withdrawal history and report whether the build is unchanged."""
    published = [
        r
        for r in releases
        if not r["draft"]
        and not r.get("prerelease")
        and r["tag_name"].startswith("catalog-")
    ]
    if not published:
        return False
    latest = api("releases/latest")
    # A fork can have unrelated releases. They cannot reset catalog history.
    if not latest["tag_name"].startswith("catalog-"):
        latest = max(published, key=lambda r: r["published_at"])
    assets = uploaded(latest)
    previous = {**catalog, "release": latest["tag_name"]}
    if hashes(assets) == snapshot(previous):
        return True

    if "catalog.json" not in assets:
        raise ValueError("Published release is missing catalog.json")
    history = api(
        f"releases/assets/{assets['catalog.json']['id']}",
        "-H",
        "Accept: application/octet-stream",
    )
    if history["release"] != latest["tag_name"]:
        raise ValueError("Published catalog does not match its release")
    removed = withdrawal_keys(history) - withdrawal_keys(catalog)
    if removed:
        plugin_id, version = min(removed)
        raise ValueError(f"Keep the published withdrawal for {plugin_id} {version}")
    return False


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

    expected = snapshot(catalog)
    current = next((r for r in releases if r["tag_name"] == tag), None)
    if current and not current["draft"]:
        if hashes(uploaded(current)) != expected:
            raise ValueError("Published snapshot differs from this build")
        print("Already published", tag)
        return

    if check_latest(releases, catalog):
        print("Catalog is unchanged")
        return

    if current and current["target_commitish"] != sha:
        raise ValueError("Draft targets a different commit")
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
        or hashes(uploaded(draft)) != expected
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
    else:
        check_latest(releases, catalog)
