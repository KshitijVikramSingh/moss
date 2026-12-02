import { cp, lstat, mkdir, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';

export function inside(parent: string, path: string) {
    const name = relative(parent, path);
    return name !== '..' && !name.startsWith('..' + sep) && !isAbsolute(name);
}

function visible(name: string) {
    return !name.startsWith('.') && name !== 'node_modules' && name !== 'target';
}

export async function projectTree(root: string) {
    const entries: string[] = [];
    async function visit(dir: string) {
        const items = await readdir(dir, { withFileTypes: true });
        if (items.some(item => item.name === 'moss.toml' && item.isFile())) entries.push(dir);
        for (const item of items) {
            if (item.isDirectory() && visible(item.name)) await visit(join(dir, item.name));
        }
    }
    await visit(root);
    return entries.sort();
}

export function projectNames(paths: Set<string>) {
    const projects = [...paths].map(path => {
        const parts = [basename(path)];
        for (let dir = dirname(path); dirname(dir) !== dir; dir = dirname(dir)) {
            if (paths.has(dir)) parts.unshift(basename(dir));
        }
        return { path, name: parts.join('/') };
    });
    const counts = new Map<string, number>();
    for (const {name} of projects) counts.set(name, (counts.get(name) ?? 0) + 1);
    return projects.map(project => counts.get(project.name) === 1 ? project : { ...project, name: project.path });
}

export async function projectFiles(root: string) {
    type Entry = { path: string; name: string; kind: string };
    async function visit(dir: string): Promise<Entry[] | undefined> {
        const items = await readdir(dir, { withFileTypes: true });
        if (dir !== root && items.some(item => item.name === 'moss.toml' && item.isFile())) return;
        const entries: Entry[] = [];
        let excludedProject = false;
        for (const item of items.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))) {
            if (!visible(item.name)) continue;
            const path = join(dir, item.name);
            const name = relative(root, path);
            if (item.isDirectory()) {
                const children = await visit(path);
                if (children) {
                    entries.push({ path, name, kind: 'folder' });
                    for (const child of children) entries.push(child);
                } else excludedProject = true;
            } else {
                const editable = item.isFile() && /\.(masm|toml|sym|md|txt)$/i.test(name);
                entries.push({ path, name, kind: editable ? 'text' : 'asset' });
            }
        }
        if (entries.length || !excludedProject) return entries;
        return undefined;
    }
    return await visit(root) ?? [];
}

export async function seedProject(dir: string) {
    const filename = basename(dir) + '.masm';
    const manifest = join(dir, 'moss.toml');
    const source = join(dir, filename);
    await writeFile(manifest, '[build]\nroot = ' + JSON.stringify(filename) +
        '\noutput = "build"\nemit = ["mdsk", "sym"]\n', { flag: 'wx' });
    try {
        await writeFile(source, '.entry start\n\n.org 0x3000\nstart:\n    RET\n', { flag: 'wx' });
    } catch (error) {
        await unlink(manifest);
        throw error;
    }
}

export async function importProject(home: string, source: string) {
    const projects = await projectTree(source);
    if (!projects.length) throw new Error('No moss.toml found in the selected folder or its children.');
    if (inside(home, source)) return projects[0];
    if (inside(source, home)) throw new Error('Select a folder outside the parent tree of the projects directory.');
    const dest = join(home, basename(source));
    await mkdir(dest); // Reserve the destination exclusively before copying.
    try {
        const filter = async (path: string) => {
            if (['.git','node_modules','target'].includes(basename(path))) return false;
            if ((await lstat(path)).isSymbolicLink()) throw new Error('Cannot import a symbolic link: ' + path);
            return true;
        };
        for (const name of await readdir(source)) {
            await cp(join(source, name), join(dest, name), { recursive: true, force: false, errorOnExist: true, filter });
        }
    } catch (error) {
        await rm(dest, { recursive: true, force: true });
        throw error;
    }
    return join(dest, relative(source, projects[0]));
}
