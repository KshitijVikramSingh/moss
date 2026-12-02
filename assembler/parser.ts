import { atSource, sourceError, type SourceLocation } from './source-location';
import { AssemblerMnemonics, InstructionSet } from './isa';
import { AssemblerToken, AssemblerTokenType, DelimiterType, DirectiveType } from './tokenizer';

export type AssemblerLine = InstructionNode | LabelNode | DirectiveNode | MacroCallNode;

export type EncoderMetadata = {
	relative_operand_indices: number[];
};

export type InstructionNode = SourceLocation & {
	kind: 'instruction';
	mnemonic: AssemblerMnemonics;
	operands: Operand[];
	metadata: EncoderMetadata;
};

export type LabelNode = SourceLocation & {
	kind: 'label';
	name: string;
};

export type DirectiveNode = SourceLocation & {
	kind: 'directive';
	name: DirectiveType;
	args: Operand[];
};

export type MacroCallNode = SourceLocation & {
	kind: 'macroCall';
	macro: string;
	operands: Operand[];
};

export type Operand =
	| { type: 'register'; value: string }
	| { type: 'numeric_literal'; value: number }
	| { type: 'string_literal'; value: string }
	| { type: 'identifier'; name: string }
	| { type: 'expression'; tokens: AssemblerToken[] };

export function parseByteString(input: string): string {
	let result = '';
	let i = 0;

	while (i < input.length) {
		let ch = input[i];

		if (ch === '\\') {
			const next = input[i + 1];
			switch (next) {
				case 'n':
					result += '\n';
					i += 2;
					break;
				case 'r':
					result += '\r';
					i += 2;
					break;
				case 't':
					result += '\t';
					i += 2;
					break;
				case '0':
					result += '\x00';
					i += 2;
					break;
				case '\\':
					result += '\\';
					i += 2;
					break;
				case '"':
					result += '"';
					i += 2;
					break;
				case 'x': {
					const hex = input.slice(i + 2, i + 4);

					if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
						throw new Error(`Invalid \\x escape: \\x${hex}`);
					}

					const byte = parseInt(hex, 16);
					result += String.fromCharCode(byte);
					i += 4;
					break;
				}
				default:
					throw new Error(`Unknown escape sequence: \\${next}`);
			}
		} else {
			result += ch;
			i += 1;
		}
	}

	return result;
}

function parseLiteral(token: AssemblerToken): Operand {
	if (token.type === AssemblerTokenType.HexLiteral) {
		return { type: 'numeric_literal', value: parseInt(token.value, 16) };
	} else if (token.type === AssemblerTokenType.DecimalLiteral) {
		return { type: 'numeric_literal', value: parseInt(token.value) };
	} else if (token.type === AssemblerTokenType.StringLiteral) {
		return { type: 'string_literal', value: parseByteString(token.value) };
	}
	throw new Error(`Invalid literal token: ${token.value}`);
}

function parseRegister(token: AssemblerToken): Operand {
	if (token.type === AssemblerTokenType.Register) {
		return { type: 'register', value: token.value };
	}
	throw new Error(`Invalid register token: ${token.value}`);
}

function parseIdentifier(token: AssemblerToken): Operand {
	if (token.type === AssemblerTokenType.Identifier) {
		return { type: 'identifier', name: token.value };
	}
	throw new Error(`Invalid identifier token: ${token.value}`);
}

function parseExpression(tokens: AssemblerToken[]): Operand {
	return { type: 'expression', tokens };
}

function parseOperands(tokens: AssemblerToken[]): Operand[] {
	const operands: Operand[] = [];

	let tokenIndex = 1; // Start after the first token (mnemonic or directive)

	for (tokenIndex; tokenIndex < tokens.length; tokenIndex++) {
		const token = tokens[tokenIndex];

		if (token.type === AssemblerTokenType.Delimiter && token.subtype === DelimiterType.OpenParen) {
			const expressionTokens: AssemblerToken[] = [];
			tokenIndex++; // Move past the open parenthesis

			while (tokenIndex < tokens.length && tokens[tokenIndex].type !== AssemblerTokenType.Delimiter) {
				expressionTokens.push(tokens[tokenIndex]);
				tokenIndex++;
			}

			if (
				tokenIndex >= tokens.length ||
				tokens[tokenIndex].type !== AssemblerTokenType.Delimiter ||
				tokens[tokenIndex].subtype !== DelimiterType.CloseParen
			) {
				throw new Error(`Unmatched open parenthesis at line ${token.line}`);
			}

			operands.push(parseExpression(expressionTokens));
			tokenIndex++; // Move past the close parenthesis

			continue;
		}

		switch (token.type) {
			case AssemblerTokenType.HexLiteral:
			case AssemblerTokenType.DecimalLiteral:
			case AssemblerTokenType.StringLiteral:
				operands.push(parseLiteral(token));
				break;
			case AssemblerTokenType.Register:
				operands.push(parseRegister(token));
				break;
			case AssemblerTokenType.Identifier:
				operands.push(parseIdentifier(token));
				break;
			default:
				throw new Error(`Unexpected token type: ${token.type} at line ${token.line}`);
		}
	}

	return operands;
}

function parseInstruction(tokens: AssemblerToken[]): InstructionNode {
	const mnemonic = tokens[0].subtype as AssemblerMnemonics;
	const operands = parseOperands(tokens);

	const relative = InstructionSet[mnemonic].operands.map((op, i) => (op === 'addrRel' ? i : -1)).filter((i) => i !== -1);

	return {
		kind: 'instruction',
		mnemonic,
		operands,
		line: tokens[0].line,
		metadata: {
			relative_operand_indices: relative,
		},
	};
}

function parseLabel(tokens: AssemblerToken[]): LabelNode {
	const labelToken = tokens[0];

	return {
		kind: 'label',
		name: labelToken.value,
		line: labelToken.line,
	};
}

function parseDirective(tokens: AssemblerToken[]): DirectiveNode {
	const directiveToken = tokens[0];
	const args = parseOperands(tokens);

	return {
		kind: 'directive',
		name: directiveToken.subtype as DirectiveType,
		args,
		line: directiveToken.line,
	};
}

function parseMacroCall(tokens: AssemblerToken[]): MacroCallNode {
	const macroToken = tokens[0];
	const operands = parseOperands(tokens);

	return {
		kind: 'macroCall',
		macro: macroToken.value.slice(1), // Remove '@' prefix
		operands,
		line: macroToken.line,
	};
}

function parseLine(tokens: AssemblerToken[]): AssemblerLine {
	const firstToken = tokens[0];

	switch (firstToken.type) {
		case AssemblerTokenType.Mnemonic:
			return parseInstruction(tokens);
		case AssemblerTokenType.Directive:
			return parseDirective(tokens);
		case AssemblerTokenType.MacroCall:
			return parseMacroCall(tokens);
		case AssemblerTokenType.LabelDef:
			return parseLabel(tokens);
		default:
			throw new Error(`Unknown token type at line ${firstToken.line}: ${firstToken.value}`);
	}
}

export type MacroSymbol = {
	type: 'macro';
	operands: string[];
	body: AssemblerLine[] | [];
};

export type ConstantSymbol = {
	type: 'constant';
	value: number;
};

export type LabelSymbol = {
	type: 'label';
	address: number | null;
};

export type SymbolTable = {
	[label: string]: LabelSymbol | ConstantSymbol | MacroSymbol;
};

function gatherMacros(lines: AssemblerLine[]): SymbolTable {
	const macros: SymbolTable = {};

	for (const line of lines) {
		if (line.kind === 'directive' && line.name === DirectiveType.Macro) {
			if (line.args.length < 1 || line.args[0].type !== 'identifier') {
				throw sourceError(line, 'Invalid macro directive');
			}

			const macroName = line.args[0].name;

			if (macros[macroName]) {
				throw sourceError(line, `Duplicate macro definition: ${macroName}`);
			}

			// Collect the macro body until the end directive
			const macroBody: AssemblerLine[] = [];
			let endFound = false;

			for (let i = lines.indexOf(line) + 1; i < lines.length; i++) {
				const nextLine = lines[i];
				if (nextLine.kind === 'directive' && nextLine.name === DirectiveType.EndMacro) {
					endFound = true;
					break;
				}
				macroBody.push(nextLine);
			}

			if (!endFound) {
				throw sourceError(line, `Macro ${macroName} not properly terminated with .endmacro`);
			}

			const args = line.args.slice(1).map((arg) => {
				if (arg.type !== 'identifier') {
					throw sourceError(line, `Invalid macro argument`);
				}
				return arg.name;
			});

			macros[macroName] = { type: 'macro', body: macroBody, operands: args.length > 0 ? args : [] };
		}
	}

	return macros;
}

function extractRegister(arg: Operand): number {
	if (arg.type !== 'register') {
		throw new Error(`Expected register, got ${arg.type}`);
	}

	const regIndex = parseInt(arg.value.slice(1), 10);
	if (isNaN(regIndex) || regIndex < 0 || regIndex > 15) {
		throw new Error(`Invalid register: ${arg.value}`);
	}

	return regIndex;
}

function gatherConstants(lines: AssemblerLine[]): SymbolTable {
	const constants: SymbolTable = {};

	for (const line of lines) {
		if (line.kind === 'directive' && line.name === DirectiveType.Const) {
			if (line.args.length !== 2 || line.args[0].type !== 'identifier' || (line.args[1].type !== 'numeric_literal' && line.args[1].type !== 'register')) {
				throw sourceError(line, `Invalid constant directive`);
			}

			const name = line.args[0].name;

			if (constants[name]) throw sourceError(line, `Duplicate constant definition: ${line.args[0].name}`);
			constants[name] = { type: 'constant', value: line.args[1].type === 'numeric_literal' ? line.args[1].value : extractRegister(line.args[1]) };
		}
	}

	return constants;
}

function gatherLabels(lines: AssemblerLine[]): SymbolTable {
	const labels: SymbolTable = {};

	for (const line of lines) {
		if (line.kind === 'label') {
			if (labels[line.name]) {
				throw sourceError(line, `Duplicate label definition: ${line.name}`);
			}

			labels[line.name] = { type: 'label', address: null };
		}
	}

	return labels;
}

export function generateSymbolTable(lines: AssemblerLine[]): SymbolTable {
	const macros = gatherMacros(lines);
	const constants = gatherConstants(lines);
	const labels = gatherLabels(lines);

	return { ...macros, ...constants, ...labels };
}

export function parseLines(tokens: AssemblerToken[], file?: string): AssemblerLine[] {
	const lines: AssemblerToken[][] = [];
	let currentLine: AssemblerToken[] = [];

	for (const token of tokens) {
		if (token.type === AssemblerTokenType.Newline) {
			if (currentLine.length > 0) {
				lines.push(currentLine);
				currentLine = [];
			}

			continue;
		}

		if (token.type !== AssemblerTokenType.Comment) currentLine.push(token);
	}

	return lines.map(tokens => {
		const location = { file, line: tokens[0].line };
		return { ...atSource(location, () => parseLine(tokens)), ...location };
	});
}

function deepClone<T>(obj: T): T {
	return JSON.parse(JSON.stringify(obj)) as T;
}

function resolveExpressionTokens(tokens: AssemblerToken[], substitutionMap: Record<string, Operand>): AssemblerToken[] {
	return tokens.flatMap((token) => {
		if (token.type === AssemblerTokenType.Identifier) {
			const sub = substitutionMap[token.value];
			if (!sub) return token;

			if (sub.type === 'numeric_literal') {
				return { ...token, type: AssemblerTokenType.DecimalLiteral, value: String(sub.value) };
			}
			if (sub.type === 'identifier') {
				return { ...token, type: AssemblerTokenType.Identifier, value: sub.name };
			}
			if (sub.type === 'expression') {
				return resolveExpressionTokens(sub.tokens, substitutionMap);
			}
		}

		return token;
	});
}

function substituteOperands(line: AssemblerLine, substitutionMap: Record<string, Operand>): void {
	if (line.kind !== 'instruction') {
		throw sourceError(line, `Expected instruction, got ${line.kind}`);
	}

	for (let i = 0; i < line.operands.length; i++) {
		const operand = line.operands[i];

		if (operand.type === 'identifier' && substitutionMap[operand.name]) {
			line.operands[i] = deepClone(substitutionMap[operand.name]);
		} else if (operand.type === 'expression') {
			operand.tokens = resolveExpressionTokens(operand.tokens, substitutionMap);
		}
	}
}

function stripMacroBodies(lines: AssemblerLine[]): AssemblerLine[] {
	const result: AssemblerLine[] = [];
	let skipping = false;

	for (const line of lines) {
		if (line.kind === 'directive' && line.name === DirectiveType.Macro) {
			skipping = true;
			continue;
		}

		if (line.kind === 'directive' && line.name === DirectiveType.EndMacro) {
			skipping = false;
			continue;
		}

		if (!skipping) result.push(line);
	}

	return result;
}

export function parseMacros(lines: AssemblerLine[], symbolTable: SymbolTable): AssemblerLine[] {
	const result: AssemblerLine[] = [];

	for (const line of stripMacroBodies(lines)) {
		if (line.kind === 'macroCall') {
			const macro = symbolTable[line.macro] as MacroSymbol;

			if (!macro || macro.type !== 'macro') {
				throw sourceError(line, `Macro '${line.macro}' not found`);
			}

			if (line.operands.length !== macro.operands.length) {
				throw sourceError(line, `Macro '${line.macro}' expects ${macro.operands.length} args, got ${line.operands.length}`);
			}

			const substitutionMap = Object.fromEntries(macro.operands.map((arg, i) => [arg, line.operands[i]]));

			const expandedBody = parseMacros(macro.body, symbolTable);

			for (const bodyLine of expandedBody) {
				const cloned = deepClone(bodyLine);
				if (cloned.kind === 'instruction' || cloned.kind === 'directive') {
					cloned.line = line.line;
					cloned.file = line.file;
				}
				substituteOperands(cloned, substitutionMap);
				result.push(cloned);
			}
		} else {
			result.push(line);
		}
	}

	return result;
}
