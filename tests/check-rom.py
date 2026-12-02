"""Verify ROM reset and sector acquisition on Studio's VM transport."""
import os
from pathlib import Path
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory


def check(vm, rom, disks):
    labels = {label: address.upper() for address, label in
              (line.split() for line in Path(str(rom) + ".sym").read_text().splitlines())}

    def command(line):
        vm.stdin.write((line + "\n").encode())
        vm.stdin.flush()

    def packet(kind):
        while True:
            header = vm.stdout.read(3)
            assert len(header) == 3, "VM disconnected"
            data = vm.stdout.read(int.from_bytes(header[1:], "big"))
            if header[0] == kind:
                return data

    def snapshot(line):
        command(line)
        return dict(row.split(":", 1) for row in packet(4).decode().splitlines())

    def stop_at(label):
        snapshot("break " + labels[label])
        snapshot("run")
        state = packet(4).decode()
        assert "State:Breakpoint" in state and "PC:" + labels[label] in state, state

    def tick():
        state = snapshot("tick")
        packet(3)
        packet(3)
        return state

    def memory():
        command("memdump")
        return packet(3) + packet(3)

    def control(line, expected):
        command(line)
        assert expected in packet(1).decode()

    assert b"Ready" in packet(1)
    assert snapshot("snapshot")["PC"] == "C000"
    step = tick()
    assert (step["PC"], step["R2"]) == ("C003", "8400")
    assert snapshot("reset")["PC"] == "C000"
    def check_note(period):
        stop_at("chirp_hold")
        assert memory()[0xD010:0xD013] == period.to_bytes(2, "big") + b"\1"

    check_note(15383)
    stop_at("receive")
    mem = memory()
    assert mem[0x8000:0x8400] == b" " * 1024
    assert mem[0xD012] == 0
    for byte in b"R\0\0":
        command("uart_receive")
        assert packet(5) == bytes([byte])
        packet(1)
    stop_at("receive")  # silent peer, still polling
    control("drive_connect", "connected")
    assert snapshot("reset")["PC"] == "C000"
    stop_at("retry_delay")
    mem = memory()
    assert mem[0x8000:0x800B] == b"INSERT DISK"
    assert mem[0xD010:0xD013] == (18292).to_bytes(2, "big") + b"\0"
    stop_at("retry_delay")
    demos = [(b"B", "MOVI R14, 0x42", "R14", "0042"),
             (b"K", "LDHI R2, 0x80", "R2", "8000")]
    assert len(disks) == len(demos)
    for disk, (glyph, instruction, register, value) in zip(disks, demos):
        control(f"drive_insert {disk}", "inserted")
        stop_at("boot_header")
        check_note(12194)
        stop_at("complete")
        check_note(8130)
        stop_at("handoff")
        entry = tick()
        assert (entry["PC"], entry["R7"], entry["Instruction"]) == ("2200", "7FFE", instruction), entry
        mem = memory()
        assert mem[0x2180] == 0xAC and mem[0x2200] != ord("M")
        assert mem[0x8000:0x800B] == b" " * 11
        assert mem[0xD001] & 1 == 0
        first = tick()
        assert (first["PC"], first[register]) == ("2203", value)
        for _ in range(4):
            end = tick()
        assert end["PC"] == "220B"
        assert memory()[0x8000:0x800B] == glyph + b" " * 10
        print(f"{disk.name}: {entry['PC']} {instruction} -> {first['PC']}, VDU {glyph.decode()}")
        assert snapshot("reset")["PC"] == "C000"
    with TemporaryDirectory() as temp:
        patch = Path(temp) / "patch.moss"
        # Two one-byte records exercise RAM and ROM on the direct-load path.
        patch.write_bytes(b"MOSSBF\x01\x00\x00\x00\x00\x0a\x00\x00\x00\x01\x02\xc0\x00\x00\x01\xff")
        opcode = memory()[0xC000]
        assert opcode != 0xFF
        control(f"load {patch}", "Loaded program")
        assert snapshot("snapshot")["PC"] == "0000"
        mem = memory()
        assert (mem[0], mem[0xC000]) == (2, opcode)
        assert snapshot("reset")["PC"] == "C000"
    print("PASS: ROM reset and first step, silent wire, empty-drive retries, insertion and both sector-zero payloads")


if __name__ == "__main__":
    vm_path, rom_path, *paths = sys.argv[1:]
    assert paths, "supply a disk image"
    def timeout(*_):
        raise TimeoutError("ROM check timed out")
    signal.signal(signal.SIGALRM, timeout)
    signal.alarm(25)
    with subprocess.Popen([vm_path, "--stdio"], env={**os.environ, "MOSS_ROM": rom_path},
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as vm:
        try:
            check(vm, Path(rom_path), [Path(p).resolve() for p in paths])
        finally:
            vm.kill()
