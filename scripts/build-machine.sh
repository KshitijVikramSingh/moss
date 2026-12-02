#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
cargo build --release --locked --target-dir target
out=target/checkpoint
mkdir -p "$out"
if [ ! -e "$out/Manual" ]; then ln -s ../../docs "$out/Manual"; fi
cp target/release/moss "$out/vm"
./moss build software/firmware/boot-rom.masm --out-dir "$out" --emit moss,sym
scripts/build-disks.sh "$out"
