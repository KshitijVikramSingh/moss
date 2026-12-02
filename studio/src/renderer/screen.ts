import initFrameRenderer from './webgl';

const canvas = document.querySelector('canvas')!;
const { updateFrame } = initFrameRenderer(canvas, 4);
window.electron.ipcRenderer.on('frame:rgba', (_event, frame) => updateFrame(frame));
canvas.addEventListener('click', () => canvas.focus());

// Positional codes follow the USB keyboard usage numbers for ordinary keys.
// Moss reserves 70/71 for Shift, bit 7 for releases, and FF for all keys up.
const keys: Record<string, number> = {
    Enter: 40, Escape: 41, Backspace: 42, Tab: 43, Space: 44,
    Minus: 45, Equal: 46, BracketLeft: 47, BracketRight: 48, Backslash: 49,
    Semicolon: 51, Quote: 52, Backquote: 53, Comma: 54, Period: 55, Slash: 56,
    CapsLock: 57, Insert: 73, Home: 74, PageUp: 75, Delete: 76, End: 77,
    PageDown: 78, ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82,
    ShiftLeft: 0x70, ShiftRight: 0x71,
};
for (let i = 0; i < 26; i++) keys['Key' + String.fromCharCode(65 + i)] = 4 + i;
for (let i = 0; i < 10; i++) keys['Digit' + ((i + 1) % 10)] = 30 + i;
for (let i = 0; i < 12; i++) keys['F' + (i + 1)] = 58 + i;

window.electron.ipcRenderer.on('screen:release-keyboard', () => canvas.blur());

const held = new Set<number>();
function send(byte: number) {
    window.electron.ipcRenderer.send('keyboard:keypress', { byte: byte.toString(16).padStart(2, '0') });
}
function releaseAll() {
    if (held.size) send(0xff);
    held.clear();
}
canvas.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = keys[event.code];
    if (key === undefined) return;
    event.preventDefault();
    if (event.repeat || held.has(key)) return;
    held.add(key);
    send(key);
});
window.addEventListener('keyup', event => {
    const key = keys[event.code];
    if (held.delete(key)) send(key | 0x80);
});
canvas.addEventListener('blur', releaseAll);
window.addEventListener('blur', releaseAll);
