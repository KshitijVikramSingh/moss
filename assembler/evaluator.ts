import { SymbolTable } from './parser';
import { AssemblerToken, AssemblerTokenType } from './tokenizer';

export function evaluateExpression(tokens: AssemblerToken[], constants: SymbolTable): number {
	const outputStack: (number | string)[] = [];
	const operatorStack: string[] = [];

	const precedence: Record<string, number> = {
		'~': 4, // Bitwise NOT (unary)
		'*': 3,
		'/': 3,
		'%': 3,
		'+': 2,
		'-': 2,
		'<<': 1, // Left shift
		'>>': 1, // Right shift
		'&': 0,
		'^': 0,
		'|': 0,
	};

	const isUnary = (op: string) => op === '~';

	const applyOperator = (op: string, b: number, a?: number): number => {
		switch (op) {
			case '+':
				return (a ?? 0) + b;
			case '-':
				return (a ?? 0) - b;
			case '*':
				return (a ?? 0) * b;
			case '/':
				return Math.floor((a ?? 0) / b);
			case '%':
				return (a ?? 0) % b;
			case '&':
				return (a ?? 0) & b;
			case '|':
				return (a ?? 0) | b;
			case '^':
				return (a ?? 0) ^ b;
			case '<<':
				return (a ?? 0) << b;
			case '>>':
				return (a ?? 0) >> b;
			case '~':
				return ~b;
			default:
				throw new Error(`Unsupported operator: ${op}`);
		}
	};

	for (const token of tokens) {
		switch (token.type) {
			case AssemblerTokenType.DecimalLiteral:
			case AssemblerTokenType.HexLiteral:
				outputStack.push(parseInt(token.value));
				break;

			case AssemblerTokenType.Identifier: {
				const symbol = constants[token.value];
				if (!symbol) throw new Error(`Unknown identifier '${token.value}'`);
				if (symbol.type === 'constant') outputStack.push(symbol.value);
				else if (symbol.type === 'label' && symbol.address !== null) outputStack.push(symbol.address);
				else throw new Error(`Expected a resolved numeric symbol: ${token.value}`);
				break;
			}

			case AssemblerTokenType.Operator: {
				const op = token.value;
				while (operatorStack.length && precedence[operatorStack[operatorStack.length - 1]] >= precedence[op]) {
					const operator = operatorStack.pop()!;
					const b = Number(outputStack.pop());
					const a = isUnary(operator) ? undefined : Number(outputStack.pop());
					outputStack.push(applyOperator(operator, b, a));
				}
				operatorStack.push(op);
				break;
			}

			case AssemblerTokenType.Delimiter:
				if (token.subtype === '(') {
					operatorStack.push('(');
				} else if (token.subtype === ')') {
					while (operatorStack.length && operatorStack[operatorStack.length - 1] !== '(') {
						const operator = operatorStack.pop()!;
						const b = Number(outputStack.pop());
						const a = isUnary(operator) ? undefined : Number(outputStack.pop());
						outputStack.push(applyOperator(operator, b, a));
					}
					if (operatorStack.pop() !== '(') {
						throw new Error('Mismatched parentheses');
					}
				}
				break;

			default:
				throw new Error(`Unexpected token in expression: ${token.type}`);
		}
	}

	while (operatorStack.length) {
		const operator = operatorStack.pop()!;
		const b = Number(outputStack.pop());
		const a = isUnary(operator) ? undefined : Number(outputStack.pop());
		outputStack.push(applyOperator(operator, b, a));
	}

	if (outputStack.length !== 1) {
		throw new Error('Malformed expression when evaluating: ' + tokens.map((t) => t.value).join(' '));
	}

	return Number(outputStack[0]);
}
