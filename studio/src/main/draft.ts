import { mkdir, mkdtemp, open, readdir, readFile, realpath, rm, rmdir, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { parse, stringify } from 'smol-toml';
import { inside } from './projects';

export async function createDraft(source?: string) {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'moss-studio-')));
    const file = source ?? join(root, 'untitled.masm');
    try {
        if (!source) await writeFile(file, '');
        await writeFile(join(root, 'moss.toml'), stringify({ build: {
            root: source ?? basename(file), output: 'build', emit: ['mdsk', 'sym'],
        } }));
        return { root, file };
    } catch (error) {
        await rm(root, { recursive: true, force: true });
        throw error;
    }
}

// Materialize a portable source tree, including source-relative dependencies.
// A partially written program can be saved before its missing includes exist.
export async function promoteDraft(draft: { root: string; file: string }, dest: string,
    text: string, manifest: string) {
    dest = await realpath(dest);
    const sources = new Map<string, string>();
    async function collect(path: string, contents: string, ancestors: string[]) {
        sources.set(path, contents);
        for (const match of contents.matchAll(/^\s*\.include\s+"([^"\n]+)"\s*(?:;[^\n]*)?$/gmi)) {
            if (isAbsolute(match[1])) throw new Error('Use relative include paths before saving this project.');
            const child = resolve(dirname(path), match[1]);
            if (sources.has(child)) continue;
            let value: string;
            try { value = await readFile(child, 'utf8'); }
            catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue; throw error; }
            const canonical = await realpath(child);
            if (ancestors.includes(canonical)) throw new Error('Include cycle through ' + child);
            await collect(child, value, [...ancestors, canonical]);
        }
    }
    await collect(draft.file, text, [draft.file]);
    let base = dirname(draft.file);
    for (const path of sources.keys()) while (!inside(base, path)) base = dirname(base);
    const entry = relative(base, draft.file);
    if (!inside(draft.root, draft.file)) {
        const config = parse(manifest);
        const build = config.build;
        if (typeof build === 'object' && build !== null && 'root' in build && build.root === draft.file) {
            build.root = entry;
            const literal = JSON.stringify(draft.file);
            const rewritten = manifest.replace(literal, () => JSON.stringify(entry));
            manifest = JSON.stringify(parse(rewritten)) === JSON.stringify(config) ? rewritten : stringify(config);
        }
    }
    const created: string[] = [];
    const directories: string[] = [];
    async function save(name: string, value: string | Buffer) {
        let parent = dest;
        for (const part of name.split(sep).slice(0, -1)) {
            parent = join(parent, part);
            try { await mkdir(parent); directories.push(parent); }
            catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
            if (await realpath(parent) !== parent) throw new Error('Destination contains a symbolic link.');
        }
        const path = join(dest, name);
        const file = await open(path, 'wx');
        created.push(path);
        try { await file.writeFile(value); } finally { await file.close(); }
    }
    async function copyOutputs(dir: string) {
        for (const item of await readdir(dir, { withFileTypes: true })) {
            const path = join(dir, item.name);
            if (item.isDirectory()) await copyOutputs(path);
            else if (item.isFile() && path !== draft.file && path !== join(draft.root, 'moss.toml'))
                await save(relative(draft.root, path), await readFile(path));
        }
    }
    try {
        await save('moss.toml', manifest);
        for (const [path, contents] of sources) await save(relative(base, path), contents);
        await copyOutputs(draft.root);
    } catch (error) {
        for (const path of created.reverse()) await rm(path);
        for (const dir of directories.reverse()) await rmdir(dir);
        throw error;
    }
    return join(dest, entry);
}
