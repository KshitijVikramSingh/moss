#!/bin/sh
# Assemble a relocatable release folder from the built VM and Studio UI.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
dest=${1:-"$root/target/distribution/0xM0SS"}
test ! -e "$dest" || { echo "Output already exists: $dest" >&2; exit 1; }
mkdir -p "$(dirname "$dest")"
stage=$(mktemp -d "$(dirname "$dest")/.moss-release.XXXXXX")
trap 'rm -rf "$stage"' EXIT
release="$stage/0xM0SS"
mkdir -p "$release/Examples"
python3 "$root/scripts/release-notices.py" "$release"
rsync -r --exclude build/ --exclude .DS_Store "$root/software/" "$release/Examples/"
find "$release/Examples" -name moss.toml -exec sh -ec '
    launcher=$1
    shift
    for manifest do (cd "$(dirname "$manifest")" && "$launcher" build); done
' sh "$root/moss" {} +

rsync -r --exclude .DS_Store "$root/disks/" "$release/Disks/"
cp -R "$root/docs" "$release/Manual"
# Every ready-to-insert disk must match the build of its included source.
find "$release/Disks" -name '*.mdsk' -exec sh -ec '
    examples=$1 disks=$2
    shift 2
    for disk do
        name=$(basename "$disk")
        project=${disk#"$disks"/}
        case "$project" in
            mossmon/programs/*) project=${project%.mdsk} ;;
            *) project=$(dirname "$project") ;;
        esac
        cmp "$disk" "$examples/$project/build/$name"
    done
' sh "$release/Examples" "$release/Disks" {} +
"$root/scripts/package-studio-mac.sh" "$root/target/release/moss" "$release/0xM0SS.app"
"$root/scripts/package-studio-mac.sh" "$release/0xM0SS Studio.app"
cmp "$release/Examples/firmware/build/boot-rom.moss" "$release/0xM0SS.app/Contents/Resources/boot.moss"
cmp "$release/Disks/mossmon/mossmon.mdsk" "$release/0xM0SS.app/Contents/Resources/mossmon.mdsk"
find "$release/Examples" -type d -name build -prune -exec rm -rf {} +
mv "$release" "$dest"
