use std::sync::{Arc, Mutex};

use crate::constants::{KEYBOARD_DEVICE_ADDRESS, KEYBOARD_DEVICE_SIZE, MEMORY_BANK_SIZE_2K, MEMORY_BANK_SIZE_8K, SCANOUT_ADDRESS, SCANOUT_SIZE, UART_DEVICE_ADDRESS, UART_DEVICE_SIZE, VDU_ADDRESS};
use crate::cpu::{CPU};
use crate::bus::{Bus};
use crate::scanout::{Scanout};
use crate::uart::{UARTDevice};
use crate::vdu::{VDU};
use crate::memory::Memory;
use crate::keyboard::{KeyboardDevice};

const ROM_BASE: u16 = 0xC000;

pub struct MOSSVM {
    rom: Option<Memory>,
    cpu: CPU,
    bus: Bus,
    uart: [Arc<Mutex<UARTDevice>>; 2],
    keyboard: Arc<Mutex<KeyboardDevice>>,

    pending_interrupts: u8,
}

impl MOSSVM {
    pub fn new() -> Self {
        Self {
            cpu: CPU::new(),
            rom: None,
            bus: Bus::new(),
            uart: std::array::from_fn(|_| Arc::new(Mutex::new(UARTDevice::new()))),
            keyboard: Arc::new(Mutex::new(KeyboardDevice::new())),

            pending_interrupts: 0,
        }
    }

    pub fn init(&mut self) {
        self.reset();
    }

    pub fn attach_default_devices(&mut self) {
        let mem_bank0 = Memory::new(MEMORY_BANK_SIZE_8K);
        let mem_bank1 = Memory::new(MEMORY_BANK_SIZE_8K);
        let mem_bank2 = Memory::new(MEMORY_BANK_SIZE_8K);
        let mem_bank3 = Memory::new(MEMORY_BANK_SIZE_8K);

        let vdu = Arc::new(Mutex::new(VDU::new()));
        let scanout = Scanout::new(vdu.clone());

        self.bus.add_device("Beeper".into(), crate::beeper::ADDRESS, 3, Box::new(crate::beeper::Beeper::default()), true, true);
        let mem_bank4 = Memory::new(MEMORY_BANK_SIZE_8K);

        self.bus.add_device("Memory Bank 0".to_string(), 0x0000, MEMORY_BANK_SIZE_8K, Box::new(mem_bank0), true, true);
        self.bus.add_device("Memory Bank 1".to_string(), 0x2000, MEMORY_BANK_SIZE_8K, Box::new(mem_bank1), true, true);
        self.bus.add_device("Memory Bank 2".to_string(), 0x4000, MEMORY_BANK_SIZE_8K, Box::new(mem_bank2), true, true);
        self.bus.add_device("Memory Bank 3".to_string(), 0x6000, MEMORY_BANK_SIZE_8K, Box::new(mem_bank3), true, true);

        self.bus.add_device("VDU".to_string(), VDU_ADDRESS, MEMORY_BANK_SIZE_2K, Box::new(vdu), true, true);
        self.bus.add_device("Scanout".to_string(), SCANOUT_ADDRESS, SCANOUT_SIZE, Box::new(scanout), true, true);
        
        for (port, address) in [UART_DEVICE_ADDRESS, crate::constants::UART1_DEVICE_ADDRESS].into_iter().enumerate() {
            self.bus.add_device(format!("UART {port}"), address, UART_DEVICE_SIZE, Box::new(self.uart[port].clone()), true, true);
        }
        self.bus.add_device("Keyboard".to_string(), KEYBOARD_DEVICE_ADDRESS, KEYBOARD_DEVICE_SIZE, Box::new(self.keyboard.clone()), true, true);

        self.bus.add_device("Memory Bank 4".to_string(), 0xE000, MEMORY_BANK_SIZE_8K, Box::new(mem_bank4), true, true);
    }

    pub fn reset(&mut self) {
        self.cpu.reset();
        self.bus.reset();
        *self.keyboard.lock().unwrap() = KeyboardDevice::new();
        for uart in &self.uart { *uart.lock().unwrap() = UARTDevice::new(); }
        self.attach_default_devices();
        if let Some(rom) = &self.rom {
            self.bus.add_device("Boot ROM".into(), ROM_BASE, MEMORY_BANK_SIZE_2K, Box::new(rom.clone()), true, false);
            self.cpu.pc = ROM_BASE;
        }

        self.pending_interrupts = 0;
    }

    pub fn fill_uart(&mut self, port: usize, pending: &mut std::collections::VecDeque<u8>) {
        self.uart[port].lock().unwrap().fill_rx(pending)
    }

    pub fn pc(&self) -> u16 { self.cpu.pc }

    pub fn inspect(&mut self, watch: Option<u16>) -> String {
        use crate::cpu::isa::{Format, INSTRUCTION_SET};
        use std::fmt::Write;
        let pc = self.cpu.pc;
        let mut out = format!("PC:{pc:04X}\n");
        for i in 0..16 {
            writeln!(out, "R{i}:{:04X}", self.cpu.read_reg(i)).unwrap();
        }
        let opcode = self.bus.peek(pc);
        let decoded = INSTRUCTION_SET.iter().find(|i| i.opcode == opcode);
        out.push_str("Bytes:");
        for offset in 0..decoded.map_or(1, |i| i.length) {
            if offset != 0 { out.push(' '); }
            let byte = self.bus.peek(pc.wrapping_add(u16::from(offset)));
            write!(out, "{byte:02X}").unwrap();
        }
        out.push('\n');
        if let Some(i) = decoded {
            let a = self.bus.peek(pc.wrapping_add(1));
            let b = self.bus.peek(pc.wrapping_add(2));
            let operand = match i.format {
                Format::Null => String::new(),
                Format::Reg { .. } => format!(" R{a}"),
                Format::RegReg { .. } => format!(" R{a}, R{b}"),
                Format::RegImm { .. } | Format::MemRel { .. } => format!(" R{a}, 0x{b:02X}"),
                Format::AbsAddr { .. } => format!(" 0x{a:02X}{b:02X}"),
                Format::Rel { .. } => format!(" {:+}", a as i8),
                Format::Sys { .. } => format!(" 0x{a:02X}"),
            };
            writeln!(out, "Instruction:{}{operand}", i.mnemonic).unwrap();
        } else {
            out.push_str("Instruction:Unknown\n");
        }
        if let Some(addr) = watch {
            let byte = self.bus.peek(addr);
            writeln!(out, "Watch:{addr:04X} = {byte:02X}").unwrap();
        }
        out
    }

    pub fn tick(&mut self) {
        self.pending_interrupts = self.bus.tick(self.pending_interrupts);

        if self.pending_interrupts & self.cpu.interrupt_mask != 0 && self.cpu.interrupt_enabled != 0 && !self.cpu.halted {
            self.handle_interrupts();
        }

        self.cpu.tick(&mut self.bus);
    }

    pub fn drain_audio(&mut self, output: &mut Vec<i16>) {
        self.bus.get_device_mut("Beeper").unwrap().drain_audio(output);
    }

    pub fn get_framebuffer(&mut self) -> Vec<u8> {
        if let Some(scanout) = self.bus.get_device_mut("Scanout") {
            scanout.get_framebuffer().unwrap_or_else(|| {
                panic!("Scanout device does not support framebuffer");
            }).to_vec()
        } else {
            panic!("Scanout device not found");
        }
    }

    pub fn uart_receive(&self, port: usize, byte: u8) {
        self.uart[port].lock().unwrap().receive_byte(byte);
    }

    pub fn uart_consume(&self, port: usize) -> Option<u8> {
        self.uart[port].lock().unwrap().consume_tx_byte()
    }

    pub fn receive_keyboard_byte(&self, byte: u8) {
        self.keyboard.lock().unwrap().receive_byte(byte);
    }

    pub fn memdump_raw(&mut self) -> Vec<u8> {
        self.bus.memdump_raw()
    }

    pub fn memdump(&mut self) -> String {
        self.bus.memdump()
    }

    pub fn install_rom(&mut self, image: &[u8]) -> Result<(), &'static str> {
        let mut rom = Memory::new(MEMORY_BANK_SIZE_2K);
        let mut entry_present = false;
        for (address, data) in decode_image(image)?.records {
            let start = address.checked_sub(ROM_BASE).ok_or("record below ROM")? as usize;
            if start + data.len() > MEMORY_BANK_SIZE_2K { return Err("record outside ROM"); }
            entry_present |= start == 0 && !data.is_empty();
            for (offset, &byte) in data.iter().enumerate() {
                rom.write_u8((start + offset) as u16, byte);
            }
        }
        if !entry_present { return Err("missing reset instruction"); }
        self.rom = Some(rom);
        self.reset();
        Ok(())
    }

    pub fn load_program(&mut self, program: &[u8], reset: bool) -> Result<(), &'static str> {
        let image = decode_image(program)?;
        if reset { self.reset(); }
        for (address, data) in image.records {
            for (offset, &byte) in data.iter().enumerate() {
                self.bus.write_u8(address + offset as u16, byte);
            }
        }
        self.cpu.pc = image.entry.unwrap_or(0);
        Ok(())
    }

    fn handle_interrupts(&mut self) {
        for irq in 0..8 {
            if self.pending_interrupts & self.cpu.interrupt_mask & (1 << irq) != 0 {
                self.pending_interrupts &= !(1 << irq);
                self.cpu.enter_pending_irq(&mut self.bus, irq);
                break;
            }
        }
    }
}

struct Image<'a> {
    entry: Option<u16>,
    records: Vec<(u16, &'a [u8])>,
}

fn decode_image(image: &[u8]) -> Result<Image<'_>, &'static str> {
    let fields = image.strip_prefix(b"MOSSBF\x01").ok_or("invalid MOSSBF header")?;
    let header = fields.get(..5).ok_or("short MOSSBF header")?;
    let address = u16::from_be_bytes([header[1], header[2]]);
    let entry = match header[0] {
        0 => None, 1 | 2 => Some(address), _ => return Err("unknown MOSSBF kind"),
    };
    let mut bytes = &fields[5..];
    if bytes.len() != u16::from_be_bytes([header[3], header[4]]) as usize {
        return Err("invalid MOSSBF stream length");
    }
    let mut records = Vec::new();
    while !bytes.is_empty() {
        let header = bytes.get(..4).ok_or("short record header")?;
        let address = u16::from_be_bytes([header[0], header[1]]);
        let length = u16::from_be_bytes([header[2], header[3]]) as usize;
        let data = bytes.get(4..4 + length).ok_or("short record")?;
        if address as usize + length > 65536 { return Err("record crosses end of memory"); }
        records.push((address, data));
        bytes = &bytes[4 + length..];
    }
    if let Some(pc) = entry {
        if !records.iter().any(|&(base, data)| pc >= base && ((pc-base) as usize) < data.len()) {
            return Err("entry outside loaded bytes");
        }
    }
    Ok(Image { entry, records })
}

#[cfg(test)]
mod machine_tests {
    use super::*;
    use crate::constants::*;

    fn machine() -> MOSSVM {
        let mut vm = MOSSVM::new();
        vm.init();
        vm
    }

    #[test]
    fn relative_jumps_and_fetch_cross_the_address_boundary() {
        let mut vm = machine();
        vm.bus.write_u16(0xffff, 0x6602); // JREL +2 across the end of RAM
        vm.cpu.pc = 0xffff;
        vm.tick();
        assert_eq!(vm.pc(), 3);
        vm.bus.write_u16(3, 0x66fa);
        vm.tick();
        assert_eq!(vm.pc(), 0xffff);
        vm.bus.write_u16(0x1fff, 0xabcd);
        assert_eq!(vm.bus.read_u16(0x1fff), 0xabcd);
    }

    #[test]
    fn unclaimed_cycles_read_high_and_preserve_adjacent_device_effects() {
        let mut vm = machine();
        vm.bus.write_u16(0xd012, 0x0100);
        assert_eq!(vm.bus.read_u16(0xd012), 0x01ff);

        vm.uart_receive(1, 0x42);
        vm.cpu.pc = 0xd007;
        let snapshot = vm.inspect(Some(0xd007));
        assert!(snapshot.contains("Bytes:FF\nInstruction:Unknown\n"));
        assert!(snapshot.contains("Watch:D007 = FF"));
        assert_eq!(&vm.memdump_raw()[0xd007..=0xd008], &[0xff, 0x42]);
        assert_eq!(vm.bus.read_u16(0xd007), 0xff42);
        assert_eq!(vm.bus.read_u8(0xd008), 0);

        vm.bus.write_u16(INTVEC_PANIC, 0x3600);
        vm.tick();
        assert_eq!((vm.pc(), vm.cpu.read_reg(1)), (0x3600, u16::from(PANIC_ILLEGAL)));
        assert_eq!(vm.bus.read_u16(vm.cpu.read_reg(7)), 0xd007);
    }

    #[test]
    fn system_interrupt_and_trap_return_from_their_own_slots() {
        for (opcode, operand, vector) in [(0x70, 42, INTVEC_SYS), (0x71, 3, IVT_START + 6), (0x72, 99, INTVEC_TRAP)] {
            let mut vm = machine();
            vm.bus.write_u16(0, u16::from_be_bytes([opcode, operand]));
            vm.bus.write_u16(vector, 0x3600);
            vm.bus.write_u8(0x3600, 0x03); // RTI
            vm.cpu.write_reg(1, 0xabcd);
            vm.cpu.interrupt_mask = 0;
            vm.cpu.interrupt_enabled = 0;
            vm.cpu.compf = -1;
            vm.cpu.write_reg(2, 0x4321);
            vm.tick();
            assert_eq!(vm.pc(), 0x3600);
            assert_eq!(vm.cpu.read_reg(1), u16::from(operand));
            vm.cpu.write_reg(2, 0xffff);
            vm.cpu.compf = 1;
            vm.tick();
            assert_eq!((vm.pc(), vm.cpu.read_reg(2), vm.cpu.compf), (2, 0x4321, -1));
            assert_eq!(vm.cpu.read_reg(1), 0xabcd);
            assert_eq!(vm.cpu.interrupt_enabled, 0);
            assert_eq!(vm.cpu.read_reg(7), STACK_START);
        }
    }

    #[test]
    fn scanout_delivers_the_selected_irq_and_defers_it_inside_a_handler() {
        let mut vm = machine();
        vm.bus.write_u8(0, 0x53); // JMP 0000
        vm.bus.write_u16(INTVEC_HBLANK, 0x3500);
        vm.bus.write_u8(0x3500, 0x03); // RTI
        vm.bus.write_u16(INTVEC_VBLANK, 0x3600);
        // PUSH R14, LDB R2, INC R14, STB R2, CMPI R2,0, POP R14, RTI
        let handler = [0x50,14, 0x42,2, 0x12,14, 0x43,2, 0x31,2,0, 0x51,14, 0x03];
        for (offset, byte) in handler.into_iter().enumerate() {
            vm.bus.write_u8(0x3600 + offset as u16, byte);
        }
        vm.cpu.write_reg(2, 0x4000);
        vm.cpu.write_reg(14, 0xabcd);
        vm.cpu.compf = -1;
        vm.bus.write_u8(SCANOUT_ADDRESS, 3);
        for _ in 1..FRAME_WIDTH { vm.tick(); }
        vm.cpu.interrupt_enabled = 0;
        vm.tick();
        assert_eq!(vm.pending_interrupts, 1 << INTVEC_HBLANK_IDX);
        vm.cpu.interrupt_enabled = 0xff;
        vm.tick();
        assert_eq!(vm.pending_interrupts, 0);
        assert_eq!(vm.pc(), 0); // HBLANK slot executed RTI
        for _ in FRAME_WIDTH+1..FRAME_HEIGHT*SCANLINE_WIDTH-1 { vm.tick(); }
        vm.tick();
        assert_eq!(vm.pc(), 0x3602);
        // A horizontal IRQ arriving during the handler must wait for RTI.
        vm.pending_interrupts |= 1 << INTVEC_HBLANK_IDX;
        for _ in 0..6 { vm.tick(); }
        assert_eq!(vm.pending_interrupts, 1 << INTVEC_HBLANK_IDX);
        assert_eq!(vm.pc(), 0);
        assert_eq!(vm.bus.read_u8(0x4000), 1);
        assert_eq!((vm.cpu.read_reg(14), vm.cpu.compf), (0xabcd, -1));
        vm.tick();
        assert_eq!(vm.pending_interrupts, 0);
        assert_eq!(vm.pc(), 0);
        assert_eq!(vm.bus.read_u8(SCANOUT_STATUS_REGISTER_ADDRESS) & 2, 2);
    }

    #[test]
    fn nested_requests_and_faults_halt_at_the_offending_instruction() {
        for (instruction, cause) in [(0x702a, PANIC_INTR), (0xff00, PANIC_ILLEGAL)] {
            let mut vm = machine();
            vm.bus.write_u16(0, 0x702a);
            vm.bus.write_u16(INTVEC_SYS, 0x3600);
            vm.bus.write_u16(0x3600, instruction);
            vm.tick();
            let sp = vm.cpu.read_reg(7);
            vm.tick();
            assert!(vm.cpu.halted);
            assert_eq!((vm.pc(), vm.cpu.read_reg(1)), (0x3600, u16::from(cause)));
            assert_eq!(vm.cpu.read_reg(7), sp);
        }
    }

    #[test]
    fn invalid_operands_and_stack_bounds_take_guest_fault_paths() {
        for (instruction, code) in [([0x20, 16, 0], PANIC_ILLEGAL), ([0x27, 0, 2], PANIC_ILLEGAL),
                                    ([0x71, 8, 0], PANIC_ILLEGAL), ([0x51, 0, 0], PANIC_STACK),
                                    ([0x02, 0, 0], PANIC_STACK), ([0x03, 0, 0], PANIC_STACK)] {
            let mut vm = machine();
            vm.cpu.write_reg(2, 16);
            for (i, byte) in instruction.into_iter().enumerate() { vm.bus.write_u8(i as u16, byte); }
            vm.tick();
            assert_eq!((vm.pc(), vm.cpu.read_reg(1)), (0, u16::from(code))); // zero is a valid vector
            assert_eq!(vm.bus.read_u16(vm.cpu.read_reg(7)), 0);
        }
        for opcode in [0x50, 0x52, 0x54] {
            let mut vm = machine();
            vm.bus.write_u8(0, opcode);
            vm.cpu.write_reg(7, STACK_END);
            vm.tick();
            assert!(vm.cpu.halted);
            assert_eq!(vm.cpu.read_reg(7), STACK_END);
        }
    }
}
