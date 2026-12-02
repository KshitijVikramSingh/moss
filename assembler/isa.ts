type Instruction = {
	operands: string[];
	opcode: number;
	description: string;
};

export enum AssemblerMnemonics {
	NOP = 'NOP',
	HALT = 'HALT',
	RET = 'RET',
	RTI = 'RTI',

	NOT = 'NOT',
	NEG = 'NEG',
	INC = 'INC',
	DEC = 'DEC',

	MOV = 'MOV',
	CMP = 'CMP',
	ADD = 'ADD',
	SUB = 'SUB',
	AND = 'AND',
	OR = 'OR',
	XOR = 'XOR',
	SHL = 'SHL',
	SHR = 'SHR',

	MOVI = 'MOVI',
	CMPI = 'CMPI',
	ADDI = 'ADDI',
	SUBI = 'SUBI',
	ANDI = 'ANDI',
	ORI = 'ORI',
	XORI = 'XORI',
	SHLI = 'SHLI',
	SHRI = 'SHRI',
	LDHI = 'LDHI',
	LDLO = 'LDLO',

	LD = 'LD',
	ST = 'ST',
	LDB = 'LDB',
	STB = 'STB',
	LDBR = 'LDBR',
	STBR = 'STBR',
	LDR = 'LDR',
	STR = 'STR',

	PUSH = 'PUSH',
	POP = 'POP',
	CALL = 'CALL',
	JMP = 'JMP',
	JAL = 'JAL',

	BEQ = 'BEQ',
	BNE = 'BNE',
	BLT = 'BLT',
	BLE = 'BLE',
	BGT = 'BGT',
	BGE = 'BGE',
	JREL = 'JREL',

	SYS = 'SYS',
	INT = 'INT',
	TRAP = 'TRAP',
}

export const InstructionSet: Record<AssemblerMnemonics, Instruction> = {
	NOP: { operands: [], opcode: 0x00, description: 'No operation' },
	HALT: { operands: [], opcode: 0x01, description: 'Halt execution' },
	RET: { operands: [], opcode: 0x02, description: 'Return from subroutine' },
	RTI: { operands: [], opcode: 0x03, description: 'Return from interrupt' },

	NOT: { operands: ['R'], opcode: 0x10, description: 'Bitwise NOT, stores result in R' },
	NEG: { operands: ['R'], opcode: 0x11, description: 'Negates value, stores result in R' },
	INC: { operands: ['R'], opcode: 0x12, description: 'Increment value, stores result in R' },
	DEC: { operands: ['R'], opcode: 0x13, description: 'Decrement value, stores result in R' },

	MOV: { operands: ['R1', 'R2'], opcode: 0x20, description: 'Copy value from R2 to R1' },
	CMP: {
		operands: ['R1', 'R2'],
		opcode: 0x21,
		description: 'Compare R1 and R2, set CMP Flag to -1 if R1 < R2, 0 if R1 == R2, 1 if R1 > R2',
	},
	ADD: {
		operands: ['R1', 'R2'],
		opcode: 0x22,
		description: 'Add R2 to R1, stores result in R1',
	},
	SUB: {
		operands: ['R1', 'R2'],
		opcode: 0x23,
		description: 'Subtract R2 from R1, stores result in R1',
	},
	AND: {
		operands: ['R1', 'R2'],
		opcode: 0x24,
		description: 'Bitwise AND R1 and R2, stores result in R1',
	},
	OR: {
		operands: ['R1', 'R2'],
		opcode: 0x25,
		description: 'Bitwise OR R1 and R2, stores result in R1',
	},
	XOR: {
		operands: ['R1', 'R2'],
		opcode: 0x26,
		description: 'Bitwise XOR R1 and R2, stores result in R1',
	},
	SHL: {
		operands: ['R1', 'R2'],
		opcode: 0x27,
		description: 'Shift R1 left R2 times, stores result in R1',
	},
	SHR: {
		operands: ['R1', 'R2'],
		opcode: 0x28,
		description: 'Shift R1 right R2 times, stores result in R1',
	},

	MOVI: { operands: ['R', 'value'], opcode: 0x30, description: 'Move immediate value to R' },
	CMPI: {
		operands: ['R', 'value'],
		opcode: 0x31,
		description: 'Compare R with immediate value, set CMP Flag accordingly',
	},
	ADDI: { operands: ['R', 'value'], opcode: 0x32, description: 'Add immediate value to R' },
	SUBI: {
		operands: ['R', 'value'],
		opcode: 0x33,
		description: 'Subtract immediate value from R',
	},
	ANDI: {
		operands: ['R', 'value'],
		opcode: 0x34,
		description: 'Bitwise AND R with immediate value',
	},
	ORI: {
		operands: ['R', 'value'],
		opcode: 0x35,
		description: 'Bitwise OR R with immediate value',
	},
	XORI: {
		operands: ['R', 'value'],
		opcode: 0x36,
		description: 'Bitwise XOR R with immediate value',
	},
	SHLI: {
		operands: ['R', 'value'],
		opcode: 0x37,
		description: 'Shift R left by immediate value',
	},
	SHRI: {
		operands: ['R', 'value'],
		opcode: 0x38,
		description: 'Shift R right by immediate value',
	},
	LDHI: {
		operands: ['R', 'value'],
		opcode: 0x39,
		description: 'Load high immediate value into R',
	},
	LDLO: {
		operands: ['R', 'value'],
		opcode: 0x3a,
		description: 'Load low immediate value into R',
	},

	LD: {
		operands: ['R'],
		opcode: 0x40,
		description: 'Load value from memory address in R into R14 (fixed destination)',
	},
	ST: {
		operands: ['R'],
		opcode: 0x41,
		description: 'Store value from R14 (fixed source) into memory address in R',
	},
	LDB: {
		operands: ['R'],
		opcode: 0x42,
		description: 'Load byte from memory address in R into R14 (zero-extended)',
	},
	STB: {
		operands: ['R'],
		opcode: 0x43,
		description: 'Store low byte of R14 into memory address in R',
	},
	LDBR: {
		operands: ['R', 'value'],
		opcode: 0x44,
		description: 'Load byte from memory address [R + offset] into R14 (zero-extended)',
	},
	STBR: {
		operands: ['R', 'value'],
		opcode: 0x45,
		description: 'Store low byte of R14 into memory address [R + offset]',
	},
	LDR: {
		operands: ['R', 'value'],
		opcode: 0x46,
		description: 'Load value from memory address [R + offset] into R14',
	},
	STR: {
		operands: ['R', 'value'],
		opcode: 0x47,
		description: 'Store value from R14 into memory address [R + offset] by value',
	},

	PUSH: { operands: ['R'], opcode: 0x50, description: 'Push value from R onto stack' },
	POP: { operands: ['R'], opcode: 0x51, description: 'Pop value from stack into R' },
	CALL: {
		operands: ['addrHi', 'addrLo'],
		opcode: 0x52,
		description: 'Call subroutine at address (16bit), saving return address onto stack',
	},
	JMP: {
		operands: ['addrHi', 'addrLo'],
		opcode: 0x53,
		description: 'Jump to address (16bit) unconditionally',
	},
	JAL: {
		operands: ['addrHi', 'addrLo'],
		opcode: 0x54,
		description: 'Jump and link to address (16bit), saving return address onto stack',
	},

	BEQ: {
		operands: ['addrRel'],
		opcode: 0x60,
		description: 'If CMP flag = 0, branch to relative address (8bit)',
	},
	BNE: {
		operands: ['addrRel'],
		opcode: 0x61,
		description: 'If CMP flag != 0, branch to relative address (8bit)',
	},
	BLT: {
		operands: ['addrRel'],
		opcode: 0x62,
		description: 'If CMP flag < 0, branch to relative address (8bit)',
	},
	BLE: {
		operands: ['addrRel'],
		opcode: 0x63,
		description: 'If CMP flag <= 0, branch to relative address (8bit)',
	},
	BGT: {
		operands: ['addrRel'],
		opcode: 0x64,
		description: 'If CMP flag > 0, branch to relative address (8bit)',
	},
	BGE: {
		operands: ['addrRel'],
		opcode: 0x65,
		description: 'If CMP flag >= 0, branch to relative address (8bit)',
	},
	JREL: {
		operands: ['addrRel'],
		opcode: 0x66,
		description: 'Jump to relative address (PC + signed 8-bit offset) unconditionally',
	},

	SYS: {
		operands: ['syscallId'],
		opcode: 0x70,
		description: 'System call with ID, performs OS-level operations like I/O',
	},
	INT: {
		operands: ['interruptId'],
		opcode: 0x71,
		description: 'Trigger software interrupt with ID, used for OS services',
	},
	TRAP: {
		operands: ['trapId'],
		opcode: 0x72,
		description: 'Trigger hardware trap with ID, used for low-level hardware interaction',
	},
};

export const MNEMONICS = Object.values(AssemblerMnemonics) as readonly AssemblerMnemonics[];

export function isMnemonic(value: string): value is AssemblerMnemonics {
	return MNEMONICS.includes(value as AssemblerMnemonics);
}
