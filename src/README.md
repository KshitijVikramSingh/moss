# The 0xM0SS machine

Start in [moss16/mossvm.rs](moss16/mossvm.rs). Its device setup shows what is connected to the CPU, its reset path shows how ROM appears at C000, and its tick method shows which parts advance together. The [MOSS16 library interface](moss16/mod.rs) lets a caller step the machine, supply key transitions or serial bytes, and inspect a frame or a memory dump.

## Follow a bus access

Take `STB R2` with R2 set to 8000. The [CPU](cpu/mod.rs) decodes the instruction and writes the low byte of R14 through the [bus](bus/mod.rs). The bus selects the VDU and passes it the offset within its address range. The [VDU](vdu/mod.rs) stores the character code. When [scanout](scanout/mod.rs) reaches that cell, the VDU looks up the relevant pixel in its [font ROM](vdu/char.rs). The debugger can peek at the same address without advancing the machine or consuming device input.

| If you are changing… | Start here |
| --- | --- |
| Opcodes, stack frames, interrupts | [Instruction descriptions](cpu/isa.rs) and [CPU execution](cpu/mod.rs). The assembler has its own [encoding table](../assembler/isa.ts). |
| Addresses and timing | [Machine constants](constants.rs) and [device connections](moss16/mossvm.rs). |
| Input and sound | The [keyboard queue](keyboard/mod.rs), [UART registers](uart/mod.rs), and [beeper](beeper/mod.rs). |
| Disk insertion or sector replies | The [serial drive](serial_drive/mod.rs). The drive exchanges bytes with UART 0. The CPU reaches the UART through the bus. |

## Run it

The [host executable](main.rs) loads the configured ROM and disk, advances the machine, exchanges bytes with attached devices, and serves the screen and debugger over a socket or standard I/O. The [boot firmware](../software/firmware/boot-rom.masm) runs inside the machine and decides what to do with sector zero.

From the repository root, run `cargo test --locked` for the Rust tests or `scripts/build-machine.sh` to build the VM, firmware, and disks under `target/checkpoint/`. For the screen and Studio, follow [Build and launch from a checkout](../docs/using/checkout.html).
