# The 0xM0SS Assembler

The assembler turns one root `.masm` file and its includes into an addressed MOSSBF image. The CLI and Studio share the [project builder](project.ts) and [output writer](build.ts). A project’s `moss.toml` selects its root source, output directory, and file formats.

## Build Postcard

Run either command from the repository root with Bun installed.

```sh
(cd software/postcard && ../../moss build)
./moss build software/postcard/postcard.masm --out-dir target/postcard --emit moss,mdsk,sym
```

The first follows Postcard’s manifest and writes a disk and symbol map to its local `build/`. The second also writes the `.moss` load image. The disk begins with those same bytes and pads the last sector to 256 bytes. The symbol map lists label addresses for inspection. See [MOSSBF and disk images](../docs/reference/disk-images.html) for the on-disk layout.

## Follow a source line

[assemble.ts](assemble.ts) ties the passes together. For a change to a directive or an instruction, these are the places to check in order.

1. The [tokenizer](tokenizer.ts) recognizes the vocabulary. The [parser](parser.ts) constructs instructions, directives, labels, and macro definitions. Includes are read relative to the file containing them.
2. After macro expansion, the [resolver](resolver.ts) assigns addresses and resolves instruction expressions. The size assigned to a directive determines where the following label lands.
3. The [encoder](encoder.ts) emits the bytes at each assigned address and constructs the image header and records. For example, `.word 0x1234, 0xABCD` occupies four bytes and emits `12 34 AB CD`.
4. The builder writes the requested artifacts. Studio bundles this code into its main process, so testing a change through the desktop app requires rebuilding Studio.

Run `python3 tests/check-includes.py` from the repository root to check the public build command, emitted records, label addresses, and source diagnostics. Run `sh tests/check-media.sh` to compare freshly assembled disks with the distributed copies. For language syntax see the [assembly desk reference](../docs/reference/assembler.html). For highlighting changes see [editor support](../editors/README.md).
