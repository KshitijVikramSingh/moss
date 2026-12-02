import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import tokenizeInput, { DirectiveType } from './tokenizer';
import { generateSymbolTable, parseLines, parseMacros, type AssemblerLine } from './parser';
import { resolveExpressions, resolveMemoryLayout } from './resolver';
import { generateBinary } from './encoder';
import { atSource, sourceError } from './source-location';

function readLines(source: string, file: string | undefined, ancestors: string[]): AssemblerLine[] {
    const result: AssemblerLine[] = [];
    for (const line of parseLines(tokenizeInput(source), file)) {
        if (line.kind !== 'directive' || line.name !== DirectiveType.Include) {
            result.push(line);
            continue;
        }
        const [path] = line.args;
        if (line.args.length !== 1 || path?.type !== 'string_literal' || !path.value) {
            throw sourceError(line, '.include expects one quoted source path');
        }
        if (!file) throw sourceError(line, '.include needs a root source path');
        const child = atSource(line, () => realpathSync(resolve(dirname(file), path.value)));
        if (ancestors.includes(child)) {
            throw sourceError(line, 'Include cycle: ' + [...ancestors, child].join(' -> '));
        }
        const contents = atSource(line, () => readFileSync(child, 'utf8'));
        for (const included of readLines(contents, child, [...ancestors, child])) result.push(included);
    }
    return result;
}

export function assemble(source: string, file?: string) {
    const root = file && resolve(file);
    const lines = readLines(source, root, root ? [root] : []);
    const symbols = generateSymbolTable(lines);
    const expanded = parseMacros(lines, symbols);
    const layout = resolveMemoryLayout(expanded, symbols);
    const binary = generateBinary(resolveExpressions(layout, symbols), symbols);
    return { binary, symbols };
}
