"""Boot MOSSMON and exercise returning application disks on one serial drive."""
import os
from pathlib import Path
from key_input import transitions
import signal
import subprocess
import sys
import time
from tempfile import TemporaryDirectory


def check(vm, monitor, keyboard):
    def command(text):
        vm.stdin.write((text + "\n").encode())
        vm.stdin.flush()

    def packet(kind):
        while True:
            header = vm.stdout.read(3)
            assert len(header) == 3, "VM disconnected"
            payload = vm.stdout.read(int.from_bytes(header[1:], "big"))
            if header[0] == kind:
                return payload

    def drive(text, expected):
        command(text)
        assert expected in packet(1)

    def expect_screen(suffix):
        for _ in range(2000):
            command("memdump")
            ram = packet(3) + packet(3)
            cells = ram[0x8000:0x8400]
            screen = b"\n".join(cells[i:i+32].rstrip() for i in range(0, 1024, 32)).rstrip()
            if screen.endswith(suffix):
                return ram
        raise AssertionError((suffix, screen))

    def type_keys(keys):
        for byte in keys:
            for edge in transitions(byte):
                command(f"keyboard_send {edge:02x}")
            time.sleep(0.009)
            # Wait for the guest to consume this key before sending another burst.
            for _ in range(2000):
                command("memdump")
                ram = packet(3) + packet(3)
                if ram[0xD004] & 1 == 0:
                    break
            else:
                raise AssertionError("guest did not consume keyboard input")

    packet(1)
    drive("drive_connect", b"connected")
    drive(f"drive_insert {keyboard}", b"inserted")
    command("run")
    assert expect_screen(b"NOT BOOTABLE")[0x3400:0x3440] == bytes(64)
    drive(f"drive_insert {monitor}", b"inserted")
    before = expect_screen(b"0xM0SS READY\n>")
    type_keys(b"L\r")
    after = expect_screen(b">L\n?\n>")
    assert before[:0x1000] == after[:0x1000], "self-load modified resident code"
    drive("drive_eject", b"ejected")
    type_keys(b"L\r")
    expect_screen(b">L\n?\n>")
    drive(f"drive_insert {keyboard}", b"inserted")
    type_keys(b"L\r")
    expect_screen(b">L\nENTRY 3400\n>")
    for key in [b"K", b"Z"]:
        type_keys(b"J 3400\r")
        title = b"0xM0SS Keyboard. Esc Quits."
        opening = expect_screen(title)
        assert opening[0x8000:0x8400] == title.ljust(1024, b" ")
        type_keys(b"abc" + bytes([130, 130]) + key + bytes([129, 131]) + b"x")
        expect_screen(title + b"\na" + key + b"c\n   x")
        type_keys(bytes([8, 128]) + b"qQ\x1b")
        expect_screen(title + b"\na" + key + b"cqQ\n>")
    # Swap media once, then enter the same loaded guest twice without a reset.
    snake = Path(keyboard).with_name("snake.mdsk")
    drive("drive_eject", b"ejected")
    drive(f"drive_insert {snake}", b"inserted")
    type_keys(b"L\r")
    expect_screen(b">L\nENTRY 3400\n>")
    center = 15 * 32 + 15

    head_tile, body_tile = ord("@"), ord("o")
    foods = (3, 13, 15, 5)

    def wait_body(head, neck, tail):
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            command("memdump")
            ram = packet(3) + packet(3)
            cells = ram[0x8000:0x8400]
            if cells[head] == head_tile and cells[neck] == cells[tail] == body_tile and sum(cells.count(tile) for tile in foods) == 1:
                return ram
            time.sleep(0.005)
        raise AssertionError(("Three-cell shape did not appear", head, neck, tail))

    # The prompt and its text share these cells with Snake. On quit only the
    # monitor's freshly printed prompt should differ from the original screen.
    for run in range(3):
        type_keys(b"J 3400")
        original = expect_screen(b">J 3400")
        type_keys(b"\r")
        opening = wait_body(center, center - 1, center - 2)[0x8000:0x8400]
        assert opening[center + 4] == foods[0]
        assert opening.count(b" ") == 928, "monitor text leaked into playfield"
        if run == 0:
            type_keys(b"qQ")
            type_keys(bytes([0x82]))  # a reversal is ignored
            edge = 15 * 32
            wait_body(edge, edge + 29, edge + 28)  # right through the opening
            wait_body(center, center - 1, center - 2)
            type_keys(bytes([0x80]))
            wait_body(29 * 32 + 15, 15, 32 + 15)  # up through the opening
            type_keys(bytes([0x83]))  # follow the bottom edge into the wall
            wait_body(29 * 32 + 17, 29 * 32 + 16, 29 * 32 + 15)
            assert b"SCORE: 1 " in expect_screen(b"R: RETRY   ESC: QUIT")[0x8000:0x8400]
        elif run == 1:
            type_keys(bytes([0x81, 0x82]))  # pending turn cannot permit reversal
            wait_body(center + 32, center, center - 1)
        else:
            for round_number in range(2):
                first = center + 4
                fed = wait_body(first, first - 1, first - 2)[0x8000:0x8400]
                assert fed[first-3:first+1] == bytes([body_tile]*3 + [head_tile]) and fed.count(body_tile) == 3
                second = first + 197
                assert fed[second] == foods[1]
                corner = second - 6 * 32
                wait_body(corner, corner - 1, corner - 2)
                type_keys(bytes([0x81]))
                fed = wait_body(second, second - 32, second - 64)[0x8000:0x8400]
                assert fed.count(body_tile) == 4, "second bite should grow to five cells"
                type_keys(bytes([0x82]))
                wait_body(second - 1, second, second - 32)
                type_keys(bytes([0x80]))
                wait_body(second - 33, second - 1, second)
                type_keys(bytes([0x83]))  # hits the body
                result = expect_screen(b"R: RETRY   ESC: QUIT")[0x8000:0x8400]
                assert b"GAME OVER" in result and b"SCORE: 2 " in result
                if round_number == 0:
                    type_keys(b"qQxr")  # ignore unrelated keys, restart without reloading
                    fresh = wait_body(center, center - 1, center - 2)[0x8000:0x8400]
                    assert fresh == opening
                else:
                    type_keys(b"\x1b")
        if run < 2:
            type_keys(b"\x1b")
        returned = expect_screen(b">J 3400\n>")
        cells = returned[0x8000:0x8400]
        expected = bytearray(original[0x8000:0x8400])
        # Cursor now sits just to the right of the new monitor prompt.
        row = returned[0x8402]
        expected[row * 32] = ord(">")
        assert cells == expected, "guest left marks in the VDU map"
        assert returned[0x8400] == original[0x8400]
    type_keys(b"M 5800")
    expect_screen(b">M 5800")
    type_keys(b" A5\r")
    assert expect_screen(b">M 5800 A5\n>")[0x5800] == 0xA5
    print("PASS: Snake draws the arena, hits a wall, grows twice, collides, and restores MOSSMON on all three runs")
    drive(f"drive_insert {Path(keyboard).with_name('instrument.mdsk')}", b"inserted")
    type_keys(b"L\r")
    expect_screen(b">L\nENTRY 3400\n>")
    type_keys(b"J 3400\r")
    legend = b"A S D F G H J K   ESC: QUIT"
    ram = expect_screen(legend)
    legend_addr = ram.index(legend, 0x8000, 0x8400)

    def note(edge, period):
        command(f"keyboard_send {edge:02x}")
        for _ in range(1000):
            command("memdump")
            ram = packet(3) + packet(3)
            if ram[0xd012] == int(bool(period)) and (not period or int.from_bytes(ram[0xd010:0xd012], "big") == period):
                marked = bytearray(legend)
                if period:
                    marked[{c: 1, d: 3}[period]] = 0x0d
                if ram[legend_addr:legend_addr + len(legend)] == marked:
                    return
        raise AssertionError((edge, period))

    c, d = 7691, 6852
    note(4, c)
    note(22, d)
    note(22 | 128, c)
    note(4 | 128, 0)
    note(22, d)
    note(4, c)
    note(22 | 128, c)
    note(0xff, 0)
    note(4, c)
    type_keys(b"\x1b")
    assert expect_screen(b"ESC: QUIT\n>")[0xd012] == 0
    print("PASS: instrument plays overlapping keys in both orders, handles focus reset and returns silent")
    # Force a record across sector boundaries and retry after a truncated medium.
    with TemporaryDirectory() as temp:
        path = Path(temp) / "cross.mdsk"
        data = bytes(range(256)) * 2
        records = b"\x40\x00\x02\x00" + data
        frame = b"MOSSBF\x01\x00\x00\x00" + len(records).to_bytes(2, "big") + records
        path.write_bytes(frame[:7] + b"\x01\x40\x00" + frame[10:256])
        drive(f"drive_insert {path}", b"inserted")
        type_keys(b"L\r")
        expect_screen(b">L\n?\n>")
        path.write_bytes(frame.ljust(768, b"\0"))
        drive(f"drive_insert {path}", b"inserted")
        type_keys(b"L\r")
        assert expect_screen(b">L\n>")[0x4000:0x4200] == data
    # Recognize invalid headers before loading, and reject invalid boot records before handoff.
    with TemporaryDirectory() as temp:
        path = Path(temp) / "bad-boot.mdsk"
        original = Path(monitor).read_bytes()
        bad_version = bytearray(original)
        bad_version[6] = 2
        bad_address = b"MOSSBF\x01\x02\x70\x00\x00\x06\x6f\xff\x00\x02XY".ljust(256, b"\0")
        missing_entry = bytearray(original)
        missing_entry[8:10] = b"\x50\x00"
        for disk, message in [(bad_version, b"NOT BOOTABLE"), (bad_address, b"!"),
                              (missing_entry, b"!"), (original[:512], b"!")]:
            path.write_bytes(disk)
            drive(f"drive_insert {path}", b"inserted")
            command("reset")
            packet(4)
            command("run")
            expect_screen(message)
    print("PASS: malformed boot version, overlapping record and truncated boot medium")
    print("PASS: callable media rejected at reset, MOSSMON boot, self-load rejection, empty drive, disk load, two Escape returns and multi-sector recovery")


if __name__ == "__main__":
    binary, rom, monitor, keyboard = sys.argv[1:]
    signal.alarm(65)
    with subprocess.Popen([binary, "--stdio"], env={**os.environ, "MOSS_ROM": rom},
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as vm:
        try:
            check(vm, monitor, keyboard)
        finally:
            vm.kill()
