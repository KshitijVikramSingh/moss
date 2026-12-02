import { readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { buildToDirectory } from './build';

export function buildProject(directory: string, parse: (text: string) => unknown, loose?: { path: string; text: string }) {
    const manifest = parse(readFileSync(join(directory, 'moss.toml'), 'utf8')) as {
        build?: { root?: unknown; output?: unknown; emit?: unknown };
    };
    function projectPath(value: unknown, key: string) {
        if (typeof value !== 'string' || !value.trim() || isAbsolute(value))
            throw new Error('Expected a project-relative path in build.' + key);
        const path = resolve(directory, value);
        const local = relative(directory, path);
        if (local === '..' || local.startsWith('..' + sep)) throw new Error('Path outside project: ' + value);
        return path;
    }
    const settings = manifest.build;
    const external = loose && settings?.root === loose.path ? loose : undefined;
    const root = external?.path ?? projectPath(settings?.root, 'root');
    if (!root.endsWith('.masm')) throw new Error('build.root must name a .masm file');
    const output = projectPath(settings?.output ?? 'build', 'output');
    const emit = settings?.emit ?? ['moss'];
    if (!Array.isArray(emit) || !emit.length || emit.some(kind => !['moss','mdsk','sym'].includes(kind)))
        throw new Error('build.emit must list one or more of moss, mdsk, sym');
    return buildToDirectory(external?.text ?? readFileSync(root, 'utf8'), root, output, emit.join(','));
}
