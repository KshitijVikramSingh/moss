import { BaseWindow, BrowserWindow, WebContentsView, ipcMain } from 'electron';
import { join } from 'node:path';

export function createMachineScreen(getDebugger: () => BrowserWindow | undefined, quit: () => void, onLayout: (docked: boolean) => void) {
    const view = new WebContentsView({
        webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false },
    });
    const contents = view.webContents;
    let detached: BaseWindow | null = null;
    let closing = false;

    function notifyLayout() {
        onLayout(detached === null);
        getDebugger()?.webContents.send('screen:docked', detached === null);
    }

    function detach() {
        const window = new BaseWindow({
            title: '0xM0SS Screen', width: 520, height: 520, useContentSize: true,
            titleBarStyle: process.platform === 'darwin' ? 'customButtonsOnHover' : 'default',
            backgroundColor: '#141413', show: false,
        });
        detached = window;
        window.contentView.addChildView(view);
        function resize() {
            const [width, height] = window.getContentSize();
            view.setBounds({ x: 0, y: 0, width, height });
        }
        resize();
        window.on('resize', resize);
        window.on('enter-full-screen', resize);
        window.on('leave-full-screen', resize);
        window.on('close', event => {
            if (window !== detached) return; // Docking has already moved the view.
            if (!closing) {
                event.preventDefault();
                quit();
                return;
            }
            window.contentView.removeChildView(view);
            detached = null;
        });
        window.show();
    }

    ipcMain.on('screen:layout', event => {
        if (event.sender === getDebugger()?.webContents) notifyLayout();
    });
    ipcMain.on('screen:bounds', (event, rect: Electron.Rectangle) => {
        if (event.sender !== getDebugger()?.webContents || detached) return;
        view.setBounds({
            x: Math.round(rect.x), y: Math.round(rect.y),
            width: Math.round(rect.width), height: Math.round(rect.height),
        });
    });
    detach();
    void contents.loadFile(join(__dirname, '../renderer/screen.html'));
    return {
        contents,
        toggleDock() {
            if (!getDebugger()?.isVisible()) return;
            if (detached) {
                const window = detached;
                detached = null;
                window.contentView.removeChildView(view);
                view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
                getDebugger()!.contentView.addChildView(view);
                window.close();
                notifyLayout();
            }
            else { detach(); notifyLayout(); }
        },
        undock() {
            if (!detached) detach();
        },
        dispose() {
            if (closing) return;
            closing = true;
            detached?.close();
            if (!contents.isDestroyed()) contents.close();
        },
    };
}
