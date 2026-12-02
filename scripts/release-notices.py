"""Check release versions and copy notices for the packaged Mac distribution."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tomllib

root = Path(__file__).resolve().parents[1]
release = Path(sys.argv[1])
version = tomllib.loads((root / "Cargo.toml").read_text())["package"]["version"]
for manifest in ("studio/package.json", "studio/package-lock.json", "editors/vscode/package.json",
                 "editors/zed/extension.toml.in"):
    source = (root / manifest).read_text()
    data = json.loads(source) if manifest.endswith(".json") else tomllib.loads(source)
    if data["version"] != version or ("packages" in data and data["packages"][""]["version"] != version):
        sys.exit(f"{manifest} must match Cargo release {version}")

shutil.copyfile(root / "LICENSE", release / "LICENSE")
notices = (root / "THIRD-PARTY.md").read_text().replace("(docs/", "(Manual/")
(release / "THIRD-PARTY.md").write_text(notices)
licenses = release / "Licenses"
licenses.mkdir()
modules = root / "studio/node_modules"
for package, filenames in {
    "electron/dist": ["LICENSE", "LICENSES.chromium.html"],
    "monaco-editor": ["LICENSE", "ThirdPartyNotices.txt"],
    "smol-toml": ["LICENSE"],
}.items():
    for filename in filenames:
        shutil.copyfile(modules / package / filename, licenses / (package.split("/")[0] + "-" + filename))

host = next(line.split()[1] for line in subprocess.check_output(["rustc", "-vV"], text=True).splitlines()
            if line.startswith("host:"))
metadata = subprocess.check_output(["cargo", "metadata", "--locked", "--offline", "--format-version", "1",
                                    "--filter-platform", host], cwd=root, text=True)
for package in json.loads(metadata)["packages"]:
    if package["source"] is None:
        continue
    directory = Path(package["manifest_path"]).parent
    files = [p for p in directory.iterdir() if p.is_file() and p.name.upper().startswith(("LICENSE", "COPYING", "NOTICE"))]
    if not files:
        sys.exit(f"Check license files for {package['name']}")
    for path in files:
        shutil.copyfile(path, licenses / f"{package['name']}-{package['version']}-{path.name}")
