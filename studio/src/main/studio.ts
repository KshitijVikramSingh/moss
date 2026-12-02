import { DIRECTIVES } from '../../../assembler/tokenizer';
import { createManual } from './manual';
import { dialogDirectory } from './dialog-directory';
import { openCompanion } from './companion';
import { app, BrowserWindow, dialog, ipcMain, Menu, shell, clipboard } from 'electron';
import { readdir, readFile, writeFile, realpath, mkdir } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parse } from 'smol-toml';
import { buildProject } from '../../../assembler/project';
import { importProject, inside, projectFiles, projectNames, projectTree, seedProject } from './projects';
import { createDraft, promoteDraft } from './draft';

interface Session {
    window: BrowserWindow;
    root?: string;
    draft?: Awaited<ReturnType<typeof createDraft>>;
    initial?: string;
    known: Set<string>;
    manifest: boolean;
    tabs: number;
    entries: Map<string, string>;
}

app.setName('0xM0SS Studio');

app.whenReady().then(async () => {
    app.setAboutPanelOptions({ iconPath: app.isPackaged ? join(process.resourcesPath, 'MossStudio.png') : undefined, applicationName: app.name, credits: 'Write assembly and build disks for 0xM0SS.' });
    const sessions = new Map<number, Session>();
    const preferences = join(app.getPath('userData'), 'projects-directory.txt');
    let home = join(app.getPath('home'), 'Moss', 'Projects');
    try { home = await readFile(preferences, 'utf8'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    await mkdir(home, { recursive: true });
    home = await realpath(home);
    const external = new Set<string>();
    let picker: BrowserWindow | undefined;
    let quitting = false;
    app.on('before-quit', () => { quitting = true; });
    function command(id: string, label: string, accelerator?: string) {
        return { id, label, accelerator, click: () => BrowserWindow.getFocusedWindow()?.webContents.send('editor:action', id) };
    }
    const manual = createManual(() => quitting);
    const menu = Menu.buildFromTemplate([
        ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
        { label: 'File', submenu: [
            command('new', 'New Source…', 'CmdOrCtrl+N'), command('open', 'Open Source…', 'CmdOrCtrl+O'),
            command('save', 'Save', 'CmdOrCtrl+S'), { type: 'separator' },
            { label: 'Open 0xM0SS', click: openCompanion('0xM0SS') }, { type: 'separator' },
            command('closeTab', 'Close Tab', 'CmdOrCtrl+W'),
            { role: 'close', label: 'Close Window', accelerator: 'CmdOrCtrl+Shift+W' },
        ] }, { role: 'editMenu' }, { label: 'Project', submenu: [
            command('create', 'New Project…', 'CmdOrCtrl+Shift+N'),
            command('folder', 'Open Project…', 'CmdOrCtrl+Shift+O'), command('example', 'Open Example…'),
            { type: 'separator' }, { label: 'Open Projects Directory', click: async () => {
                const error = await shell.openPath(home);
                if (error) dialog.showErrorBox('Could not open projects directory', error);
            } },
        ] }, { label: 'Build', submenu: [
            command('build', 'Build Project', 'CmdOrCtrl+B'), command('settings', 'Project Settings'),
        ] }, { label: 'Settings', submenu: [command('home', 'Choose Projects Directory…')] }, { label: 'Window', submenu: [
            command('nextTab', 'Next Tab', 'Control+Tab'), command('previousTab', 'Previous Tab', 'Control+Shift+Tab'),
            { type: 'separator' }, { role: 'minimize' }, { role: 'front' },
        ] },
        manual.help([
            { label: 'Assembly Desk Reference', click: () => manual.open('reference/assembler.html') },
            { label: 'Look Up Directive', submenu: DIRECTIVES.map(name => ({
                label: name, click: () => manual.open('reference/assembler.html#directive-' + name.slice(1)),
            })) },
            { label: 'MOSSMON Calls', click: () => manual.open('reference/mossmon-calls.html') },
        ]),
    ]);
    Menu.setApplicationMenu(menu);
    function updateMenu(s: Session) {
        for (const id of ['nextTab', 'previousTab']) menu.getMenuItemById(id)!.enabled = s.tabs > 1;
        menu.getMenuItemById('closeTab')!.label = s.root ? 'Close Tab' : 'Close Picker';
        menu.getMenuItemById('closeTab')!.enabled = !s.root || s.tabs > 0;
        for (const id of ['settings', 'build']) menu.getMenuItemById(id)!.enabled = s.manifest;
        menu.getMenuItemById('save')!.enabled = s.tabs > 0;
    }
    async function openWindow(root?: string, initial?: string, draft?: Session['draft']) {
        const existing = [...sessions.values()].find(s => s.root === root);
        if (existing) { existing.window.focus(); return; }
        const window = new BrowserWindow({ width: root ? 1120 : 540, height: root ? 760 : 460,
            show: false,
            ...(root ? {} : { titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default', resizable: false, maximizable: false, fullscreenable: false, minimizable: false }),
            title: root ? '0xM0SS Studio' : '0xM0SS Studio — Projects',
            webPreferences: { sandbox: false, preload: join(__dirname, '../preload/index.js') } });
        const id = window.webContents.id;
        const s: Session = { window, root, initial, draft, known: new Set(), manifest: false, tabs: 0, entries: new Map() };
        sessions.set(id, s);
        if (!root) picker = window;
        window.on('focus', () => updateMenu(s));
        window.on('closed', () => {
            sessions.delete(id);
            if (picker === window) {
                picker = undefined;
                if (!quitting) app.quit();
            }
            if (root && !quitting && !sessions.size) void openWindow();
            if (s.draft) rmSync(s.draft.root, { recursive: true, force: true });
        });
        window.webContents.on('will-prevent-unload', event => {
            if (dialog.showMessageBoxSync(window, { message: 'Discard unsaved changes and close this window?',
                buttons: ['Keep editing', 'Discard'], defaultId: 0, cancelId: 0 }) === 1) event.preventDefault();
            else quitting = false;
        });
        updateMenu(s);
        try {
            await window.loadFile(join(__dirname, '../renderer', root ? 'editor.html' : 'picker.html'));
        } catch (error) {
            if (!window.isDestroyed()) window.destroy();
            throw error;
        }
        if (window.isDestroyed() || quitting) return;
        window.show();
        if (root && picker) {
            const previous = picker;
            picker = undefined;
            previous.close();
        }
    }
    const handle = (name: string, fn: (s: Session, ...args: any[]) => unknown) =>
        ipcMain.handle('editor:' + name, (event, ...args) => {
            const s = sessions.get(event.sender.id);
            if (!s) throw new Error('Unknown Studio window');
            return fn(s, ...args);
        });
    async function catalog() {
        const paths = new Set(await projectTree(home));
        for (const root of external) for (const path of await projectTree(root)) paths.add(path);
        return projectNames(paths);
    }
    handle('tabs', (s, count: number) => {
        if (!s.root || !Number.isSafeInteger(count) || count < 0) return;
        s.tabs = count;
        if (s.window.isFocused()) updateMenu(s);
    });
    handle('context', async (s, area: string, path: string) => {
        const items: Electron.MenuItemConstructorOptions[] = [];
        const action = (label: string, id: string, target = path) =>
            items.push({ label, click: () => s.window.webContents.send('editor:action', id, target) });
        if (area === 'picker' && !s.root) {
            if (!(await catalog()).some(project => project.path === path)) return;
            items.push({ label: 'Open Project', click: () => { void openWindow(path); } });
        } else if (area === 'tab' && s.known.has(path)) {
            action('Close Tab', 'closeTab');
            if (s.tabs > 1) action('Close Other Tabs', 'closeOthers');
            action('Close All Tabs', 'closeAll');
        } else if (area === 'tree' && s.root && (path === s.root || s.entries.has(path))) {
            const kind = s.entries.get(path);
            if (kind === 'text') action('Open', 'select');
            if (!s.draft) action('New Source…', 'new', kind === 'folder' || path === s.root ? path : dirname(path));
        } else return;
        if (items.length) items.push({ type: 'separator' });
        items.push({ label: 'Copy Path', click: () => clipboard.writeText(path) },
            { label: process.platform === 'darwin' ? 'Reveal in Finder' : 'Reveal in File Manager',
                click: () => shell.showItemInFolder(path) });
        Menu.buildFromTemplate(items).popup({window: s.window});
    });
    handle('catalog', catalog);
    handle('project', async (_, path: string) => {
        if (!(await catalog()).some(project => project.path === path)) throw new Error('Unknown project');
        await openWindow(path);
    });
    async function folder(s: Session, title: string, create = false, defaultPath = home) {
        const result = await dialog.showOpenDialog(s.window, { title, defaultPath,
            properties: create ? ['openDirectory', 'createDirectory'] : ['openDirectory'] });
        return result.canceled ? undefined : realpath(result.filePaths[0]);
    }
    async function destination(s: Session, title: string) {
        const path = await folder(s, title, true);
        if (!path) return;
        const entries = await readdir(path);
        if (entries.includes('moss.toml')) { dialog.showErrorBox('Project already exists', path); return; }
        if (entries.length && (await dialog.showMessageBox(s.window, { type: 'warning',
            message: 'Create a project in this non-empty folder?', detail: path,
            buttons: ['Cancel', 'Create Project'], defaultId: 0, cancelId: 0 })).response !== 1) return;
        return path;
    }
    function register(path: string) {
        if (!inside(home, path)) external.add(path);
        picker?.webContents.send('catalog:changed');
    }
    handle('create', async s => {
        const path = await destination(s, 'Choose or create the project folder');
        if (path) { await seedProject(path); register(path); await openWindow(path); }
    });
    const exampleDirectory = dialogDirectory('Examples');
    async function openImported(s: Session, example: boolean) {
        const path = await folder(s, example ? 'Open Example' : 'Open Project', false,
            example ? await exampleDirectory.initial() : home);
        if (!path) return;
        const project = await importProject(home, path);
        if (example) await exampleDirectory.remember(dirname(path));
        register(project);
        await openWindow(project);
    }
    handle('folder', s => openImported(s, false));
    handle('example', s => openImported(s, true));
    handle('home', async s => {
        const path = await folder(s, 'Choose Projects Directory', true);
        if (path) { await writeFile(preferences, path); home = path; picker?.webContents.send('catalog:changed'); }
    });
    async function snapshot(s: Session) {
        const root = s.root!;
        const files = await projectFiles(root);
        for (const file of files) if (file.kind === 'text') s.known.add(file.path);
        if (s.draft && !inside(root, s.draft.file)) {
            files.push({ path: s.draft.file, name: basename(s.draft.file), kind: 'text' });
            s.known.add(s.draft.file);
        }
        s.entries = new Map(files.map(file => [file.path, file.kind]));
        s.manifest = files.some(f => f.name === 'moss.toml' && f.kind === 'text');
        if (s.window.isFocused()) updateMenu(s);
        return { root, files, temporary: !!s.draft, initial: s.initial ?? (s.manifest ? join(root,'moss.toml') : undefined), manifest: s.manifest };
    }
    handle('initial', snapshot);
    const filters = [{ name: '0xM0SS assembly', extensions: ['masm'] }];
    handle('open', async s => {
        const result = await dialog.showOpenDialog(s.window, { properties: ['openFile'], filters });
        if (result.canceled) return;
        const path = await realpath(result.filePaths[0]);
        if (!s.root || s.draft) {
            const draft = await createDraft(path);
            await openWindow(draft.root, path, draft);
            return;
        }
        s.known.add(path);
        return path;
    });
    handle('new', async (s, directory?: string) => {
        if (!s.root || s.draft) {
            const draft = await createDraft();
            await openWindow(draft.root, draft.file, draft);
            return;
        }
        const base = directory && s.entries.get(directory) === 'folder' ? directory : s.root;
        const result = await dialog.showSaveDialog(s.window, { defaultPath: join(base, 'untitled.masm'), filters });
        if (!result.filePath || result.canceled) return;
        await writeFile(result.filePath, '', { flag: 'wx' });
        const path = await realpath(result.filePath);
        s.known.add(path);
        return path;
    });
    async function checked(s: Session, path: string) {
        if (!s.known.has(path) || await realpath(path) !== path) throw new Error('Reopen this file');
        return path;
    }
    handle('closeEdited', async (s, path: string) => {
        if (!s.known.has(path)) throw new Error('Unknown file');
        const options = s.draft ? ['Cancel', 'Discard'] : ['Cancel', 'Discard', 'Save'];
        const { response } = await dialog.showMessageBox(s.window, { message: 'Close ' + basename(path) + ' with unsaved changes?',
            buttons: options, defaultId: 0, cancelId: 0 });
        return ['cancel', 'discard', 'save'][response];
    });
    handle('read', async (s, path: string) => readFile(await checked(s,path), 'utf8'));
    handle('save', async (s, path: string, text: string) => {
        if (s.draft && !inside(s.draft.root, path)) throw new Error('Save temporary sources as a project');
        await writeFile(await checked(s,path), text);
    });
    handle('promote', async (s, text: string, manifest: string) => {
        const draft = s.draft;
        if (!draft) throw new Error('Expected a temporary project');
        const dest = await destination(s, 'Save Project — choose or create the project folder');
        if (!dest) return;
        if (inside(draft.root, dest)) throw new Error('Choose a destination outside the temporary project.');
        const file = await promoteDraft(draft, dest, text, manifest);
        s.root = dest; s.initial = file; s.draft = undefined; s.known.clear();
        register(dest);
        rmSync(draft.root, { recursive: true, force: true });
        return snapshot(s);
    });
    handle('buildProject', (s, text?: string) => {
        if (!s.root || !s.manifest) throw new Error('Choose a project');
        return buildProject(s.root, parse, s.draft && text !== undefined ? { path: s.draft.file, text } : undefined);
    });
    app.on('window-all-closed', () => {}); // Picker and editor close handlers own the lifecycle.
    const index = process.argv.indexOf('--folder');
    const root = index >= 0 && process.argv[index + 1] ? await realpath(resolve(process.argv[index + 1])) : undefined;
    if (root) register(root);
    await openWindow(root);
});
