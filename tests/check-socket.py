"""Exercise the foreground VM and its framed protocol on a real named Unix socket."""
from pathlib import Path
import signal
import socket
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]


def packet(stream, kind):
    while True:
        header = stream.read(3)
        if len(header) != 3:
            raise EOFError("VM closed the connection before replying")
        size = int.from_bytes(header[1:], "big")
        payload = stream.read(size)
        assert len(payload) == size
        if header[0] == kind:
            return payload


def attach(path):
    client = socket.socket(socket.AF_UNIX)
    client.settimeout(3)
    client.connect(str(path))
    return client


def check(path, vm):
    deadline = time.monotonic() + 5
    while not path.exists():
        if vm.poll() is not None:
            raise RuntimeError(vm.stderr.read().decode().strip())
        if time.monotonic() > deadline:
            raise TimeoutError("VM did not create a socket")
        time.sleep(.01)
    with attach(path) as first, first.makefile("rb") as stream:
        assert packet(stream, 1) == b"Ready\n"
        while time.monotonic() < deadline:
            first.sendall(b"memdump\n")
            ram = packet(stream, 3) + packet(stream, 3)
            if b"READY" in ram[0x8000:0x8040]:
                break
        else:
            raise AssertionError("disk did not boot")
        with attach(path) as extra:
            assert extra.recv(1) == b""
        first.sendall(b"stop\n")
        stopped = packet(stream, 4)
        assert b"State:Paused" in stopped
    with attach(path) as second, second.makefile("rb") as stream:
        assert packet(stream, 1) == b"Ready\n"
        second.sendall(b"snapshot\nmemdump\n")
        assert packet(stream, 4) == stopped
        ram = packet(stream, 3) + packet(stream, 3)
        assert b"READY" in ram[0x8000:0x8040]


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(dir="/tmp", prefix="moss-") as directory:
        path = Path(directory) / "vm.sock"
        with subprocess.Popen([ROOT / "moss", "--socket", path, "--run",
                               "--disk", ROOT / "disks/mossmon/mossmon.mdsk"], stderr=subprocess.PIPE) as vm:
            try:
                check(path, vm)
                vm.send_signal(signal.SIGINT)
                assert vm.wait(timeout=5) == 0
                assert not path.exists()
            finally:
                if vm.poll() is None:
                    vm.kill()
    print("PASS: named bind, MOSSMON boot, busy client rejection, paused reattach and socket cleanup")
