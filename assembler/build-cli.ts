import { readFileSync } from 'node:fs';
import { buildToDirectory } from './build';

import { buildProject } from './project';

const usage = 'Usage: ./moss build [SOURCE.masm [--out-dir DIR] [--emit moss,mdsk,sym]]';
const [source, ...args] = process.argv.slice(2);
if (source === '--help' || source === '-h') {
    console.log(usage + '\nDefaults: --out-dir target/software --emit moss');
} else {
    try {
        if (!source) {
            for (const path of buildProject(process.cwd(), text => Bun.TOML.parse(text))) console.log(path);
        } else {
            if (source.startsWith('-')) throw new Error(usage);
            let directory = 'target/software';
            let emit = 'moss';
            for (let i = 0; i < args.length; i += 2) {
                const value = args[i + 1];
                if (!value || value.startsWith('--')) throw new Error(usage);
                if (args[i] === '--out-dir') directory = value;
                else if (args[i] === '--emit') emit = value;
                else throw new Error(usage);
            }
            const paths = buildToDirectory(readFileSync(source, 'utf8'), source, directory, emit);
            for (const path of paths) console.log(path);
        }
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    }
}
