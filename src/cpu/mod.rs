use crate::{bus::Bus, constants::{REGISTER_COUNT, REGISTER_MEMORY_OPERAND, REGISTER_RETURN_ADDRESS, REGISTER_STACK_POINTER, REGISTER_ZERO}, cpu::isa::{Instruction, INSTRUCTION_SET}};
pub mod isa;

use crate::constants::{STACK_START, STACK_END, CPU_STATE_SIZE, IVT_START, INTVEC_SYS_IDX, INTVEC_TRAP_IDX, INTVEC_PANIC_IDX, PANIC_ILLEGAL, PANIC_STACK, PANIC_INTR};

fn decode_instruction(opcode: u8) -> Option<&'static Instruction> {
    INSTRUCTION_SET.iter().find(|&instr| instr.opcode == opcode)
}

pub struct CPU {
    pub registers: [u16; REGISTER_COUNT],
    pub pc: u16,
    pub compf: i8,
    pub interrupt_enabled: u8,
    pub interrupt_mask: u8,
    pub halted: bool,
    in_handler: bool,
}

impl CPU {
    pub fn new() -> Self {
        let mut cpu = CPU {
            registers: [0; REGISTER_COUNT],
            pc: 0,
            compf: 0,
            interrupt_enabled: 0xFF,
            interrupt_mask: 0xFF,
            halted: false,
            in_handler: false,
        };

        cpu.registers[REGISTER_STACK_POINTER as usize] = STACK_START;
        cpu
    }

    pub fn read_reg(&self, index: u8) -> u16 {
        if index == REGISTER_ZERO { return 0; }
        self.registers[index as usize]
    }

    pub fn write_reg(&mut self, index: u8, value: u16) {
        if index == REGISTER_ZERO { return; }
        self.registers[index as usize] = value;
    }

    pub(crate) fn enter_pending_irq(&mut self, bus: &mut Bus, code: u8) {
        self.enter_vector(bus, code, None, self.pc, self.pc);
    }

    fn halt_at(&mut self, pc: u16, cause: u8) {
        self.pc = pc;
        self.write_reg(REGISTER_RETURN_ADDRESS, u16::from(cause));
        self.halted = true;
    }

    fn enter_vector(&mut self, bus: &mut Bus, slot: u8, argument: Option<u8>, resume: u16, origin: u16) {
        let Some(sp) = self.stack_frame_start(CPU_STATE_SIZE) else {
            self.halt_at(origin, PANIC_STACK);
            return;
        };

        let mut ptr = sp;
        bus.write_u16(ptr, resume); ptr += 2;
        
        bus.write_u8(ptr, self.compf as u8); ptr += 1;
        bus.write_u8(ptr, self.interrupt_enabled); ptr += 1;

        for i in 1..8 {
            bus.write_u16(ptr, self.read_reg(i)); ptr += 2;
        }

        self.write_reg(REGISTER_STACK_POINTER, sp);
        self.interrupt_enabled = 0;

        self.in_handler = true;
        if let Some(value) = argument {
            self.write_reg(REGISTER_RETURN_ADDRESS, u16::from(value));
        }
        self.pc = bus.read_u16(IVT_START + 2 * u16::from(slot));
    }

    fn stack_frame_start(&self, size: u16) -> Option<u16> {
        let sp = self.read_reg(REGISTER_STACK_POINTER);
        (STACK_END + size..=STACK_START).contains(&sp).then(|| sp - size)
    }

    fn stack_frame_to_pop(&mut self, bus: &mut Bus, size: u16, pc: u16) -> Option<u16> {
        let sp = self.read_reg(REGISTER_STACK_POINTER);
        if (STACK_END..=STACK_START - size).contains(&sp) {
            return Some(sp);
        }
        self.fault(PANIC_STACK, pc, bus);
        None
    }

    pub fn reset(&mut self) {
        *self = CPU::new();
    }

    fn fault(&mut self, cause: u8, pc: u16, bus: &mut Bus) {
        if self.in_handler {
            self.halt_at(pc, cause);
        } else {
            self.enter_vector(bus, INTVEC_PANIC_IDX, Some(cause), pc, pc);
        }
    }

    fn log_debug_info(&self, opcode: u8, instr: &Instruction, bus: &mut Bus) {
        println!("----------------------------------------");
        println!("Fetched instruction = {} (0x{:02X}) at PC 0x{:04X}", instr.mnemonic, opcode, self.pc);
        println!("Instruction bytes: {:?}", &bus.memdump_raw()[self.pc as usize..self.pc as usize + instr.length as usize]);
        
        let lower = self.pc.saturating_sub(8).max(0x0000);
        let upper = self.pc.saturating_add(8).min(0xFFFF);
        
        let bytes_near_pc: Vec<u8> = (lower..=upper)
        .map(|addr| bus.read_u8(addr))
        .collect();
    
        println!("Bytes around PC (0x{:04X}):", self.pc);
        for (i, chunk) in bytes_near_pc.chunks(8).enumerate() {
            print!("{:04X}: ", lower + (i * 8) as u16);
            for byte in chunk {
                print!("{:02X} ", byte);
            }
            println!();
        } 
    
        println!("Registers: {:?}", self.registers);
        println!("Compf: {}, Interrupt Enabled: {}, Mask: {:02X}", self.compf, self.interrupt_enabled, self.interrupt_mask);
        println!("Stack Pointer: {:04X}", self.read_reg(REGISTER_STACK_POINTER));
        println!("Halted: {}", self.halted);
    }

    pub fn tick(&mut self, bus: &mut Bus) {
        if self.halted {
            return;
        }

        let pc = self.pc;
        let opcode = bus.read_u8(pc);

        let instr = decode_instruction(opcode);

        if instr.is_none() {
            self.fault(PANIC_ILLEGAL, pc, bus);
            return;
        }

        let instr = instr.unwrap();
        // self.log_debug_info(opcode, instr, bus);

        let mut raw: [u8; 3] = [0; 3];
        raw[0] = opcode;
        for i in 1..instr.length {
            raw[i as usize] = bus.read_u8(pc.wrapping_add(i as u16));
        }

        self.pc = self.pc.wrapping_add(instr.length as u16);
        use isa::Format::*;
        let invalid_register = match instr.format {
            RegReg { .. } => raw[1] >= 16 || raw[2] >= 16,
            Reg { .. } | RegImm { .. } | MemRel { .. } => raw[1] >= 16,
            _ => false,
        };
        if invalid_register {
            self.fault(PANIC_ILLEGAL, pc, bus);
            return;
        }
        self.execute(pc, &instr, &raw[..(instr.length as usize)], bus);      
    }

    fn execute(&mut self, pc: u16, instruction: &Instruction, bytes: &[u8], bus: &mut Bus) {
        match instruction.mnemonic {
            "NOP" => {},
            "RET" => {
                let Some(sp) = self.stack_frame_to_pop(bus, 2, pc) else { return };
                let return_addr = bus.read_u16(sp);
                self.pc = return_addr;
                self.write_reg(REGISTER_STACK_POINTER, sp.wrapping_add(2));
            },
            "RTI" => {
                let Some(sp) = self.stack_frame_to_pop(bus, CPU_STATE_SIZE, pc) else { return };
                let return_addr = bus.read_u16(sp);
                self.pc = return_addr;

                let compf = bus.read_u8(sp + 2);
                let intr = bus.read_u8(sp + 3);
                self.compf = compf as i8;
                self.interrupt_enabled = intr;
                self.in_handler = false;

                for i in 1..8 {
                    self.write_reg(i as u8, bus.read_u16(sp + 4 + (i - 1) * 2));
                }
                self.write_reg(REGISTER_STACK_POINTER, sp.wrapping_add(CPU_STATE_SIZE));
            },
            "HALT" => {
                self.halted = true;
                return;
            },

            "NOT" => {
                let dst = bytes[1] as usize;
                self.write_reg(dst as u8, !self.read_reg(dst as u8));
            },
            "NEG" => {
                let dst = bytes[1] as usize;
                let value = self.read_reg(dst as u8);
                self.write_reg(dst as u8, value.wrapping_neg());
            },
            "INC" => {
                let dst = bytes[1] as usize;
                let value = self.read_reg(dst as u8);
                self.write_reg(dst as u8, value.wrapping_add(1));
            },
            "DEC" => {
                let dst = bytes[1] as usize;
                let value = self.read_reg(dst as u8);
                self.write_reg(dst as u8, value.wrapping_sub(1));
            },

            "MOV" => {
                let dst = bytes[1] as usize;
                let src = bytes[2] as usize;
                self.write_reg(dst as u8, self.read_reg(src as u8));
            },
            "CMP" => {
                let src = bytes[1] as usize;
                let dst = bytes[2] as usize;
                let a = self.read_reg(src as u8);
                let b = self.read_reg(dst as u8);
                self.compf = if a < b { -1 } else if a > b { 1 } else { 0 };
            },
            "ADD" => {
                let src1 = bytes[1] as usize;
                let src2 = bytes[2] as usize;
                let a = self.read_reg(src1 as u8);
                let b = self.read_reg(src2 as u8);
                self.write_reg(src1 as u8, a.wrapping_add(b));
            },
            "SUB" => {
                let src1 = bytes[1] as usize;
                let src2 = bytes[2] as usize;
                let a = self.read_reg(src1 as u8);
                let b = self.read_reg(src2 as u8);
                self.write_reg(src1 as u8, a.wrapping_sub(b));
            },
            "OR" => {
                let src1 = bytes[1] as usize;
                let src2 = bytes[2] as usize;
                let a = self.read_reg(src1 as u8);
                let b = self.read_reg(src2 as u8);
                self.write_reg(src1 as u8, a | b);
            },
            "XOR" => {
                let src1 = bytes[1] as usize;
                let src2 = bytes[2] as usize;
                let a = self.read_reg(src1 as u8);
                let b = self.read_reg(src2 as u8);
                self.write_reg(src1 as u8, a ^ b);
            },
            "AND" => {
                let src1 = bytes[1] as usize;
                let src2 = bytes[2] as usize;
                let a = self.read_reg(src1 as u8);
                let b = self.read_reg(src2 as u8);
                self.write_reg(src1 as u8, a & b);
            },
            "SHL" => {
                let src1 = bytes[1] as usize;
                let src2 = bytes[2] as usize;
                let a = self.read_reg(src1 as u8);
                let b = self.read_reg(src2 as u8);
                if b >= 16 {
                    self.fault(PANIC_ILLEGAL, pc, bus);
                    return;
                }
                self.write_reg(src1 as u8, a << b);
            },
            "SHR" => {
                let src1 = bytes[1] as usize;
                let src2 = bytes[2] as usize;
                let a = self.read_reg(src1 as u8);
                let b = self.read_reg(src2 as u8);
                if b >= 16 {
                    self.fault(PANIC_ILLEGAL, pc, bus);
                    return;
                }
                self.write_reg(src1 as u8, a >> b);
            },

            "MOVI" => {
                let dst = bytes[1] as usize;
                let imm = bytes[2] as u16;
                self.write_reg(dst as u8, imm);
            },
            "CMPI" => {
                let dst = bytes[1] as usize;
                let imm = bytes[2] as u16;
                let value = self.read_reg(dst as u8);
                self.compf = if value < imm { -1 } else if value > imm { 1 } else { 0 };
            },
            "ADDI" => {
                let dst = bytes[1] as usize;
                let imm = bytes[2] as u16;
                let value = self.read_reg(dst as u8);
                self.write_reg(dst as u8, value.wrapping_add(imm));
            },
            "SUBI" => {
                let dst = bytes[1] as usize;
                let imm = bytes[2] as u16;
                let value = self.read_reg(dst as u8);
                self.write_reg(dst as u8, value.wrapping_sub(imm));
            },
            "ANDI" => {
                let dst = bytes[1] as usize;
                let imm = bytes[2] as u16;
                let value = self.read_reg(dst as u8);
                self.write_reg(dst as u8, value & imm);
            },
            "ORI" => {
                let dst = bytes[1] as usize;
                let imm = bytes[2] as u16;
                let value = self.read_reg(dst as u8);
                self.write_reg(dst as u8, value | imm);
            },
            "XORI" => {
                let dst = bytes[1] as usize;
                let imm = bytes[2] as u16;
                let value = self.read_reg(dst as u8);
                self.write_reg(dst as u8, value ^ imm);
            },
            "SHLI" => {
                let dst = bytes[1] as usize;
                let count = bytes[2] as u8;
                if count > 15 {
                    self.fault(PANIC_ILLEGAL, pc, bus);
                    return;
                }
                let value = self.read_reg(dst as u8);
                self.write_reg(dst as u8, value << count);
            },
            "SHRI" => {
                let dst = bytes[1] as usize;
                let count = bytes[2] as u8;
                if count > 15 {
                    self.fault(PANIC_ILLEGAL, pc, bus);
                    return;
                }
                let value = self.read_reg(dst as u8);
                self.write_reg(dst as u8, value >> count);
            },
            "LDHI" => {
                let dst = bytes[1] as usize;
                let imm = bytes[2] as u16;
                let old = self.read_reg(dst as u8);
                let new = (imm << 8) | (old & 0x00FF);
                self.write_reg(dst as u8, new);
            },
            "LDLO" => {
                let dst = bytes[1] as usize;
                let imm = bytes[2] as u16;
                let old = self.read_reg(dst as u8);
                let new = (old & 0xFF00) | (imm & 0x00FF);
                self.write_reg(dst as u8, new);
            },

            "LD" => {
                let rs = bytes[1];
                let addr = self.read_reg(rs);
                let value = bus.read_u16(addr);
                self.write_reg(REGISTER_MEMORY_OPERAND, value);
            },
            "ST" => {
                let rd = bytes[1];
                let addr = self.read_reg(rd);
                let value = self.read_reg(REGISTER_MEMORY_OPERAND);
                bus.write_u16(addr, value);
            },
            "LDB" => {
                let rs = bytes[1];
                let addr = self.read_reg(rs);
                let value = bus.read_u8(addr);
                self.write_reg(REGISTER_MEMORY_OPERAND, value as u16);
            },
            "STB" => {
                let rd = bytes[1];
                let addr = self.read_reg(rd);
                let value = self.read_reg(REGISTER_MEMORY_OPERAND) as u8;
                bus.write_u8(addr, value);
            },
            "LDBR" => {
                let rs = bytes[1];
                let rel = bytes[2] as i8 as i16;
                let base = self.read_reg(rs) as i16;
                let addr = base.wrapping_add(rel) as u16;
                let value = bus.read_u8(addr);
                self.write_reg(REGISTER_MEMORY_OPERAND, value as u16);
            },
            "STBR" => {
                let rd = bytes[1];
                let rel = bytes[2] as i8 as i16;
                let base = self.read_reg(rd) as i16;
                let addr = base.wrapping_add(rel) as u16;
                let value = self.read_reg(REGISTER_MEMORY_OPERAND) as u8;
                bus.write_u8(addr, value);
            },
            "LDR" => {
                let rd = bytes[1];
                let imm = bytes[2] as i8 as i16;
                let base = self.read_reg(rd);
                let addr = base.wrapping_add(imm as u16);
                let value = bus.read_u16(addr);
                self.write_reg(REGISTER_MEMORY_OPERAND, value); 
            },
            "STR" => {
                let rd = bytes[1];
                let imm = bytes[2] as i8 as i16;
                let base = self.read_reg(rd) as i16;
                let addr = base.wrapping_add(imm) as u16;
                let value = self.read_reg(REGISTER_MEMORY_OPERAND);
                bus.write_u16(addr, value);
            },

            "PUSH" => {
                let src = bytes[1] as usize;
                let value = self.read_reg(src as u8);
                
                let Some(sp) = self.stack_frame_start(2) else {
                    self.fault(PANIC_STACK, pc, bus);
                    return;
                };
                self.write_reg(REGISTER_STACK_POINTER, sp);
                bus.write_u16(sp, value);
            },
            "POP" => {
                let dst = bytes[1] as usize;
                let Some(sp) = self.stack_frame_to_pop(bus, 2, pc) else { return };
                let value = bus.read_u16(sp);

                self.write_reg(dst as u8, value);
                self.write_reg(REGISTER_STACK_POINTER, sp.wrapping_add(2));
            },
            "JMP" => {
                let addr = u16::from_be_bytes([bytes[1], bytes[2]]);
                self.pc = addr;
            },
            "CALL" | "JAL" => {
                let ret_addr = self.pc;
                let addr = u16::from_be_bytes([bytes[1], bytes[2]]);
                let Some(sp) = self.stack_frame_start(2) else {
                    self.fault(PANIC_STACK, pc, bus);
                    return;
                };
                self.write_reg(REGISTER_STACK_POINTER, sp);

                bus.write_u16(sp, ret_addr);
                self.pc = addr;
            },

            "BEQ" => {
                let addr = bytes[1] as i8;
                if self.compf == 0 {
                    self.pc = self.pc.wrapping_add(addr as i16 as u16);
                }
            },
            "BNE" => {
                let addr = bytes[1] as i8;
                if self.compf != 0 {
                    self.pc = self.pc.wrapping_add(addr as i16 as u16);
                }
            },
            "BLT" => {
                let addr = bytes[1] as i8;
                if self.compf < 0 {
                    self.pc = self.pc.wrapping_add(addr as i16 as u16);
                }
            },
            "BLE" => {
                let addr = bytes[1] as i8;
                if self.compf <= 0 {
                    self.pc = self.pc.wrapping_add(addr as i16 as u16);
                }
            },
            "BGT" => {
                let addr = bytes[1] as i8;
                if self.compf > 0 {
                    self.pc = self.pc.wrapping_add(addr as i16 as u16);
                }
            },
            "BGE" => {
                let addr = bytes[1] as i8;
                if self.compf >= 0 {
                    self.pc = self.pc.wrapping_add(addr as i16 as u16);
                }
            },
            "JREL" => {
                let offset = bytes[1] as i8 as i16;
                self.pc = self.pc.wrapping_add_signed(offset);
            },

            "SYS" | "INT" | "TRAP" => {
                let argument = bytes[1];
                let slot = match instruction.mnemonic {
                    "SYS" => INTVEC_SYS_IDX,
                    "TRAP" => INTVEC_TRAP_IDX,
                    _ if argument < 8 => argument,
                    _ => {
                        self.fault(PANIC_ILLEGAL, pc, bus);
                        return;
                    }
                };
                if self.in_handler {
                    self.halt_at(pc, PANIC_INTR);
                } else {
                    self.enter_vector(bus, slot, Some(argument), self.pc, pc);
                }
            },

            _ => {
                self.fault(PANIC_ILLEGAL, pc, bus);
            }
        }
    } 
}