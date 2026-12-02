#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
scripts/build-disks.sh "$work"
for disk in postcard/postcard mossmon/mossmon mossmon/programs/keyboard mossmon/programs/echo mossmon/programs/snake mossmon/programs/instrument; do
    cmp "disks/$disk.mdsk" "$work/${disk##*/}.mdsk"
done
echo "PASS: all distributed disks match their source recipes"
