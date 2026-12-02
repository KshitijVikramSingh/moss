import { atSource } from './source-location';
import { evaluateExpression } from './evaluator';
import { AssemblerMnemonics, InstructionSet } from './isa';
import { AssemblerLine, DirectiveNode, Operand, SymbolTable } from './parser';
import { DirectiveType } from './tokenizer';

export const DataEmittingDirectives: Set<DirectiveType> = new Set([
	DirectiveType.Word,
	DirectiveType.Byte,
	DirectiveType.String,
	DirectiveType.Ascii,
	DirectiveType.Align,
	DirectiveType.Fill,
]);

export function extractIdentifier(arg: Operand, symbolTable: SymbolTable): number {
	if (arg.type !== 'identifier') {
		throw new Error(`Expected identifier, got ${arg.type}`);
	}

	const symbol = symbolTable[arg.name];
	if (!symbol || symbol.type !== 'constant') {
		throw new Error(`Unknown or invalid constant: ${arg.name}`);
	}

	return symbol.value;
}

export function extractLiteral(arg: Operand, symbolTable: SymbolTable): number {
	if (arg.type === 'numeric_literal') return arg.value;
	if (arg.type === 'identifier') return extractIdentifier(arg, symbolTable);
	if (arg.type === 'expression') return evaluateExpression(arg.tokens, symbolTable);
	throw new Error(`Expected literal or expression, got ${arg.type}`);
}

function getInstructionSize(instruction: AssemblerMnemonics): number {
	if (InstructionSet[instruction]) return InstructionSet[instruction].operands.length + 1;
	throw new Error(`Unknown instruction mnemonic: ${instruction}`);
}

function getStringLength(arg: Operand): number {
	if (arg.type === 'string_literal') return arg.value.length;
	throw new Error(`Expected string literal, got ${arg.type}`);
}

function getDirectiveSize(line: DirectiveNode, currentAddress: number, symbolTable: SymbolTable): number {
	switch (line.name) {
		case DirectiveType.Word:
			return 2 * line.args.length;
		case DirectiveType.Byte:
			return line.args.length;
		case DirectiveType.String:
			return getStringLength(line.args[0]) + 1;
		case DirectiveType.Ascii:
			return getStringLength(line.args[0]);
		case DirectiveType.Fill:
			return extractLiteral(line.args[0], symbolTable);
		case DirectiveType.Align: {
			const alignment = extractLiteral(line.args[0], symbolTable);
			const padding = alignment - (currentAddress % alignment);
			return padding === alignment ? 0 : padding;
		}
		default:
			return 0;
	}
}

export type MemoryResolvedLine = AssemblerLine & { address?: number };

export function resolveMemoryLayout(lines: AssemblerLine[], symbolTable: SymbolTable): MemoryResolvedLine[] {
	const addressedLines: MemoryResolvedLine[] = lines.map((line) => ({ ...line, address: undefined }));
	let currentAddress = 0x0000;

	for (const line of addressedLines) {
		if (line.kind === 'directive' && line.name === DirectiveType.Org) {
			const addr = atSource(line, () => extractLiteral(line.args[0], symbolTable));
			currentAddress = addr;
			continue;
		}

		if (line.kind === 'label') {
			const symbol = symbolTable[line.name];
			if (!symbol || symbol.type !== 'label') {
				throw new Error(`Unknown or invalid label: ${line.name}`);
			}
			if (symbol.address !== null) {
				console.warn(`Label ${line.name} already has an address assigned: ${symbol.address.toString(16)}`);
			}
			symbol.address = line.address || currentAddress;
			continue;
		}

		if (line.kind === 'instruction') {
			line.address = currentAddress;
			currentAddress += getInstructionSize(line.mnemonic);
			continue;
		}

		if (line.kind === 'directive' && DataEmittingDirectives.has(line.name)) {
			line.address = currentAddress;
			currentAddress += atSource(line, () => getDirectiveSize(line, currentAddress, symbolTable));
			continue;
		}
	}

	return addressedLines;
}

export function resolveExpressions(lines: MemoryResolvedLine[], symbolTable: SymbolTable): MemoryResolvedLine[] {
	const resolvedLines: MemoryResolvedLine[] = [];

	for (const line of lines) {
		if (line.kind === 'instruction') {
			const resolvedOperands = line.operands.map((operand) => {
				if (operand.type === 'expression') {
					const value = atSource(line, () => evaluateExpression(operand.tokens, symbolTable));
					return { type: 'numeric_literal', value } as Operand;
				}
				return operand;
			});

			resolvedLines.push({ ...line, operands: resolvedOperands });
		} else {
			resolvedLines.push(line);
		}
	}

	return resolvedLines;
}
