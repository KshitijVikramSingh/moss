import { app, dialog, shell } from 'electron';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export function openCompanion(name: '0xM0SS' | '0xM0SS Studio') {
    return async () => {
        const sibling = resolve(process.resourcesPath, '../../..', name + '.app');
        const path = existsSync(sibling) || app.isPackaged ? sibling
            : resolve(app.getAppPath(), '../target/checkpoint', name + '.app');
        const error = existsSync(path) ? await shell.openPath(path) : 'Expected an app at ' + path;
        if (error) dialog.showErrorBox('Could not open ' + name, error);
    };
}
