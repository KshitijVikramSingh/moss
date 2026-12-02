#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

bun assembler/cli.ts software/mossmon/mossmon.masm "$work/monitor.moss"

rustc --edition=2024 --crate-type=lib --crate-name=moss -Awarnings src/lib.rs -o "$work/libmoss.rlib"
rustc --edition=2024 tests/monitor_probe.rs --extern "moss=$work/libmoss.rlib" -o "$work/probe"
./moss build software/mossmon/programs/echo/echo.masm --out-dir "$work" --emit moss
bun assembler/cli.ts tests/fixtures/mossmon/greeting.masm "$work/greeting.moss"
bun assembler/cli.ts tests/fixtures/peripherals/uart-read.masm "$work/uart.moss"
bun assembler/cli.ts tests/fixtures/peripherals/standalone-keyboard.masm "$work/key-display.moss"
bun assembler/cli.ts tests/fixtures/peripherals/uart-ping.masm "$work/uart-ping.moss"
"$work/probe" "$work/monitor.moss" "$work/echo.moss" "$work/greeting.moss" "$work/uart.moss" "$work/key-display.moss" "$work/uart-ping.moss"
