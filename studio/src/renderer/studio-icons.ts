import 'monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css';

// Glyphs from Monaco's bundled Codicon font, shared with the lightweight picker.
const glyphs = {
    file: 0xea7b, code: 0xeae9, binary: 0xeae8, settings: 0xeb51, symbols: 0xea93,
    folder: 0xea83, project: 0xeb9c, openFolder: 0xeaf7, newFolder: 0xea80,
    rootFolder: 0xeb46, pause: 0xead1, resume: 0xeacf, capture: 0xeada, step: 0xead4,
    openFile: 0xea94, chevron: 0xeab6, close: 0xea76,
};
export function icon(name: keyof typeof glyphs) {
    const span = document.createElement('span');
    span.className = 'studio-icon icon-' + name;
    span.setAttribute('aria-hidden', 'true');
    span.textContent = String.fromCodePoint(glyphs[name]);
    return span;
}
export function fileIcon(path: string) {
    const suffix = path.split('.').pop()?.toLowerCase();
    switch (suffix) {
        case 'masm': return icon('code');
        case 'toml': return icon('settings');
        case 'sym': return icon('symbols');
        case 'mdsk': case 'moss': return icon('binary');
        default: return icon('file');
    }
}
