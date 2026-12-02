#!/bin/sh
# Package the current Studio build with a local VM and its boot image.
set -eu
if [ "$#" -lt 1 ] || [ "$#" -gt 3 ]; then
    echo "Usage: $0 [VM [IMAGE]] NEW-APP-PATH" >&2
    exit 2
fi
vm=$1
bundle=${3:-${2:-$1}}
root=$(cd "$(dirname "$0")/.." && pwd)
studio=$root/studio
entry=studio
name=MossStudio
display_name='0xM0SS Studio'
test ! -e "$bundle" || { echo "Output already exists: $bundle" >&2; exit 1; }
stage=$(mktemp -d "$(dirname "$bundle")/.moss-package.XXXXXX")
trap 'rm -rf "$stage"' EXIT
if [ "$#" -gt 1 ]; then
    entry=machine
    name=Moss
    display_name=0xM0SS
    test -x "$vm" || exit 1
    if [ "$#" -eq 3 ]; then
        image=$2
        mode=MOSS_IMAGE
    else
        mode=MOSS_ROM
        image="$stage/boot-rom.moss"
        "$root/moss" build "$root/software/firmware/boot-rom.masm" --out-dir "$stage" --emit moss,sym
    fi
    test -f "$image" && test -f "$image.sym" || exit 1
fi
app="$stage/$name.app"
/usr/bin/ditto --norsrc --noextattr "$studio/node_modules/electron/dist/Electron.app" "$app"
resources="$app/Contents/Resources"
payload="$resources/app"
mkdir -p "$payload/node_modules/@electron-toolkit"
cp -RX "$studio/out" "$payload/out"
cp -R "$root/docs" "$resources/Manual"
cp "$root/docs/fonts/OFL.txt" "$resources/CommitMono-OFL.txt"
for module in preload utils; do
    cp -RX "$studio/node_modules/@electron-toolkit/$module" "$payload/node_modules/@electron-toolkit/"
done
version=$(awk -F'"' '/^version = / { print $2; exit }' "$root/Cargo.toml")
rm "$resources/electron.icns"
cp "$studio/icons/$name.icns" "$resources/$name.icns"
cp "$studio/icons/$name.png" "$resources/$name.png"
printf '{"name":"%s","version":"%s","main":"boot.cjs"}\n' "$name" "$version" > "$payload/package.json"
if [ "$entry" = machine ]; then
    if [ "$mode" = MOSS_ROM ]; then
        "$root/moss" build "$root/software/mossmon/mossmon.masm" --out-dir "$resources" --emit mdsk
    fi
    cp "$vm" "$resources/moss-vm"
    cp "$image" "$resources/boot.moss"
    cp "$image.sym" "$resources/boot.moss.sym"
    cat > "$payload/boot.cjs" <<JS
const { join } = require('node:path');
if (!process.argv.includes('--connect')) {
    process.env.MOSS_VM = join(process.resourcesPath, 'moss-vm');
    process.env.$mode = join(process.resourcesPath, 'boot.moss');
    if ('$mode' === 'MOSS_ROM') process.env.MOSS_DISK = join(process.resourcesPath, 'mossmon.mdsk');
}
JS
fi
cat >> "$payload/boot.cjs" <<JS
const { app } = require('electron');
app.whenReady().then(() => app.dock.setIcon(require('node:path').join(process.resourcesPath, '$name.png')));
JS
echo "require('./out/main/$entry.js');" >> "$payload/boot.cjs"
plist="$app/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string "dev.moss16.$entry" "$plist"
plutil -replace CFBundleIconFile -string "$name.icns" "$plist"
plutil -replace CFBundleShortVersionString -string "$version" "$plist"
plutil -replace CFBundleVersion -string "$version" "$plist"
plutil -replace CFBundleName -string "$display_name" "$plist"
plutil -replace CFBundleDisplayName -string "$display_name" "$plist"
codesign --force --sign - "$app"
codesign --verify "$app"
mv "$app" "$bundle"
