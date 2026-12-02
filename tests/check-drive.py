"""Exercise a serial drive through the same framed VM commands as Studio."""
from pathlib import Path
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory


def check(vm, image, disks):
    def command(line):
        vm.stdin.write((line + "\n").encode())
        vm.stdin.flush()

    reports = bytearray()

    def packet(kind):
        while True:
            header = vm.stdout.read(3)
            assert len(header) == 3, "VM disconnected"
            payload = vm.stdout.read(int.from_bytes(header[1:], "big"))
            if header[0] == 6:
                reports.extend(payload)
            if header[0] == kind:
                return payload

    def control(line, expected):
        command(line)
        reply = packet(1).decode()
        assert expected in reply, reply

    def dump():
        command("memdump")
        return packet(3) + packet(3)

    labels = dict(reversed(line.split()) for line in
                  Path(str(image) + ".sym").read_text().splitlines())

    def load():
        control(f"load {image}", "Loaded program")
        command("break " + labels["done"])
        packet(4)

    def run_to_done():
        load()
        command("run")
        assert b"State:Running" in packet(4)
        assert b"State:Breakpoint" in packet(4)
        return dump()

    def check_disk(path):
        control(f"drive_insert {path}", "inserted")
        data = path.read_bytes()
        memory = run_to_done()
        sectors = [7, 2, 7, 0, 64]
        assert memory[0x2100:0x2105] == bytes(0 if n*256 < len(data) else 2 for n in sectors)
        expected = b"".join(data[n*256:(n+1)*256] for n in [7, 2, 7, 0])
        assert memory[0x3000:0x3000+len(expected)] == expected

    assert b"Ready" in packet(1)
    control("drive_connect", "connected")
    for disk in disks:
        check_disk(disk)
    with TemporaryDirectory() as temp:
        pattern = Path(temp) / "test pattern.mdsk"
        pattern.write_bytes(b"".join(bytes([n])*256 for n in range(64)))
        check_disk(pattern)
        control("terminal_connect", "connected")
        reports.clear()
        check_disk(pattern)
        assert reports == bytes([7, 2, 7, 0, 64]), reports
        reports.clear()
        load()
        command("break " + labels["copy"])
        packet(4)
        command("run")
        packet(4)
        assert b"State:Breakpoint" in packet(4)
        control("terminal_send a5", "sent byte")
        control("terminal_disconnect", "disconnected")
        command("break " + labels["done"])
        packet(4)
        command("run")
        packet(4)
        assert b"State:Breakpoint" in packet(4)
        memory = dump()
        assert reports == bytes([7]), reports
        assert memory[0xD009] & 1 and memory[0xD008] == 0xA5
        assert memory[0xD001] & 1 == 0
        assert memory[0x2100:0x2105] == bytes([0, 0, 0, 0, 2])
        assert memory[0x3000:0x3400] == b"".join(bytes([n])*256 for n in [7, 2, 7, 0])
        print("PASS: UART 1 reported 07 02 07 00 40; unplugged during first read, all disk results identical")
        pattern.write_bytes(b"x")
        control(f"drive_insert {pattern}", "whole 256-byte sectors")
        assert run_to_done()[0x3000:0x3100] == bytes([7])*256
    control("drive_eject", "ejected")
    assert run_to_done()[0x2100:0x2105] == bytes([1])*5
    control("drive_disconnect", "disconnected")
    load()
    command("run")
    packet(4)
    # Wait until the guest finishes transmitting with nobody reading the link.
    command("break " + labels["receive"])
    while b"State:Breakpoint" not in packet(4):
        pass
    command("break off")
    packet(4)
    for byte in [ord("R"), 0, 7]:
        command("uart_receive")
        assert packet(5) == bytes([byte])
        packet(1)
    memory = dump()
    assert memory[0xD001] & 1 == 0
    assert memory[0x2100:0x2105] == bytes(5)
    print("PASS: both program disks, sector order 7/2/7/0, range error, failed replacement, empty drive and silent unplugged link")


if __name__ == "__main__":
    def timeout(*_):
        raise TimeoutError("VM did not reach the expected drive state")

    signal.signal(signal.SIGALRM, timeout)
    signal.alarm(25)
    with subprocess.Popen([sys.argv[1], "--stdio"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as vm:
        try:
            check(vm, Path(sys.argv[2]).resolve(), [Path(s).resolve() for s in sys.argv[3:]])
        finally:
            vm.kill()
