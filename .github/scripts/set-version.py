"""Set the release version everywhere the repository records it.

Usage: python .github/scripts/set-version.py X.Y.Z

Updates the root (when it declares one) and frontend `package.json`, the Tauri config (and its default branding copy), the app crate in
`frontend/src-tauri/Cargo.toml` plus any `frontend/src-tauri/plugins/*/Cargo.toml` crate, and their entries in
`Cargo.lock` (so `--locked` builds keep working). Formatting is preserved, and every file must hold the expected
number of matches: a layout change fails loudly instead of leaving versions out of sync. Run by
stable.yml with the version chosen for the release; nightlies never use it.
"""
import re
import sys
from pathlib import Path

VERSION = re.compile(r"\d+\.\d+\.\d+")
JSON_VERSION = r'(^\t"version": ")([^"]*)(")'
TAURI = "frontend/src-tauri"


def package_pattern(name):
    return rf'(\[package\]\nname = "{re.escape(name)}"\nversion = ")([^"]*)(")'


def crate_name(path):
    match = re.search(r'\[package\]\nname = "([^"]+)"', path.read_text(encoding="utf-8"))
    if not match:
        raise SystemExit(f"{path}: no [package] name found")
    return match.group(1)


def targets(root):
    found = [("frontend/package.json", JSON_VERSION, 1), (f"{TAURI}/tauri.conf.json", JSON_VERSION, 1)]
    # The root package.json only records a version when the project chose to.
    if re.search(JSON_VERSION, (root / "package.json").read_text(encoding="utf-8"), flags=re.M):
        found.insert(0, ("package.json", JSON_VERSION, 1))
    # Default branding is the source of the app version (plan-cd.py reads it; prepare-variant.ts copies it over the shell's).
    if (root / "branding/defaults/tauri.conf.json").exists():
        found.append(("branding/defaults/tauri.conf.json", JSON_VERSION, 1))
    crates = [f"{TAURI}/Cargo.toml", *sorted(str(p.relative_to(root)) for p in (root / TAURI / "plugins").glob("*/Cargo.toml"))]
    names = []
    for crate in crates:
        name = crate_name(root / crate)
        names.append(name)
        found.append((crate, package_pattern(name), 1))
    lock = "|".join(re.escape(name) for name in names)
    found.append((f"{TAURI}/Cargo.lock", rf'(\[\[package\]\]\nname = "(?:{lock})"\nversion = ")([^"]*)(")', len(names)))
    return found


def set_version(version, root=Path(".")):
    if not VERSION.fullmatch(version):
        raise SystemExit(f"Version must be MAJOR.MINOR.PATCH, got {version!r}")
    for name, pattern, expected in targets(root):
        path = root / name
        text = path.read_text(encoding="utf-8")
        updated, count = re.subn(pattern, lambda m: m.group(1) + version + m.group(3), text, flags=re.M)
        if count != expected:
            raise SystemExit(f"{name}: expected {expected} version(s) to update, found {count}")
        path.write_text(updated, encoding="utf-8")
        print(f"{name} -> {version}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    set_version(sys.argv[1])
