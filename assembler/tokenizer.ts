import { AssemblerMnemonics, isMnemonic } from './isa';

export enum AssemblerTokenType {
	Mnemonic = 'Mnemonic',
	Directive = 'Directive',
	MacroCall = 'MacroCall',
	LabelDef = 'LabelDef',
	Identifier = 'Identifier',
	HexLiteral = 'HexLiteral',
	DecimalLiteral = 'DecimalLiteral',
	StringLiteral = 'StringLiteral',
	Register = 'Register',
	Comment = 'Comment',
	Operator = 'Operator',
	Delimiter = 'Delimiter',
	Newline = 'Newline',
	Unknown = 'Unknown',
}

export const ASSEMBLER_TOKENS = Object.values(AssemblerTokenType) as readonly AssemblerTokenType[];

export enum OperatorType {
	Addition = '+',
	Subtraction = '-',
	Multiplication = '*',
	Division = '/',
	Modulus = '%',
	BitwiseAnd = '&',
	BitwiseOr = '|',
	BitwiseXor = '^',
	BitwiseNot = '~',
	LeftShift = '<<',
	RightShift = '>>',
}

export const OPERATORS = Object.values(OperatorType) as readonly OperatorType[];

function isOperator(value: string): value is OperatorType {
	return OPERATORS.includes(value as OperatorType);
}

export enum DelimiterType {
	OpenParen = '(',
	CloseParen = ')',
}

export const DELIMITERS = Object.values(DelimiterType) as readonly DelimiterType[];

function isDelimiter(value: string): value is DelimiterType {
	return DELIMITERS.includes(value as DelimiterType);
}

export enum DirectiveType {
	Entry = '.entry',
	Boot = '.boot',
	Org = '.org',
	Const = '.const',
	Word = '.word',
	Byte = '.byte',
	String = '.string',
	Ascii = '.ascii',
	Align = '.align',
	Fill = '.fill',
	Macro = '.macro',
	EndMacro = '.endmacro',
	Include = '.include',
}

export const DIRECTIVES = Object.values(DirectiveType) as readonly DirectiveType[];

function isDirective(value: string): value is DirectiveType {
	return DIRECTIVES.includes(value as DirectiveType);
}

export type AssemblerToken = {
	type: AssemblerTokenType;
	subtype?: AssemblerMnemonics | OperatorType | DelimiterType | DirectiveType;
	value: string;
	line: number;
	column: number;
};

export default function tokenizeInput(input: string): AssemblerToken[] {
	const tokens: AssemblerToken[] = [];
	const lines = input.split('\n');

	for (let lineNumber = 1; lineNumber <= lines.length; lineNumber++) {
		const line = lines[lineNumber - 1];
		const commentStart = line.match(/^(?:(?:"[^"]*")|[^";])*(;)/)?.[0].length;
		const commentOffset = commentStart === undefined ? -1 : commentStart - 1;

		// Strip and emit comment if present
		if (commentOffset !== -1) {
			tokens.push({
				type: AssemblerTokenType.Comment,
				value: line.slice(commentOffset),
				line: lineNumber,
				column: commentOffset + 1,
			});
		}

		// Tokenize only the non-comment part
		const codePart = commentOffset === -1 ? line : line.slice(0, commentOffset);
		const regex = /<<|>>|[A-Za-z_@.][\w:]*|0x[0-9A-Fa-f]+|\d+|"[^"]*"|[,():+\-*%&|^~|<>/]/g;

		let match: RegExpExecArray | null;

		while ((match = regex.exec(codePart)) !== null) {
			const part = match[0];
			const column = match.index + 1;

			// Label definition (foo:)
			if (/^[A-Za-z_][\w]*:$/.test(part)) {
				tokens.push({
					type: AssemblerTokenType.LabelDef,
					value: part.slice(0, -1),
					line: lineNumber,
					column,
				});
				continue;
			}

			// Macro call (@name)
			if (part.startsWith('@') && /^[A-Za-z_][\w]*$/.test(part.slice(1))) {
				tokens.push({
					type: AssemblerTokenType.MacroCall,
					value: part,
					line: lineNumber,
					column,
				});
				continue;
			}

			// Directive (.const etc.)
			if (part.startsWith('.') && isDirective(part)) {
				const directive = part as DirectiveType;
				tokens.push({
					type: AssemblerTokenType.Directive,
					subtype: directive,
					value: part,
					line: lineNumber,
					column,
				});
				continue;
			}

			// Mnemonic (LDI, ADD, etc.)
			if (isMnemonic(part.toUpperCase())) {
				tokens.push({
					type: AssemblerTokenType.Mnemonic,
					subtype: part.toUpperCase() as AssemblerMnemonics,
					value: part,
					line: lineNumber,
					column,
				});
				continue;
			}

			// Hex literal
			if (/^0x[0-9A-Fa-f]+$/.test(part)) {
				tokens.push({
					type: AssemblerTokenType.HexLiteral,
					value: part,
					line: lineNumber,
					column,
				});
				continue;
			}

			// Decimal literal
			if (/^\d+$/.test(part)) {
				tokens.push({
					type: AssemblerTokenType.DecimalLiteral,
					value: part,
					line: lineNumber,
					column,
				});
				continue;
			}

			// String literal
			if (/^".*"$/.test(part)) {
				tokens.push({
					type: AssemblerTokenType.StringLiteral,
					value: part.slice(1, -1),
					line: lineNumber,
					column,
				});
				continue;
			}

			// Register (R0–R15)
			if (/^R[0-9]$/.test(part.toUpperCase()) || /^R1[0-5]$/.test(part.toUpperCase())) {
				tokens.push({
					type: AssemblerTokenType.Register,
					value: part.toUpperCase(),
					line: lineNumber,
					column,
				});
				continue;
			}

			// Operator
			if (isOperator(part)) {
				tokens.push({
					type: AssemblerTokenType.Operator,
					subtype: part as OperatorType,
					value: part,
					line: lineNumber,
					column,
				});
				continue;
			}

			// Strip syntactically irrelevant delimiters
			if (/^[,]$/.test(part)) {
				continue;
			}

			// Delimiters
			if (isDelimiter(part)) {
				tokens.push({
					type: AssemblerTokenType.Delimiter,
					subtype: part as DelimiterType,
					value: part,
					line: lineNumber,
					column,
				});
				continue;
			}

			// Fallback: Identifier or Unknown
			if (/^[A-Za-z_][\w]*$/.test(part)) {
				tokens.push({
					type: AssemblerTokenType.Identifier,
					value: part,
					line: lineNumber,
					column,
				});
			} else {
				tokens.push({
					type: AssemblerTokenType.Unknown,
					value: part,
					line: lineNumber,
					column,
				});
			}
		}

		tokens.push({
			type: AssemblerTokenType.Newline,
			value: '\n',
			line: lineNumber,
			column: line.length + 1,
		});
	}

	return tokens;
}
