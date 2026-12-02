import { MNEMONICS } from './isa';
import { DIRECTIVES, DirectiveType, OPERATORS } from './tokenizer';

export const identifier = '[A-Za-z_][A-Za-z_0-9]*';
export const register = '[Rr](?:1[0-5]|[0-9])';
export const hexLiteral = '0x[0-9A-Fa-f]+';
export const decimalLiteral = '[0-9]+';
export const stringEscape = String.raw`\\(?:[nrt0\\]|x[0-9A-Fa-f]{2})`;
export const comment = ';[^\\r\\n]*';
export const stringText = String.raw`[^"\\;\r\n]+|\\`;
const stringContent = '[^";\\r\\n]*';

export function escapeRegex(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function alternatives(values: readonly string[]): string {
	return [...values].sort((a, b) => b.length - a.length).map(escapeRegex).join('|');
}

export const mnemonic = MNEMONICS.map(word => word.replace(/[A-Z]/g, letter => `[${letter}${letter.toLowerCase()}]`)).join('|');
export const directive = alternatives(DIRECTIVES);
const start = '(?<![A-Za-z_0-9.@:])';
const end = '(?![A-Za-z_0-9:])';

export const tokenScopes = {
	comment: 'comment.line.semicolon',
	label: 'entity.name.label',
	'keyword.directive': 'keyword.control.directive',
	'keyword.mnemonic': 'keyword.other.mnemonic',
	macro: 'support.function.macro',
	'macro.definition': 'entity.name.function.macro',
	'constant.definition': 'entity.name.constant',
	register: 'variable.language.register',
	number: 'constant.numeric.decimal',
	'number.hex': 'constant.numeric.hex',
	string: 'string.quoted.double',
	'string.escape': 'constant.character.escape',
	'string.invalid': 'invalid.illegal.string',
	operator: 'keyword.operator',
	'delimiter.label': 'punctuation.separator.label',
	'delimiter.operand': 'punctuation.separator.operand',
	'delimiter.group': 'punctuation.section.group',
} as const;

type Token = keyof typeof tokenScopes;
type Capture = { token: Token; patterns?: readonly MatchRule[] };
type MatchRule = { match: string; token?: Token; captures?: readonly (Capture | undefined)[] };
type CompiledRule = MatchRule & { regex: RegExp; nested?: readonly (CompiledRule[] | undefined)[] };

export const highlightingRules: readonly MatchRule[] = [
	{ match: comment, token: 'comment' },
	{
		match: `"${stringContent}"`,
		captures: [{ token: 'string', patterns: [{ match: stringEscape, token: 'string.escape' }] }],
	},
	{ match: `"${stringContent}(?=;|$)`, token: 'string.invalid' },
	{
		match: `^[ \\t]*(${identifier})(:)${end}`,
		captures: [undefined, { token: 'label' }, { token: 'delimiter.label' }],
	},
	{
		match: `${start}(${escapeRegex(DirectiveType.Macro)})[ \\t]+(${identifier})${end}`,
		captures: [undefined, { token: 'keyword.directive' }, { token: 'macro.definition' }],
	},
	{
		match: `${start}(${escapeRegex(DirectiveType.Const)})[ \\t]+(${identifier})${end}`,
		captures: [undefined, { token: 'keyword.directive' }, { token: 'constant.definition' }],
	},
	{ match: `${start}(?:${directive})${end}`, token: 'keyword.directive' },
	{ match: `${start}@${identifier}${end}`, token: 'macro' },
	{ match: `${start}(?:${mnemonic})${end}`, token: 'keyword.mnemonic' },
	{ match: `${start}${register}${end}`, token: 'register' },
	{ match: `${start}${hexLiteral}${end}`, token: 'number.hex' },
	{ match: `${start}${decimalLiteral}${end}`, token: 'number' },
	{ match: alternatives(OPERATORS), token: 'operator' },
	{ match: ',', token: 'delimiter.operand' },
	{ match: '[()]', token: 'delimiter.group' },
];

function compileRules(rules: readonly MatchRule[]): CompiledRule[] {
	return rules.map(rule => ({
		...rule,
		regex: new RegExp(rule.match, 'dy'),
		nested: rule.captures?.map(capture => capture?.patterns && compileRules(capture.patterns)),
	}));
}

const rules = compileRules(highlightingRules);

export function highlightLine(line: string) {
	const tokens: { startIndex: number; scopes: Token | '' }[] = [];

	function emit(startIndex: number, scopes: Token | '') {
		const last = tokens.at(-1);
		if (last?.startIndex === startIndex) {
			last.scopes = scopes;
		} else if (last?.scopes !== scopes) {
			tokens.push({ startIndex, scopes });
		}
	}

	function scan(text: string, offset: number, rules: readonly CompiledRule[], base: Token | '' = '') {
		for (let index = 0; index < text.length;) {
			let next = index + 1;
			emit(offset + index, base);
			for (const rule of rules) {
				rule.regex.lastIndex = index;
				const match = rule.regex.exec(text);
				if (!match) continue;

				next = rule.regex.lastIndex;
				const token = rule.token ?? base;
				emit(offset + index, token);
				rule.captures?.forEach((capture, group) => {
					const span = match.indices?.[group];
					if (!capture || !span) return;
					const [from, to] = span;
					emit(offset + from, capture.token);
					const nested = rule.nested?.[group];
					if (nested) scan(text.slice(from, to), offset + from, nested, capture.token);
					if (to < next) emit(offset + to, token);
				});
				break;
			}
			index = next;
		}
	}

	scan(line, 0, rules);
	return tokens;
}
