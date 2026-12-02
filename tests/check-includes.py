"""Exercise source-relative assembly and diagnostics through the public build command."""
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

MOSS = Path(__file__).resolve().parents[1] / "moss"

with TemporaryDirectory() as temp:
    workspace = Path(temp).resolve()
    program = workspace / "src"
    nested = program / "library"
    nested.mkdir(parents=True)
    root = program / "program.masm"
    common = nested / "common.masm"
    leaf = nested / "data;bytes.masm"
    root.write_text('.entry start\n.org 0x3000\nstart:\n    JMP done\n.include "library/common.masm"\n')
    common.write_text('.include "data;bytes.masm" ; relative to this file\ndone:\n    RET\n')
    leaf.write_text('.byte 0x41, 0x42\n.word 0x1234, 0xabcd\n')
    args = [MOSS, "build", root, "--emit", "moss,sym", "--out-dir", workspace]
    subprocess.run(args, cwd=workspace, check=True, capture_output=True)
    assert (workspace / "program.moss.sym").read_text().splitlines() == ["3000 start", "3009 done"]
    original = (workspace / "program.moss").read_bytes()
    # Each directive is one load record. Check destination, length and all payload bytes.
    assert original[12:] == bytes.fromhex(
        "3000 0003 53 3009  3003 0002 4142  3005 0004 1234 abcd  3009 0001 02"
    )
    for content, message in [
        ('.byte 1, "A"', "numeric"),
        ('.word 1, R2', "numeric"),
        ('.word', "numeric"),
        ('.include "../program.masm"', "Include cycle"),
        ('.include "absent.masm"', "absent.masm"),
        ('.include 123', "quoted source path"),
        ('JMP missing_label', "label"),
        ('.string 42', "string literal"),
        ('MOV R2', "operand count"),
        ('ADD 0, R3', "Expected register"),
        ('MOVI R1, done', "Expected a byte"),
        ('start:', "Duplicate label"),
    ]:
        leaf.write_text('; first line\n' + content + '\n')
        result = subprocess.run(args, cwd=workspace, capture_output=True, text=True)
        assert result.returncode and f"{leaf}:2:" in result.stderr and message in result.stderr, result.stderr
        assert (workspace / "program.moss").read_bytes() == original
print("PASS: nested includes, shared labels, file and line diagnostics, failed rebuild preserves output")
