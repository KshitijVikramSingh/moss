import { createManual } from './manual';
import { dialogDirectory } from './dialog-directory';
import { openCompanion } from './companion';
import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { basename, dirname, join } from 'node:path';
import { readFile } from 'node:fs/promises';
import initializeMossConnection from './moss';
import { createMachineScreen } from './screen';

app.setName('0xM0SS');

app.whenReady().then(() => {
    app.setAboutPanelOptions({ iconPath: app.isPackaged ? join(process.resourcesPath, 'Moss.png') : undefined, applicationName: app.name, credits: 'A fantasy 16-bit computer with a monochrome screen and a square-wave beeper.' });
    let debuggerWindow: BrowserWindow | undefined;
    let terminal: BrowserWindow | undefined;
    let quitting = false;
    const manual = createManual(() => quitting);
    let instruction = '';
    let attached = false;

    let running: boolean | undefined;
    let muted: boolean | undefined;
    let devices: { drive: boolean; terminal: boolean; medium: string } | undefined;
    let labels = '';
    let terminalHistory = '';
    let receivedBytes = 0;
    let docked = false;
    async function closeMachine() {
        if (quitting) return;
        quitting = true;
        await moss.shutdown();
        display.dispose();
        app.exit(0);
    }
    const display = createMachineScreen(() => debuggerWindow, closeMachine, value => {
        docked = value;
        item('dock').checked = value;
    });
    const moss = initializeMossConnection(display.contents, (channel, payload) => {
        if (quitting) return;
        if (channel === 'snapshot:data') {
            const state = /^State:(\w+)/.exec(String(payload))?.[1];
            instruction = /^Instruction:([A-Z]+)(?: |$)/m.exec(String(payload))?.[1].toLowerCase() ?? '';
            item('instruction-help').enabled = attached && !!instruction;
            const next = state === 'Running';
            if (next !== running) {
                running = next;
                installMenu();
            }
        }
        if (channel === 'memory:data' || channel === 'snapshot:data') {
            if (attached) debuggerWindow?.webContents.send(channel, payload);
        } else if (channel === 'terminal:data') {
            const hex = String(payload);
            receivedBytes += hex.length / 2;
            terminalHistory = (terminalHistory + hex).slice(-256);
            terminal?.webContents.send('terminal:history', terminalHistory, receivedBytes);
        } else if (channel === 'vm:text') {
            const text = String(payload).trimEnd();
            if (text === 'Mute: on' || text === 'Mute: off') {
                muted = text === 'Mute: on';
                item('mute').enabled = true;
                item('mute').checked = muted;
            } else if (text.startsWith('Devices:')) {
                const [drive, uart1, ...path] = String(payload).trimEnd().slice(8).split('\t');
                const next = { drive: drive === 'connected', terminal: uart1 === 'connected', medium: path.join('\t') };
                if (!devices || devices.drive !== next.drive || devices.terminal !== next.terminal ||
                    devices.medium !== next.medium || item('drive').checked !== next.drive || item('terminal').checked !== next.terminal) {
                    devices = next;
                    installMenu();
                }
                terminal?.webContents.send('terminal:connected', next.terminal);
            } else if (/^(Drive|UART|UART 1):/.test(text)) {
                moss.write('devices\n');
                if (!/^(Drive: (connected|disconnected|inserted .*|disk ejected)|UART 1: (connected|disconnected|sent byte|file queued)|UART: image queued)$/.test(text)) {
                    void dialog.showMessageBox({ message: text });
                }
            } else if (text.startsWith('Failed to load:')) void dialog.showMessageBox({ message: text });
        }
    });

    function item(id: string) { return Menu.getApplicationMenu()!.getMenuItemById(id)!; }
    function windowFor(page: string, width: number, height: number) {
        const window = new BrowserWindow({ width, height, show: false, backgroundColor: '#141413',
            webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false } });
        void window.loadFile(join(__dirname, '../renderer/' + page + '.html'));
        return window;
    }
    function openDebugger() {
        if (debuggerWindow) { debuggerWindow.focus(); return; }
        const window = debuggerWindow = windowFor('debugger', 1050, 680);
        window.webContents.once('did-finish-load', () => {
            attached = true;
            installMenu();
            window.webContents.send('debug:symbols', labels);
            moss.write('debug_attach\n');
            window.show();
        });
        window.on('close', () => {
            if (attached && !quitting) moss.write('debug_detach\n');
            attached = false;
            if (!quitting) display.undock();
            debuggerWindow = undefined;
            if (!quitting) installMenu();
        });
    }
    function openTerminal() {
        if (terminal) { terminal.focus(); return; }
        const window = terminal = windowFor('terminal', 460, 340);
        window.setMinimumSize(340, 190);
        window.webContents.once('did-finish-load', () => {
            window.webContents.send('terminal:history', terminalHistory, receivedBytes);
            window.webContents.send('terminal:connected', devices?.terminal ?? false);
            window.show();
        });
        window.on('closed', () => { terminal = undefined; });
    }
    ipcMain.on('keyboard:keypress', (event, data) => {
        if (event.sender === display.contents && /^[0-9a-f]{2}$/i.test(data.byte)) moss.write('keyboard_send ' + data.byte + '\n');
    });
    ipcMain.handle('terminal:send', (event, byte: string) => {
        if (event.sender !== terminal?.webContents || !devices?.terminal || typeof byte !== 'string' || !/^[0-9a-f]{2}$/i.test(byte)) return false;
        moss.write('terminal_send ' + byte + '\n');
        return true;
    });
    async function symbols(image?: string) {
        labels = image ? await readFile(image + '.sym', 'utf8').catch(() => '') : '';
        debuggerWindow?.webContents.send('debug:symbols', labels);
    }
    const diskDirectory = dialogDirectory('Disks');
    async function fileCommand(command: string, title: string, extensions?: string[]) {
        const { canceled, filePaths } = await dialog.showOpenDialog({ title, defaultPath: command === 'drive_insert' ? await diskDirectory.initial() : undefined, properties: ['openFile'],
            filters: extensions && [{ name: title, extensions }] });
        if (canceled) return;
        const path = filePaths[0];
        if (/[\r\n]/.test(path)) { await dialog.showMessageBox({ message: 'Choose a filename without line breaks.' }); return; }
        if (command === 'drive_insert') await diskDirectory.remember(dirname(path));
        if (command === 'load') {
            if (!attached) return;
            await symbols(path);
            moss.write('stop\nload ' + path + '\ninspect\nframe\n');
        } else moss.write(command + ' ' + path + '\n');
    }
    function debugCommand(action: string) {
        switch (action) {
            case 'pause': if (running === true) moss.write('stop\n'); break;
            case 'resume': if (running === false) moss.write('run\n'); break;
            case 'step': if (attached && running === false) moss.write('tick\n'); break;
            case 'capture':
                if (running !== true) return;
                if (attached) moss.write('inspect\n');
                else openDebugger();
                break;
        }
    }
    ipcMain.on('debug:command', (event, action: string) => {
        if (attached && event.sender === debuggerWindow?.webContents) debugCommand(action);
    });
    function resetMachine(resume: boolean) {
        moss.write(resume ? 'reset\nrun\n' : 'reset\n');
        void symbols(process.env.MOSS_ROM);
    }
    function installMenu() {
        Menu.setApplicationMenu(Menu.buildFromTemplate([
            ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
            { label: 'File', submenu: [
                { label: 'Load Image into RAM…', enabled: attached, click: () => fileCommand('load', 'Load image into RAM', ['moss']) },
                { label: 'Open 0xM0SS Studio', click: openCompanion('0xM0SS Studio') },
                { type: 'separator' }, { role: 'close' },
            ] }, { role: 'editMenu' },
            { label: 'Machine', submenu: [
                { id: 'pause', label: 'Pause', accelerator: running ? 'CmdOrCtrl+Enter' : undefined, enabled: running === true, click: () => debugCommand('pause') },
                { id: 'resume', label: 'Resume', accelerator: running === false ? 'CmdOrCtrl+Enter' : undefined, enabled: running === false, click: () => debugCommand('resume') },
                { type: 'separator' },
                { label: 'Reset', accelerator: 'CmdOrCtrl+R', click: () => resetMachine(true) },
                { label: 'Reset and Pause', accelerator: 'CmdOrCtrl+Shift+R', click: () => resetMachine(false) },
                { type: 'separator' },
                { id: 'mute', label: 'Mute', accelerator: 'CmdOrCtrl+Shift+M', type: 'checkbox', enabled: muted !== undefined, checked: muted,
                    click: toggle => moss.write(toggle.checked ? 'mute on\n' : 'mute off\n') },
                { type: 'separator' },
                { label: 'Open Debugger…', accelerator: 'CmdOrCtrl+D', click: openDebugger },
                { id: 'capture', label: 'Capture Snapshot', accelerator: running ? 'CmdOrCtrl+.' : undefined, enabled: running === true, click: () => debugCommand('capture') },
                { id: 'step', label: 'Step Instruction', accelerator: running === false ? 'CmdOrCtrl+.' : undefined, enabled: attached && running === false, click: () => debugCommand('step') },
            ] },
            { label: 'Devices', submenu: [
                { label: 'UART 0', submenu: [
                    { id: 'no-drive', label: 'None', type: 'radio', enabled: !!devices, checked: !devices?.drive, click: () => moss.write('drive_disconnect\n') },
                    { id: 'drive', label: 'Serial Disk Drive', type: 'radio', enabled: !!devices, checked: devices?.drive, click: () => moss.write('drive_connect\n') },
                    { type: 'separator' },
                    { label: 'Drive', submenu: [
                        { id: 'medium', label: devices?.medium ? basename(devices.medium) : 'No disk', enabled: false },
                        { label: 'Insert Disk…', accelerator: 'CmdOrCtrl+O', enabled: !!devices?.drive, click: () => fileCommand('drive_insert', 'Insert disk', ['mdsk', 'dsk']) },
                        { id: 'eject', label: 'Eject Disk', enabled: !!devices?.drive && !!devices.medium, click: () => moss.write('drive_eject\n') },
                    ] },
                ] },
                { label: 'UART 1', submenu: [
                    { id: 'no-terminal', label: 'None', type: 'radio', enabled: !!devices, checked: !devices?.terminal, click: () => moss.write('terminal_disconnect\n') },
                    { id: 'terminal', label: 'Terminal', type: 'radio', enabled: !!devices, checked: devices?.terminal, click: () => moss.write('terminal_connect\n') },
                    { type: 'separator' },
                    { label: 'Terminal controls', submenu: [
                        { label: 'Open Terminal…', enabled: !!devices?.terminal, click: openTerminal },
                        { label: 'Send File as Bytes…', enabled: !!devices?.terminal, click: () => fileCommand('terminal_file', 'Send file as bytes') },
                    ] },
                ] },
            ] },
            { label: 'Window', role: 'window', submenu: [
                { label: 'Release Keyboard Focus', accelerator: 'CmdOrCtrl+Escape', click: () => display.contents.send('screen:release-keyboard') },
                { id: 'dock', label: 'Dock Screen in Debugger', accelerator: 'CmdOrCtrl+Shift+D', type: 'checkbox', enabled: attached, checked: docked, click: () => display.toggleDock() },
                { role: 'minimize' }, { role: 'front' },
            ] },
            manual.help([
                { label: 'MOSSMON Commands', click: () => manual.open('reference/monitor.html') },
                { label: 'Memory Map', click: () => manual.open('reference/memory-map.html') },
                { id: 'instruction-help', label: 'Look Up Instruction', enabled: attached && !!instruction,
                    click: () => manual.open('reference/isa.html#op-' + instruction) },
            ]),
        ]));
    }
    installMenu();
    display.contents.once('did-finish-load', () => {
        void symbols(process.env.MOSS_ROM || process.env.MOSS_IMAGE);
        moss.write('mute\ndevices\nsnapshot\nframe\n');
    });
    app.on('before-quit', event => {
        event.preventDefault();
        void closeMachine();
    });
    app.on('window-all-closed', closeMachine);
    void moss.closed.then(closeMachine);
});
