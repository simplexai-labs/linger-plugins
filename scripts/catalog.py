"""Build deterministic release assets. Only plugins/ can supply packages."""

import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
MIB = 1024 * 1024
# Folders under plugins/, named like the template a package starts from.
CATEGORIES = ("agent-runtime", "mcp", "cli", "skill", "channel")
ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,31}")
VERSION = re.compile(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}")


def read_json(path):
    def unique(pairs):
        if len(pairs) != len(dict(pairs)):
            raise ValueError(f"{path}: duplicate JSON key")
        return dict(pairs)

    data = json.loads(path.read_bytes(), object_pairs_hook=unique)
    if not isinstance(data, dict):
        raise TypeError(f"{path}: expected a JSON object")
    return data


def label(data, key):
    value = data.get(key)
    if not isinstance(value, str) or not value.strip() or len(value) > 256:
        raise ValueError(f"Expected a non-empty {key} of at most 256 characters")
    if value != value.strip():
        raise ValueError(f"{key} has leading or trailing whitespace")
    return value


def payload(folder):
    total = 0
    names = set()
    for path in sorted(folder.rglob("*")):
        rel = path.relative_to(folder)
        if path.is_symlink():
            raise ValueError(f"{path}: symbolic links are not allowed")
        if path.name == ".DS_Store" and path.is_file():
            continue
        if rel.parts[0] not in ("manifest.json", "icon.svg", "bin", "skills"):
            if (
                len(rel.parts) == 1
                and path.is_dir()
                and path.name not in ("docs", "tests")
            ):
                raise ValueError(f"{path}: unexpected plugin directory")
            continue
        if any(p.startswith(".") or p == "node_modules" for p in rel.parts):
            raise ValueError(
                f"{path}: private files and dependency trees are not allowed"
            )
        if path.is_dir():
            continue
        name = rel.as_posix()
        if (
            not path.is_file()
            or "\\" in name
            or rel.suffix.lower() in {".key", ".p12", ".pem", ".pfx", ".env", ".log"}
        ):
            raise ValueError(f"{path}: unsupported package file")
        if name.casefold() in names:
            raise ValueError(f"{path}: duplicate archive path")
        names.add(name.casefold())
        size = path.stat().st_size
        total += size
        if size > 8 * MIB or total > 24 * MIB or len(names) > 64:
            raise ValueError(f"{path}: exceeds Desktop ZIP limits")
        yield name, path


def package(folder, output):
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError(f"{folder}: expected a plugin directory")
    files = dict(payload(folder))
    if "manifest.json" not in files:
        raise ValueError(f"{folder}: missing manifest.json")
    manifest = read_json(files["manifest.json"])
    plugin_id = label(manifest, "id")
    version = label(manifest, "plugin_version")
    if plugin_id != folder.name or not ID.fullmatch(plugin_id):
        raise ValueError(f"{folder}: directory must match the plugin ID")
    if not VERSION.fullmatch(version):
        raise ValueError(f"{folder}: expected a numeric major.minor.patch version")
    if "manifest_version" not in manifest:
        raise ValueError(f"{folder}: declare manifest_version for published packages")

    asset = output / f"{plugin_id}-{version}.zip"
    with ZipFile(asset, "w") as archive:
        for name, path in files.items():
            # Fixed timestamps, permissions and stored bytes give identical hashes on every runner.
            entry = ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = (
                0o100755 if name.startswith("bin/") else 0o100644
            ) << 16
            archive.writestr(entry, path.read_bytes())
    if asset.stat().st_size > 16 * MIB:
        raise ValueError(f"{asset.name}: exceeds the 16 MiB ZIP limit")
    check = subprocess.run(
        ["node", "scripts/verify.mjs", asset.resolve(), plugin_id, version],
        cwd=ROOT,
        capture_output=True,
        check=False,
        text=True,
        timeout=30,
    )
    if check.returncode:
        raise ValueError(f"{folder}: {check.stderr.strip()}")

    metadata = json.loads(check.stdout)
    label(metadata, "name")
    label(metadata, "description")
    icon = metadata.pop("icon_svg")
    if icon:
        image = asset.with_suffix(".svg")
        image.write_bytes(icon.encode())
        metadata["icon"] = image.name
        metadata["icon_sha256"] = hashlib.sha256(image.read_bytes()).hexdigest()
    return {
        **metadata,
        "asset": asset.name,
        "size": asset.stat().st_size,
        "sha256": hashlib.sha256(asset.read_bytes()).hexdigest(),
    }


def withdrawal_keys(catalog):
    entries = catalog.get("withdrawn", [])
    if not isinstance(entries, list):
        raise TypeError("withdrawn must be an array")
    active = {(p["id"], p["version"]) for p in catalog["plugins"]}
    seen = set()
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != {"id", "versions", "reason"}:
            raise ValueError("Each withdrawal requires id, versions and reason")
        plugin_id = label(entry, "id")
        label(entry, "reason")
        versions = entry["versions"]
        if (
            not ID.fullmatch(plugin_id)
            or not isinstance(versions, list)
            or not versions
        ):
            raise ValueError("Invalid withdrawn plugin ID or empty version list")
        for version in versions:
            if not isinstance(version, str) or not VERSION.fullmatch(version):
                raise ValueError(f"{plugin_id}: invalid withdrawn version")
            key = (plugin_id, version)
            if key in active or key in seen:
                raise ValueError(f"{plugin_id}-{version}: listed or already withdrawn")
            seen.add(key)
    return seen


def catalog_bytes(catalog):
    return (json.dumps(catalog, indent=2, ensure_ascii=False) + "\n").encode()


def entries(folder):
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError(f"{folder}: expected a directory")
    return [
        p
        for p in folder.iterdir()
        if p.name not in (".gitkeep", ".DS_Store") or p.is_symlink() or not p.is_file()
    ]


def plugin_folders(source):
    folders = {}
    for category in entries(source):
        if category.name not in CATEGORIES:
            raise ValueError(
                f"{category}: move packages to plugins/<category>/<id>/ under one of "
                + ", ".join(CATEGORIES)
            )
        for folder in entries(category):
            other = folders.setdefault(folder.name, folder)
            if other != folder:
                raise ValueError(f"{folder}: {other} already uses this plugin ID")
    return [folders[name] for name in sorted(folders)]


def build(root, output, revision):
    market = read_json(root / "marketplace.json")
    catalog = {
        "schema_version": 1,
        "name": label(market, "name"),
        "description": label(market, "description"),
        "release": f"catalog-{revision}",
        "plugins": [package(p, output) for p in plugin_folders(root / "plugins")],
        "withdrawn": market.get("withdrawn", []),
    }
    withdrawal_keys(catalog)
    (output / "catalog.json").write_bytes(catalog_bytes(catalog))
    return catalog


if __name__ == "__main__":
    sha = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True
    ).strip()
    with TemporaryDirectory(dir=ROOT) as work:
        result = build(ROOT, Path(work), sha)
        dest = ROOT / "dist"
        if dest.exists():
            shutil.rmtree(dest)
        Path(work).rename(dest)
    print(f"Built {len(result['plugins'])} packages in dist/")
