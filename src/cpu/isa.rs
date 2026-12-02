#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Format {
    Null,
    Reg { reg: u8 },
    RegReg { dst: u8, src: u8 },
    RegImm { dst: u8, imm: u8 },
    AbsAddr { addr: u16 },
    Rel { rel: i8 },
    Sys { sys: u8 },
    MemRel { reg: u8, rel: u8 },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Instruction {
    pub mnemonic: &'static str,
    pub opcode: u8,
    pub format: Format,
    pub length: u8,
    pub cycle_count: u8,
}

macro_rules! def_instruction {
    ($mnemonic:expr, $opcode:expr, $format:expr, $length:expr, $cycle_count:expr) => {
        Instruction { mnemonic: $mnemonic, format: $format, length: $length, opcode: $opcode , cycle_count: $cycle_count }
    };
}

pub const INSTRUCTION_SET: &[Instruction] = &[
    def_instruction!("NOP", 0x00, Format::Null, 1, 1),
    def_instruction!("HALT", 0x01, Format::Null, 1, 1),
    def_instruction!("RET", 0x02, Format::Null, 1, 1),
    def_instruction!("RTI", 0x03, Format::Null, 1, 1),

    def_instruction!("NOT", 0x10, Format::Reg { reg: 0 }, 2, 1),
    def_instruction!("NEG", 0x11, Format::Reg { reg: 0 }, 2, 1),
    def_instruction!("INC", 0x12, Format::Reg { reg: 0 }, 2, 1),
    def_instruction!("DEC", 0x13, Format::Reg { reg: 0 }, 2, 1),

    def_instruction!("MOV", 0x20, Format::RegReg { dst: 0, src: 0 }, 3, 1),
    def_instruction!("CMP", 0x21, Format::RegReg { dst: 0, src: 0 }, 3, 1),
    def_instruction!("ADD", 0x22, Format::RegReg { dst: 0, src: 0 }, 3, 1),
    def_instruction!("SUB", 0x23, Format::RegReg { dst: 0, src: 0 }, 3, 1),
    def_instruction!("AND", 0x24, Format::RegReg { dst: 0, src: 0 }, 3, 1),
    def_instruction!("OR", 0x25, Format::RegReg { dst: 0, src: 0 }, 3, 1),
    def_instruction!("XOR", 0x26, Format::RegReg { dst: 0, src: 0 }, 3, 1),
    def_instruction!("SHL", 0x27, Format::RegReg { dst: 0, src: 0 }, 3, 1),
    def_instruction!("SHR", 0x28, Format::RegReg { dst: 0, src: 0 }, 3, 1),

    def_instruction!("MOVI", 0x30, Format::RegImm { dst: 0, imm: 0 }, 3, 1),
    def_instruction!("CMPI", 0x31, Format::RegImm { dst: 0, imm: 0 }, 3, 1),
    def_instruction!("ADDI", 0x32, Format::RegImm { dst: 0, imm: 0 }, 3, 1),
    def_instruction!("SUBI", 0x33, Format::RegImm { dst: 0, imm: 0 }, 3, 1),
    def_instruction!("ANDI", 0x34, Format::RegImm { dst: 0, imm: 0 }, 3, 1),
    def_instruction!("ORI", 0x35, Format::RegImm { dst: 0, imm: 0 }, 3, 1),
    def_instruction!("XORI", 0x36, Format::RegImm { dst: 0, imm: 0 }, 3, 1),
    def_instruction!("SHLI", 0x37, Format::RegImm { dst: 0, imm: 0 }, 3, 1),
    def_instruction!("SHRI", 0x38, Format::RegImm { dst: 0, imm: 0 }, 3, 1),
    def_instruction!("LDHI", 0x39, Format::RegImm { dst: 0, imm: 0 }, 3, 1),
    def_instruction!("LDLO", 0x3A, Format::RegImm { dst: 0, imm: 0 }, 3, 1),

    def_instruction!("LD",  0x40, Format::Reg { reg: 0 }, 2, 2),
    def_instruction!("ST",  0x41, Format::Reg { reg: 0 }, 2, 2),
    def_instruction!("LDB", 0x42, Format::Reg { reg: 0 }, 2, 2),
    def_instruction!("STB", 0x43, Format::Reg { reg: 0 }, 2, 2),
    def_instruction!("LDBR", 0x44, Format::MemRel { reg: 0, rel: 0 }, 3, 2),
    def_instruction!("STBR", 0x45, Format::MemRel { reg: 0, rel: 0 }, 3, 2),
    def_instruction!("LDR", 0x46, Format::MemRel { reg: 0, rel: 0 }, 3, 2),
    def_instruction!("STR", 0x47, Format::MemRel { reg: 0, rel: 0 }, 3, 2),

    def_instruction!("PUSH", 0x50, Format::Reg { reg: 0 }, 2, 2),
    def_instruction!("POP", 0x51, Format::Reg { reg: 0 }, 2, 2),
    def_instruction!("CALL", 0x52, Format::AbsAddr { addr: 0 }, 3, 2),
    def_instruction!("JMP", 0x53, Format::AbsAddr { addr: 0 }, 3, 2),
    def_instruction!("JAL", 0x54, Format::AbsAddr { addr: 0 }, 3, 2),

    def_instruction!("BEQ", 0x60, Format::Rel { rel: 0 }, 2, 2),
    def_instruction!("BNE", 0x61, Format::Rel { rel: 0 }, 2, 2),
    def_instruction!("BLT", 0x62, Format::Rel { rel: 0 }, 2, 2),
    def_instruction!("BLE", 0x63, Format::Rel { rel: 0 }, 2, 2),
    def_instruction!("BGT", 0x64, Format::Rel { rel: 0 }, 2, 2),
    def_instruction!("BGE", 0x65, Format::Rel { rel: 0 }, 2, 2),
    def_instruction!("JREL", 0x66, Format::Rel { rel: 0 }, 2, 2),

    def_instruction!("SYS", 0x70, Format::Sys { sys: 0 }, 2, 1),
    def_instruction!("INT", 0x71, Format::Sys { sys: 0 }, 2, 3),
    def_instruction!("TRAP", 0x72, Format::Sys { sys: 0 }, 2, 3),
];
