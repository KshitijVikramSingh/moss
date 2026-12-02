import { fileIcon, icon } from './studio-icons';

import * as monaco from 'monaco-editor';
import './moss.syntax';

monaco.languages.register({ id: 'moss-toml' });
monaco.languages.setMonarchTokensProvider('moss-toml', { tokenizer: { root: [
    [/#.*$/, 'comment'], [/^\s*\[[\w.-]+\]/, 'keyword'], [/[\w-]+(?=\s*=)/, 'variable'],
    [/"(?:\\.|[^"\\])*"|'[^']*'/, 'string'], [/[=,\[\]]/, 'delimiter'],
] } });

const container = document.getElementById('editor')!;

const editor = monaco.editor.create(container, {
	model: null,
	language: 'moss',
	theme: 'abandoned-plasma-industry',
	fontFamily: getComputedStyle(container).fontFamily,
	fontWeight: '400',
	fontSize: parseFloat(getComputedStyle(container).fontSize),
	letterSpacing: 0,
	lineHeight: 19,
	scrollBeyondLastLine: false,
	scrollbar: {
		verticalScrollbarSize: 10,
		horizontalScrollbarSize: 10,
		verticalSliderSize: 6,
		horizontalSliderSize: 6,
		alwaysConsumeMouseWheel: false,
	},
	minimap: {
		enabled: true,
		side: 'right',
		showSlider: 'mouseover',
		size: 'proportional',
		scale: 1,
	},
	overviewRulerLanes: 2,
	overviewRulerBorder: false,
	automaticLayout: true,
});

void document.fonts.load('13px "Commit Mono"').then(() => monaco.editor.remeasureFonts());

const ipc = window.electron.ipcRenderer;
const status = document.querySelector<HTMLOutputElement>('#status')!;
const notice = document.getElementById('notice')!;
const dismiss = document.getElementById('dismiss')!;
let noticeTimer: number | undefined;
function hideNotice() {
    window.clearTimeout(noticeTimer);
    notice.hidden = true;
    status.textContent = '';
}
function notify(message: string, error = false) {
    hideNotice();
    status.textContent = message;
    notice.hidden = false;
    if (!error) noticeTimer = window.setTimeout(hideNotice, 3500);
}
dismiss.append(icon('close'));
dismiss.onclick = hideNotice;
let reportedTabs = -1;
interface DocumentTab {
    model: monaco.editor.ITextModel;
    saved: number;
    tab: HTMLElement;
    select: HTMLButtonElement;
    label: HTMLElement;
    view: monaco.editor.ICodeEditorViewState | null;
}
const documents = new Map<string, DocumentTab>();
const treeItems = new Map<string, HTMLButtonElement>();
document.getElementById('project-heading')!.prepend(icon('project'));
let active = '';
interface Folder {
    root: string; manifest: boolean; temporary: boolean; initial?: string;
    files: {path: string; name: string; kind: string}[];
}
let folder: Folder;
let members = new Set<string>();
let root = '';
let busy = false;

function name(path: string) {
    return root && path.startsWith(root + '/') ? path.slice(root.length + 1) : path;
}
function update() {
    for (const [path, doc] of documents) {
        const leaf = path.split('/').pop()!;
        const duplicate = [...documents.keys()].some(other => other !== path && other.endsWith('/' + leaf));
        doc.label.textContent = duplicate ? name(path) : leaf;
        const dirty = doc.saved !== doc.model.getAlternativeVersionId();
        doc.tab.classList.toggle('current', path === active);
        doc.tab.classList.toggle('dirty', dirty);
        doc.select.setAttribute('aria-pressed', String(path === active));
        doc.select.setAttribute('aria-label', name(path) + (dirty ? ', unsaved changes' : ''));
    }
    container.hidden = !active;
    document.getElementById('tabs')!.hidden = !active;
    if (reportedTabs !== documents.size) {
        reportedTabs = documents.size;
        void ipc.invoke('editor:tabs', reportedTabs);
    }
    document.title = [active && (folder?.temporary ? active.split('/').pop() : name(active)), folder?.temporary && 'Temporary Project', '0xM0SS Studio'].filter(Boolean).join(' — ');
}
async function open(path: string) {
    let doc = documents.get(path);
    if (!doc) {
        const source = await ipc.invoke('editor:read', path);
        const model = monaco.editor.createModel(source, path.endsWith('.toml') ? 'moss-toml' : path.endsWith('.masm') ? 'moss' : 'plaintext', monaco.Uri.file(path));
        const tab = document.createElement('div');
        tab.className = 'tab';
        tab.dataset.path = path;
        const select = document.createElement('button');
        select.className = 'tab-select';
        select.title = path;
        select.onclick = () => void perform('select', path);
        const label = document.createElement('span');
        label.className = 'label';
        select.append(fileIcon(path), label);
        const close = document.createElement('button');
        close.className = 'tab-close';
        close.title = 'Close ' + name(path);
        close.setAttribute('aria-label', close.title);
        close.append(icon('close'));
        close.onclick = () => void perform('closeTab', path);
        tab.onauxclick = event => {
            if (event.button === 1) { event.preventDefault(); void perform('closeTab', path); }
        };
        tab.append(select, close);
        document.getElementById('tabs')!.append(tab);
        doc = { model, saved: model.getAlternativeVersionId(), tab, select, label, view: null };
        documents.set(path, doc);
        model.onDidChangeContent(() => {
            const dirty = doc!.saved !== model.getAlternativeVersionId();
            if (doc!.tab.classList.contains('dirty') !== dirty) update();
        });
    }
    const previous = documents.get(active);
    if (previous && previous !== doc) previous.view = editor.saveViewState();
    treeItems.get(active)?.removeAttribute('aria-current');
    active = path;
    container.hidden = false;
    document.getElementById('tabs')!.hidden = false;
    if (editor.getModel() !== doc.model) {
        editor.setModel(doc.model);
        if (doc.view) editor.restoreViewState(doc.view);
    }
    const row = treeItems.get(path);
    if (row) {
        row.setAttribute('aria-current', 'true');
        for (let branch = row.closest('details'); branch; branch = branch.parentElement?.closest('details') ?? null)
            branch.open = true;
        row.scrollIntoView({ block: 'nearest' });
    }
    doc.tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    editor.focus();
}
function showTree(next: Folder) {
    folder = next;
    root = next.root;
    members = new Set(next.files.filter(f => f.kind === 'text').map(f => f.path));
    document.getElementById('root')!.textContent = next.temporary ? 'Temporary Project' : root.split('/').pop()!;
    const tree = document.getElementById('files')!;
    const expanded = new Set(Array.from(tree.querySelectorAll('details[open]'), el => (el as HTMLElement).dataset.path));
    tree.replaceChildren();
    treeItems.clear();
    const parents = new Map<string, HTMLElement>([['', tree]]);
    for (const file of next.files) {
        const parts = file.name.split('/');
        const label = parts.pop()!;
        const text = document.createElement('span');
        text.className = 'label';
        text.textContent = label;
        const parent = parents.get(parts.join('/'))!;
        if (file.kind === 'folder') {
            const branch = document.createElement('details');
            const title = document.createElement('summary');
            title.dataset.path = file.path;
            title.style.setProperty('--depth', String(parts.length));
            title.append(icon('chevron'), icon('folder'), text);
            branch.dataset.path = file.path;
            branch.open = expanded.has(file.path);
            branch.append(title);
            parent.append(branch);
            parents.set(file.name, branch);
        } else {
            const item = document.createElement('button');
            item.style.setProperty('--depth', String(parts.length));
            item.append(fileIcon(file.path), text);
            if (file.path === active) item.setAttribute('aria-current', 'true');
            treeItems.set(file.path, item);
            item.title = file.name;
            item.dataset.path = file.path;
            item.setAttribute('aria-disabled', String(file.kind === 'asset'));
            if (file.kind === 'asset') item.tabIndex = -1;
            if (file.kind === 'text') item.onclick = () => void perform('select', file.path);
            parent.append(item);
        }
    }
}
async function closeTab(path: string) {
    const doc = documents.get(path);
    if (!doc) return false;
    if (doc.saved !== doc.model.getAlternativeVersionId()) {
        const version = doc.model.getAlternativeVersionId();
        const choice = await ipc.invoke('editor:closeEdited', path);
        if (choice === 'cancel' || version !== doc.model.getAlternativeVersionId()) return false;
        if (choice === 'save') await ipc.invoke('editor:save', path, doc.model.getValue());
        if (version !== doc.model.getAlternativeVersionId()) return false;
        doc.saved = version;
    }
    if (documents.size === 1) {
        editor.setModel(null);
        treeItems.get(path)?.removeAttribute('aria-current');
        active = '';
    }
    const paths = [...documents.keys()];
    if (active === path) {
        const index = paths.indexOf(path);
        await open(paths[index + 1] ?? paths[index - 1]);
    }
    documents.delete(path);
    doc.tab.remove();
    doc.model.dispose();
    return true;
}
async function draftText() {
    const source = folder.initial!;
    return documents.get(source)?.model.getValue() ?? await ipc.invoke('editor:read', source);
}
async function perform(action: string, path?: string) {
    if (busy) return;
    busy = true;
    const promoting = action === 'save' && folder?.temporary;
    if (promoting) editor.updateOptions({ readOnly: true });
    try {
        if (action === 'initial') {
            showTree(await ipc.invoke('editor:initial'));
            if (folder.initial) await open(folder.initial);
        } else if (action === 'closeTab') {
            await closeTab(path ?? active);
        } else if (action === 'closeOthers' || action === 'closeAll') {
            for (const openPath of [...documents.keys()]) {
                if (action === 'closeOthers' && openPath === path) continue;
                if (!await closeTab(openPath)) break;
            }
        } else if (action === 'nextTab' || action === 'previousTab') {
            const paths = [...documents.keys()];
            if (paths.length) await open(paths[(paths.indexOf(active) + (action === 'nextTab' ? 1 : -1) + paths.length) % paths.length]);
        } else if (action === 'settings') {
            if (folder.manifest) await open(root + '/moss.toml');
        } else if (action === 'select' && path) {
            await open(path);
        } else if (action === 'open' || action === 'new') {
            const selected = await ipc.invoke('editor:' + action, path);
            if (selected) {
                showTree(await ipc.invoke('editor:initial'));
                await open(selected);
            }
        } else if (promoting) {
            const source = await draftText();
            const settings = root + '/moss.toml';
            const manifest = documents.get(settings)?.model.getValue() ?? await ipc.invoke('editor:read', settings);
            for (const [file, doc] of documents) {
                if (file !== folder.initial && file !== settings && doc.saved !== doc.model.getAlternativeVersionId())
                    await ipc.invoke('editor:save', file, doc.model.getValue());
            }
            const promoted = await ipc.invoke('editor:promote', source, manifest);
            if (!promoted) return;
            editor.setModel(null);
            for (const doc of documents.values()) { doc.tab.remove(); doc.model.dispose(); }
            documents.clear();
            showTree(promoted);
            await open(folder.initial!);
            notify('Saved project in ' + root);
        } else if (action === 'save' && active) {
            const doc = documents.get(active)!;
            const version = doc.model.getAlternativeVersionId();
            await ipc.invoke('editor:save', active, doc.model.getValue());
            doc.saved = version;
            notify('Saved ' + name(active));
        } else if (action === 'build' && folder.manifest) {
            for (const [file, doc] of documents) {
                const version = doc.model.getAlternativeVersionId();
                if (!members.has(file) || doc.saved === version) continue;
                if (folder.temporary && !file.startsWith(root + '/')) continue;
                await ipc.invoke('editor:save', file, doc.model.getValue());
                if (!folder.temporary) doc.saved = version;
            }
            const paths = await ipc.invoke('editor:buildProject', folder.temporary ? await draftText() : undefined);
            showTree(await ipc.invoke('editor:initial'));
            notify('Built ' + paths.join(', '));
        } else if (['create','folder','example','home'].includes(action)) {
            await ipc.invoke('editor:' + action, path);
        }
    } catch (error) {
        notify(String(error), true);
    } finally {
        if (promoting) editor.updateOptions({ readOnly: false });
        busy = false;
        update();
    }
}
document.getElementById('files')!.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const row = event.target as HTMLElement;
    const rows = Array.from(document.querySelectorAll<HTMLElement>('#files summary, #files button:not([aria-disabled=true])'))
        .filter(item => item.getClientRects().length);
    const index = rows.indexOf(row);
    if (index < 0) return;
    event.preventDefault();
    const branch = row.closest('details');
    if (event.key === 'ArrowLeft') {
        if (row.tagName === 'SUMMARY' && branch?.open) branch.open = false;
        else (row.tagName === 'SUMMARY' ? branch?.parentElement?.closest('details') : branch)?.querySelector('summary')?.focus();
    } else if (event.key === 'ArrowRight') {
        if (branch && row.tagName === 'SUMMARY') {
            if (branch.open) rows[index + 1]?.focus();
            else branch.open = true;
        }
    } else {
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 :
            index + (event.key === 'ArrowDown' ? 1 : -1);
        rows[next]?.focus();
    }
});
document.addEventListener('contextmenu', event => {
    const element = event.target as HTMLElement;
    const tab = element.closest<HTMLElement>('.tab');
    const aside = element.closest('aside');
    if (!tab && !aside) return;
    event.preventDefault();
    const path = tab?.dataset.path ?? element.closest<HTMLElement>('[data-path]')?.dataset.path ?? root;
    void ipc.invoke('editor:context', tab ? 'tab' : 'tree', path).catch(error => notify(String(error), true));
});
ipc.on('editor:action', (_event, action, path) => void perform(action, path));
window.onbeforeunload = event => {
    if (Array.from(documents.values()).some(doc => doc.model.getAlternativeVersionId() !== doc.saved)) event.returnValue = false;
};
void perform('initial');
