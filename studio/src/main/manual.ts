import { BrowserWindow, dialog, Menu, type MenuItemConstructorOptions } from 'electron';
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function createManual(isQuitting: () => boolean) {
    let reader: BrowserWindow | undefined;
    const bundled = join(process.resourcesPath, 'Manual');
    const sibling = resolve(process.resourcesPath, '../../..', 'Manual');
    const checkout = resolve(__dirname, '../../../docs');

    const directories = [bundled, sibling, checkout];

    function open(topic?: string) {
        const directory = directories.find(path => existsSync(join(path, 'index.html')));
        if (!directory) {
            dialog.showErrorBox('0xM0SS Manual unavailable', '0xM0SS looked for index.html in:\n' + directories.join('\n'));
            return;
        }
        const root = realpathSync(directory);
        const home = pathToFileURL(join(root, 'index.html'));
        const initial = !reader;
        if (!reader) {
            const win = reader = new BrowserWindow({ width: 720, height: 760, show: false,
                title: '0xM0SS Manual', webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
            function updateHistoryButtons() {
                const history = win.webContents.navigationHistory;
                void win.webContents.executeJavaScript(`
                    document.querySelector('[data-history="back"]')?.toggleAttribute('disabled', ${!history.canGoBack()});
                    document.querySelector('[data-history="forward"]')?.toggleAttribute('disabled', ${!history.canGoForward()});
                `).catch(() => { /* The document may have been replaced by another topic. */ });
            }
            win.webContents.on('did-finish-load', updateHistoryButtons);
            win.webContents.on('did-navigate-in-page', updateHistoryButtons);
            win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
            win.webContents.on('will-navigate', (event, url) => {
                try {
                    const path = fileURLToPath(url);
                    if (path.startsWith(root + sep) && path.endsWith('.html')) return;
                } catch { /* Only local manual pages belong in this window. */ }
                event.preventDefault();
            });
            win.on('close', event => {
                if (!isQuitting()) { event.preventDefault(); win.hide(); }
            });
            win.on('closed', () => { reader = undefined; });
            win.webContents.on('context-menu', () => Menu.buildFromTemplate(historyItems()).popup({ window: win }));
            win.webContents.on('before-input-event', (event, input) => {
                if (input.type !== 'keyDown' || !(input.meta || input.control)) return;
                const history = win.webContents.navigationHistory;
                switch (input.key.toLowerCase()) {
                    case 'w': event.preventDefault(); win.close(); break;
                    case '[': event.preventDefault(); if (history.canGoBack()) history.goBack(); break;
                    case ']': event.preventDefault(); if (history.canGoForward()) history.goForward(); break;
                }
            });
        }
        const win = reader;
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        if (initial || topic) {
            const dest = new URL(topic || 'index.html', home).href;
            if (win.webContents.getURL() !== dest) void win.loadURL(dest).catch(error => {
                if (!win.isDestroyed() && error.code !== 'ERR_ABORTED') dialog.showErrorBox('Could not open manual page', error.message);
            });
        }
    }

    function historyItems(): MenuItemConstructorOptions[] {
        const history = reader?.webContents.navigationHistory;
        return [
            { label: 'Back', enabled: history?.canGoBack() ?? false, click: () => history?.goBack() },
            { label: 'Forward', enabled: history?.canGoForward() ?? false, click: () => history?.goForward() },
            { label: 'Manual Contents', click: () => open('index.html') },
        ];
    }

    function help(topics: MenuItemConstructorOptions[]): MenuItemConstructorOptions {
        return { role: 'help', submenu: [
            { label: '0xM0SS Manual', click: () => open() }, ...topics,
        ] };
    }
    return { open, help };
}
