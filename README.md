# 0xM0SS

0xM0SS is a fantasy 16-bit computer for exploring how software interacts with hardware. It has its own instruction set, a 240 × 240 monochrome display, a keyboard, two serial ports, and a square-wave beeper. A program controls these devices through the same memory bus it uses to read and write RAM.

The repository contains the machine implementation in Rust and the assembly source for its boot firmware, MOSSMON command monitor, and applications. **0xM0SS Studio** is the development environment for writing software for the machine. The **0xM0SS** app runs that software and includes a debugger for inspecting instructions, registers, and memory.

## Run the machine

On an Apple silicon Mac, open the disk image and copy **0xM0SS.app** and **0xM0SS Studio.app** into **Applications**. Keep them together to open one from the other. Copy **Examples** and **Disks** wherever you keep projects and disk images. Both apps include the manual under **Help**. The **Manual** folder also opens in a browser via **index.html**.

Open **0xM0SS.app**. The supplied disk starts MOSSMON. At the prompt, enter `?` to list its commands. To build from source, see [Build and launch from a checkout](docs/using/checkout.html).

Open **Help → 0xM0SS Manual** in either app for the machine architecture, instruction set, memory map, and programming walkthroughs. You can also read the [manual](docs/index.html) in a browser.

## Inside the repository

| Directory | What lives there |
| --- | --- |
| [src](src/README.md) | The Rust machine and host executable. Follow a bus access from the CPU to a device. |
| [assembler](assembler/README.md) | The assembler and project builder shared by Studio and the CLI. |
| [software](software/README.md) | Boot firmware, MOSSMON, and the sources for Postcard, Echo, Keyboard, Snake, and Instrument. |
| [disks](disks/) | Ready-to-insert disk images built from the supplied programs. |
| [studio](studio/README.md) | The desktop editor, machine screen, debugger, terminal, and manual reader. |
| [editors](editors/README.md) | 0xM0SS assembly highlighting for VS Code, VSCodium, and Zed. |

## License and versions

Original 0xM0SS code, guest software, and documentation are licensed under the [Apache License 2.0](LICENSE). Third-party assets retain their own terms. See [third-party notices](THIRD-PARTY.md) for the character ROM and bundled components.

The machine, Studio, and editor integrations share the release version in `Cargo.toml`. Release tags use `vMAJOR.MINOR.PATCH`. During 0.x development, compatible fixes increment the patch version and changes that require guest software or tools to adapt increment the minor version. MOSSBF has its own format version.

## Package a macOS release

After building the machine and Studio from a checkout, run `scripts/package-release-mac.sh` for an unpacked copy or `scripts/package-dmg-mac.sh` for the disk image. Both write to `target/distribution/`. The DMG script stages its own copy, so either command can run independently.

Attach the versioned DMG and its SHA-256 checksum to the matching GitHub release. Git holds the sources, final icons, lockfiles, and ready-to-insert guest disks under `disks/`. App bundles, Studio build output, and release images stay in ignored build directories.
