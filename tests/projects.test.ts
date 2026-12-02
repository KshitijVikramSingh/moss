import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { importProject, projectFiles, projectNames, projectTree, seedProject } from '../studio/src/main/projects';
import { buildProject } from '../assembler/project';

let temp: string;
let home: string;
beforeEach(async () => {
    temp = await mkdtemp(join(tmpdir(), 'moss-projects-'));
    home = join(temp, 'Projects');
    await mkdir(home);
});
afterEach(() => rm(temp, { recursive: true, force: true }));

test('import nested projects and reproduce shipped disks from each working copy', async () => {
    const repo = resolve(import.meta.dir, '..');
    const root = await importProject(home, join(repo, 'software/mossmon'));
    const projects = await projectTree(home);
    expect(projects.map(dir => relative(home, dir))).toEqual([
        'mossmon', 'mossmon/programs/echo', 'mossmon/programs/instrument', 'mossmon/programs/keyboard', 'mossmon/programs/snake',
    ]);
    expect(projectNames(new Set(projects)).map(project => project.name)).toEqual([
        'mossmon', 'mossmon/echo', 'mossmon/instrument', 'mossmon/keyboard', 'mossmon/snake',
    ]);
    const names = (await projectFiles(root)).map(file => file.name);
    expect(names).toContain('messages.masm');
    expect(names.some(name => name === 'programs' || name.startsWith('programs/'))).toBe(false);
    await writeFile(join(root, 'programs/notes.txt'), 'Parent-owned file');
    const mixed = (await projectFiles(root)).map(file => file.name);
    expect(mixed).toContain('programs/notes.txt');
    expect(mixed).not.toContain('programs/keyboard');
    for (const dir of projects) {
        const [disk] = buildProject(dir, text => Bun.TOML.parse(text));
        const distribution = dir === root ? 'disks/mossmon' : 'disks/mossmon/programs';
        const expected = join(repo, distribution, basename(disk));
        expect(await readFile(disk)).toEqual(await readFile(expected));
    }
    expect(await importProject(home, root)).toBe(root);
    await expect(importProject(home, join(repo, 'software/mossmon'))).rejects.toThrow();
});

test('seed, build, and protect existing source files and manifests', async () => {
    const dir = join(home, 'snake');
    await mkdir(dir);
    const source = join(dir, 'snake.masm');
    await writeFile(source, 'existing');
    await expect(seedProject(dir)).rejects.toThrow();
    expect(await readFile(source, 'utf8')).toBe('existing');
    await expect(readFile(join(dir, 'moss.toml'))).rejects.toThrow();
    await rm(source);
    await seedProject(dir);
    expect(buildProject(dir, text => Bun.TOML.parse(text))).toContain(join(dir, 'build/snake.mdsk'));
    await expect(seedProject(dir)).rejects.toThrow();
});

test('loose source builds from its buffer and promotes with its include tree', async () => {
    const { createDraft, promoteDraft } = await import('../studio/src/main/draft');
    const src = join(temp, 'src');
    const dest = join(home, 'promoted');
    await mkdir(src);
    await mkdir(dest);
    const file = join(src, 'demo.masm');
    await writeFile(file, '; original');
    await writeFile(join(temp, 'data.masm'), '.byte 42');
    const draft = await createDraft(file);
    try {
        const manifest = await readFile(join(draft.root, 'moss.toml'), 'utf8');
        const text = '.entry start\n.org 0x3000\nstart:\n RET\n.include "../data.masm"';
        const [image] = buildProject(draft.root, Bun.TOML.parse, {path: file, text});
        const bytes = await readFile(image);
        await writeFile(join(dest, 'data.masm'), 'existing');
        await expect(promoteDraft(draft, dest, text, manifest)).rejects.toThrow();
        expect(await readFile(join(dest, 'data.masm'), 'utf8')).toBe('existing');
        await expect(readFile(join(dest, 'moss.toml'))).rejects.toThrow();
        await rm(join(dest, 'data.masm'));
        const saved = await promoteDraft(draft, dest, text, manifest);
        expect(await readFile(saved, 'utf8')).toBe(text);
        expect(await readFile(file, 'utf8')).toBe('; original');
        expect(await readFile(buildProject(dest, Bun.TOML.parse)[0])).toEqual(bytes);
    } finally { await rm(draft.root, { recursive: true, force: true }); }
});
