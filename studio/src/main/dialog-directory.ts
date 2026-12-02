import { app } from 'electron';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export function dialogDirectory(name: 'Disks' | 'Examples') {
    const preference = join(app.getPath('userData'), name + '-dialog-directory.txt');
    const bundled = resolve(process.resourcesPath, '../../..', name);
    return {
        async initial() {
            const previous = await readFile(preference, 'utf8').catch(() => undefined);
            for (const path of [previous, bundled]) {
                if (path && (await stat(path).catch(() => undefined))?.isDirectory()) return path;
            }
            return undefined;
        },
        async remember(directory: string) {
            await writeFile(preference, directory).catch(error => console.warn('Could not remember dialog directory:', error));
        },
    };
}
