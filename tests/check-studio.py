"""Check the debugger over Studio's framed transport using the distributed MOSSMON and echo disks."""
from pathlib import Path
from key_input import transitions
import signal
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "target/checkpoint"
DISKS = ROOT / "disks/mossmon"


def check(reader, writer):
    def command(text):
        writer.write((text + "\n").encode())
        writer.flush()

    def type_key(key):
        for edge in transitions(key):
            command(f"keyboard_send {edge:02x}")

    def packet(kind):
        while True:
            header = reader.read(3)
            assert len(header) == 3, "VM disconnected"
            payload = reader.read(int.from_bytes(header[1:], "big"))
            if header[0] == kind:
                return payload

    def snapshot(state):
        while True:
            fields = dict(line.split(":", 1) for line in packet(4).decode().splitlines())
            if fields["State"] == state:
                return fields

    def memory():
        return packet(3) + packet(3)

    def type_text(keys):
        for index, key in enumerate(keys):
            type_key(key)
            # Drain VM output and let the guest consume this key before sending
            # another. The final key can stop the CPU at the expected breakpoint.
            if index + 1 < len(keys):
                while True:
                    command("memdump")
                    if memory()[0xD004] & 1 == 0:
                        break

    def symbols(name):
        lines = (BUILD / f"{name}.moss.sym").read_text().splitlines()
        return {label: addr for addr, label in (line.split() for line in lines)}

    monitor = symbols("mossmon")
    echo = symbols("echo")
    command("devices")
    while not (status := packet(1)).startswith(b"Devices:"):
        pass
    assert status.rstrip().endswith(b"mossmon.mdsk")
    command("debug_attach")
    snapshot("Paused")
    assert len(memory()) == 65536
    command("break " + monitor["main_loop"])
    command("run")
    snapshot("Running")
    snapshot("Breakpoint")
    command("drive_eject")
    command(f"drive_insert {DISKS / 'programs/echo.mdsk'}")
    command("run")
    snapshot("Running")
    type_text(b"L\r")
    snapshot("Breakpoint")
    command("break " + echo["echo"])
    command("run")
    snapshot("Running")
    type_text(b"J 3000\r")
    assert snapshot("Breakpoint")["PC"] == "3000"
    command("break " + monitor["putchar_store"])
    command("watch 8080")
    type_key(ord("K"))
    command("run")
    snapshot("Running")
    before = snapshot("Breakpoint")
    assert before["PC"].lower() == monitor["putchar_store"]
    assert before["Instruction"] == "STB R3"
    assert [before[f"R{i}"] for i in range(16)]
    assert (before["R3"], before["R14"], before["Watch"]) == ("8080", "004B", "8080 = 20")
    assert memory()[0x8080] == 0x20
    command("tick")
    after = snapshot("Stepped")
    assert memory()[0x8080] == 0x4B
    assert after["Watch"] == "8080 = 4B"
    assert int(after["PC"], 16) == int(before["PC"], 16) + 2
    command("break " + echo["echo"])
    command("run")
    snapshot("Running")
    type_text(b"J 3000\r")
    assert snapshot("Breakpoint")["PC"] == "3000"
    command("debug_detach")
    command("snapshot")
    detached = snapshot("Breakpoint")
    assert detached["PC"] == "3000" and "Watch" not in detached
    command("run")
    snapshot("Running")
    type_text(b"ZJ 3000\rY")
    for _ in range(500):
        command("memdump")
        if b"Y" in memory()[0x8060:0x8400]:
            break
    else:
        raise AssertionError("stale breakpoint prevented echo from returning")
    command("debug_attach")
    snapshot("Running")
    command("debug_detach")
    command("snapshot")
    snapshot("Running")
    print(before["PC"], before["Instruction"], before["Watch"], "->", after["Watch"])


if __name__ == "__main__":
    def timeout(_signum, _frame):
        raise TimeoutError("Studio did not receive the expected stop")

    signal.signal(signal.SIGALRM, timeout)
    signal.alarm(15)
    with subprocess.Popen([BUILD / "vm", "--stdio", "--rom", BUILD / "boot-rom.moss",
                           "--disk", DISKS / "mossmon.mdsk"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as vm:
        try:
            check(vm.stdout, vm.stdin)
        finally:
            vm.kill()
