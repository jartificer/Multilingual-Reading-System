#!/usr/bin/env python3
"""Build the Chrome version of Multilingual Reading System.

Most of the code is shared with the Firefox add-on in ../extension. This script copies those files,
adds the Chrome-specific ones from this folder, and writes:

  dist/chrome/                                   load this folder in chrome://extensions ("Load unpacked")
  dist/multilingual-reading-system-<version>.zip  upload this to the Chrome Web Store

Run:  python3 chrome/build.py
"""
import json
import shutil
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SHARED = ROOT / "extension"
DIST = ROOT / "dist"
OUT = DIST / "chrome"

SKIP_SHARED = {"manifest.json", "background.js", "README.md", "icons"}   # Firefox-only
CHROME_FILES = ["manifest.json", "sw.js", "offscreen.html", "offscreen.js", "compat.js", "icons"]
JUNK = {".DS_Store", "Thumbs.db", "__pycache__"}


def copy(src: Path, dst: Path) -> None:
    if src.is_dir():
        shutil.copytree(src, dst, ignore=lambda d, names: [n for n in names if n in JUNK or n.startswith("_")])
    else:
        shutil.copy2(src, dst)


def main() -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    for p in sorted(SHARED.iterdir()):
        if p.name in SKIP_SHARED or p.name in JUNK or p.name.startswith("_"):
            continue
        copy(p, OUT / p.name)
    for name in CHROME_FILES:
        copy(HERE / name, OUT / name)

    # the extension's own pages need compat.js before their own scripts
    for name in ("app.html", "reader.html"):
        page = OUT / name
        html = page.read_text(encoding="utf-8")
        tag = "<script src="
        assert tag in html, f"{name}: no script tag found"
        i = html.index(tag)
        page.write_text(html[:i] + '<script src="compat.js"></script>\n    ' + html[i:], encoding="utf-8")

    version = json.loads((HERE / "manifest.json").read_text(encoding="utf-8"))["version"]
    zpath = DIST / f"multilingual-reading-system-{version}.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(OUT.rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(OUT).as_posix())
    print(f"Built {OUT}\nZip   {zpath}")


if __name__ == "__main__":
    main()
