import { readFileSync, writeFileSync } from 'node:fs';
import { build } from './build';

const [source, output, map] = process.argv.slice(2);
if (process.argv.length < 4 || process.argv.length > 5) {
    console.error('Usage: bun assembler/cli.ts SOURCE OUTPUT [SYMBOLS]');
    process.exit(2);
}

for (const artifact of build(readFileSync(source, 'utf8'), map ? ['moss', 'sym'] : ['moss'], source)) {
    writeFileSync(artifact.kind === 'sym' ? map : output, artifact.data);
}
