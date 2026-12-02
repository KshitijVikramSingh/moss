#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
out=${1:-target/checkpoint}
for source in software/postcard/postcard.masm software/mossmon/mossmon.masm software/mossmon/programs/keyboard/keyboard.masm software/mossmon/programs/echo/echo.masm software/mossmon/programs/snake/snake.masm software/mossmon/programs/instrument/instrument.masm; do
    ./moss build "$source" --out-dir "$out" --emit mdsk,sym
done
for source in tests/fixtures/rom/boot-b.masm tests/fixtures/rom/boot-k.masm; do
    ./moss build "$source" --out-dir "$out" --emit mdsk
done
