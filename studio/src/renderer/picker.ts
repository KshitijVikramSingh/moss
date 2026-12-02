import { icon } from './studio-icons';
const ipc = window.electron.ipcRenderer;
const list = document.getElementById('list')!;
const status = document.getElementById('status')!;
async function refresh() {
    try {
        const projects: {path: string; name: string}[] = await ipc.invoke('editor:catalog');
        list.replaceChildren(...projects.map(project => {
            const item = document.createElement('button');
            const label = document.createElement('span');
            label.className = 'label';
            label.textContent = project.name;
            item.title = project.path;
            item.append(icon('project'), label);
            item.oncontextmenu = event => {
                event.preventDefault();
                void ipc.invoke('editor:context', 'picker', project.path).catch(error => { status.textContent = String(error); });
            };
            item.onclick = () => void run('project', project.path);
            return item;
        }));
        if (!projects.length) list.textContent = 'No projects in this directory.';
    } catch (error) { status.textContent = String(error); }
}
let busy = false;
async function run(action: string, path?: string) {
    if (action === 'closeTab') { window.close(); return; }
    if (busy) return;
    busy = true;
    try { status.textContent = ''; await ipc.invoke('editor:' + action, path); }
    catch (error) { status.textContent = String(error); }
    finally { busy = false; }
}
document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button => {
    button.prepend(icon(button.dataset.action === 'create' ? 'newFolder' : ['folder', 'example'].includes(button.dataset.action!) ? 'openFolder' : button.dataset.action === 'home' ? 'rootFolder' : 'openFile'));
    button.onclick = () => void run(button.dataset.action!);
});
ipc.on('editor:action', (_, action) => void run(action));
ipc.on('catalog:changed', () => void refresh());
void refresh();
export {};
