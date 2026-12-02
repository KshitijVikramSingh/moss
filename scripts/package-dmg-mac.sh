#!/bin/sh
# Run after building the release VM and Studio UI.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
version=$(awk -F'"' '/^version = / { print $2; exit }' "$root/Cargo.toml")
arch=$(lipo -archs "$root/target/release/moss")
out=${1:-"$root/target/distribution/0xM0SS-$version-macos-$arch.dmg"}
test ! -e "$out" || { echo "Output already exists: $out" >&2; exit 1; }
mkdir -p "$(dirname "$out")"
stage=$(mktemp -d "$(dirname "$out")/.moss-dmg.XXXXXX")
trap 'rm -rf "$stage"' EXIT
"$root/scripts/package-release-mac.sh" "$stage/volume"
cp "$root/studio/icons/Moss.icns" "$stage/volume/.VolumeIcon.icns"
SetFile -a C "$stage/volume"
hdiutil makehybrid -hfs -hfs-volume-name 0xM0SS -o "$stage/raw.dmg" "$stage/volume"
hdiutil convert "$stage/raw.dmg" -format UDZO -o "$stage/compressed.dmg"
# Finder reads a file's custom icon from resource ID -16455.
printf '%s\n' "read 'icns' (-16455) \"Moss.icns\";" > "$stage/icon.r"
Rez -append -s "$root/studio/icons" "$stage/icon.r" -o "$stage/compressed.dmg"
SetFile -a C "$stage/compressed.dmg"
hdiutil verify "$stage/compressed.dmg"
mv "$stage/compressed.dmg" "$out"
echo "$out"
