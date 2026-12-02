import { atSource, sourceError } from './source-location';
import { InstructionSet } from './isa';
import { InstructionNode, SymbolTable } from './parser';
import { extractLiteral, MemoryResolvedLine } from './resolver';

type BinaryFragment = { address: number; bytes: number[] };

function encodeInstruction(line: MemoryResolvedLine, symbolTable: SymbolTable): BinaryFragment {
	const instruction = InstructionSet[(line as InstructionNode).mnemonic];
	if (!instruction) {
		throw new Error(`Unknown instruction mnemonic: ${(line as InstructionNode).mnemonic}`);
	}

	const bytes: number[] = [instruction.opcode];
	const { mnemonic, operands } = line as InstructionNode;
	const target = operands[0];
	const constant = target?.type === 'identifier' && symbolTable[target.name]?.type === 'constant';
	if (['CALL', 'JMP', 'JAL'].includes(mnemonic) && operands.length === 1 &&
		(target.type === 'numeric_literal' || constant)) {
		const address = extractLiteral(target, symbolTable);
		if (address == null || !Number.isInteger(address) || address < 0 || address > 0xffff) {
			throw new Error(`Invalid absolute address for ${mnemonic}: ${address}`);
		}
		return { address: line.address!, bytes: [instruction.opcode, address >> 8, address & 0xff] };
	}

	const absolute = ['CALL', 'JMP', 'JAL'].includes(mnemonic);
	const labelTarget = absolute && operands.length === 1 && target.type === 'identifier';
	if (!labelTarget && operands.length !== instruction.operands.length) {
		throw new Error(`Wrong operand count for ${mnemonic}`);
	}
	operands.forEach((operand, index) => {
		const register = instruction.operands[index].startsWith('R');
		if (register !== (operand.type === 'register')) throw new Error(`Expected ${register ? 'register' : 'value'} for ${mnemonic} operand ${index + 1}`);
		if (operand.type === 'register') {
			const regIndex = parseInt(operand.value.slice(1), 10);
			if (regIndex < 0 || regIndex > 15) throw new Error(`Invalid register: ${operand.value}`);
			bytes.push(regIndex);
		} else if (operand.type === 'numeric_literal') {
			bytes.push(operand.value & 0xff);
		} else if (operand.type === 'identifier') {
			const symbol = symbolTable[operand.name];
			if (!symbol || symbol.type !== 'label') {
				throw new Error(`Unknown label: ${operand.name}`);
			}
			if (symbol.address === null) {
				throw new Error(`Label '${operand.name}' has no address assigned`);
			}

			const isRelative = (line as InstructionNode).metadata?.relative_operand_indices?.includes(index);

			if (isRelative) {
				const instrLength = InstructionSet[(line as InstructionNode).mnemonic].operands.length + 1;
				const relativeAddress = symbol.address - (line.address! + instrLength);
				if (relativeAddress < -128 || relativeAddress > 127) {
					throw new Error(`Relative address out of range: ${relativeAddress}`);
				}
				bytes.push(relativeAddress & 0xff);
			} else {
				if (!labelTarget) throw new Error(`Expected a byte for ${mnemonic} operand ${index + 1}`);
				bytes.push((symbol.address >> 8) & 0xff);
				bytes.push(symbol.address & 0xff);
			}
		} else {
			throw new Error(`Unsupported operand type: ${operand.type}`);
		}
	});

	return { address: line.address!, bytes };
}

function encodeDirective(line: MemoryResolvedLine, symbolTable: SymbolTable): BinaryFragment {
	if (line.kind !== 'directive' || line.address == null) {
		throw new Error('Invalid directive line or missing address.');
	}

	const bytes: number[] = [];

	switch (line.name) {
		case '.byte':
		case '.word': {
			if (!line.args.length) throw new Error(`${line.name} expects at least one numeric literal`);
			for (const arg of line.args) {
				if (arg.type !== 'numeric_literal') throw new Error(`${line.name} expects numeric literals`);
				if (line.name === '.word') bytes.push((arg.value >> 8) & 0xff);
				bytes.push(arg.value & 0xff);
			}
			break;
		}

		case '.string': {
			const arg = line.args[0];
			if (arg.type !== 'string_literal' || typeof arg.value !== 'string') throw new Error('.string expects string literal');
			for (const char of arg.value) bytes.push(char.charCodeAt(0));
			bytes.push(0); // null-terminated
			break;
		}

		case '.ascii': {
			const arg = line.args[0];
			if (arg.type !== 'string_literal' || typeof arg.value !== 'string') throw new Error('.ascii expects string literal');
			for (const char of arg.value) bytes.push(char.charCodeAt(0));
			break;
		}

		case '.fill': {
			const [count, value] = line.args;
			if (count?.type !== 'numeric_literal' || value?.type !== 'numeric_literal') throw new Error('.fill expects two numeric literals');
			for (let i = 0; i < count.value; i++) bytes.push(value.value & 0xff);
			break;
		}

		case '.align': {
			const arg = line.args[0];
			const alignment = extractLiteral(arg, symbolTable);
			const nextAligned = Math.ceil(line.address! / alignment) * alignment;
			const padding = nextAligned - line.address!;
			for (let i = 0; i < padding; i++) bytes.push(0x00);
			break;
		}

		default:
			break;
	}

	return { address: line.address, bytes };
}

function generateEncoding(lines: MemoryResolvedLine[], symbolTable: SymbolTable): BinaryFragment[] {
	const fragments: BinaryFragment[] = [];

	for (const line of lines) {
		if (line.kind === 'instruction') {
			fragments.push(atSource(line, () => encodeInstruction(line, symbolTable)));
		} else if (line.kind === 'directive' && line.address !== undefined) {
			fragments.push(atSource(line, () => encodeDirective(line, symbolTable)));
		}
	}

	return fragments;
}

export function generateBinary(lines: MemoryResolvedLine[], symbols: SymbolTable): Uint8Array {
	const fragments = generateEncoding(lines, symbols);
	let kind = 0;
	let entry = 0;
	for (const line of lines) {
		if (line.kind !== 'directive' || (line.name !== '.entry' && line.name !== '.boot')) continue;
		const label = line.args[0];
		if (kind || line.args.length !== 1 || label?.type !== 'identifier') {
			throw sourceError(line, 'Expected a single .entry or .boot declaration with one label');
		}
		const symbol = symbols[label.name];
		if (symbol?.type !== 'label' || symbol.address == null) throw sourceError(line, 'Unknown entry label: ' + label.name);
		entry = symbol.address;
		kind = line.name === '.boot' ? 2 : 1;
		if (!fragments.some(f => entry >= f.address && entry < f.address + f.bytes.length)) {
			throw sourceError(line, 'Entry must point into emitted bytes');
		}
	}
	const body: number[] = [];
	for (const { address, bytes } of fragments) {
		if (address < 0 || address > 0xffff || address + bytes.length > 0x10000) throw new Error('Record outside address space');
		body.push(address >> 8, address & 255, bytes.length >> 8, bytes.length & 255);
		for (const byte of bytes) body.push(byte);
	}
	if (body.length > 0xffff) throw new Error('Record stream exceeds 65535 bytes');
	return Uint8Array.from([...new TextEncoder().encode('MOSSBF'), 1, kind, entry >> 8, entry & 255,
		body.length >> 8, body.length & 255, ...body]);
}
