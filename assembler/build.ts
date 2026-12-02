import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync, lstatSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { assemble } from './assemble';

export type OutputKind = 'moss' | 'mdsk' | 'sym';
const suffixes = { moss: '.moss', mdsk: '.mdsk', sym: '.moss.sym' } as const;

export function parseOutputs(value: string): OutputKind[] {
    const outputs: OutputKind[] = [];
    for (const kind of value.split(',')) {
        if (kind !== 'moss' && kind !== 'mdsk' && kind !== 'sym') {
            throw new Error('Expected one or more of moss,mdsk,sym');
        }
        if (!outputs.includes(kind)) outputs.push(kind);
    }
    return outputs;
}

function diskImage(image: Uint8Array): Uint8Array {
    const disk = new Uint8Array(Math.ceil(image.length / 256) * 256);
    disk.set(image);
    return disk;
}

export function build(source: string, outputs: OutputKind[], sourcePath?: string) {
    const { binary, symbols } = assemble(source, sourcePath);
    return outputs.map(kind => {
        if (kind === 'sym') {
            const labels = Object.entries(symbols).flatMap(([name, symbol]) =>
                symbol.type === 'label' && symbol.address !== null
                    ? [symbol.address.toString(16).padStart(4, '0') + ' ' + name] : []);
            return { kind, data: labels.join('\n') + '\n' };
        }
        return { kind, data: kind === 'mdsk' ? diskImage(binary) : binary };
    });
}

export function buildToDirectory(source: string, sourceName: string, directory: string, emit: string) {
    const stem = basename(sourceName, extname(sourceName));
    const artifacts = build(source, parseOutputs(emit), sourceName);
    mkdirSync(directory, { recursive: true });
    const stage = mkdtempSync(join(directory, '.moss-build-'));
    try {
        const paths = artifacts.map(({ kind, data }) => {
            const name = stem + suffixes[kind];
            const path = join(directory, name);
            const existing = lstatSync(path, { throwIfNoEntry: false });
            if (existing && !existing.isFile()) throw new Error('Expected a regular output file: ' + path);
            writeFileSync(join(stage, name), data);
            return path;
        });
        for (const path of paths) renameSync(join(stage, basename(path)), path);
        return paths;
    } finally {
        rmSync(stage, { recursive: true, force: true });
    }
}
