const ipc = window.electron.ipcRenderer;
const form = document.querySelector('form')!;
const field = document.querySelector('input')!;
const send = form.querySelector('button')!;
const state = document.getElementById('state')!;
const history = document.getElementById('history')!;
const received = document.getElementById('received')!;
const rows = new Map<number, HTMLElement>();
let connected = false;
let sending = false;

function controls() {
    field.disabled = !connected;
    send.disabled = !connected || sending || !field.value;
}
field.oninput = () => { field.setCustomValidity(''); controls(); };
form.onsubmit = async event => {
    event.preventDefault();
    if (!connected || sending) return;
    const value = field.value;
    if (!/^[0-9a-f]{2}$/i.test(value)) {
        field.setCustomValidity('Enter two hex digits, 00–FF.');
        field.reportValidity();
        return;
    }
    sending = true;
    controls();
    try {
        if (await ipc.invoke('terminal:send', value)) {
            if (field.value === value) field.value = '';
            if (connected) state.textContent = 'Sent ' + value.toUpperCase();
        } else state.textContent = 'Disconnected';
    } catch { state.textContent = 'Send failed'; }
    finally {
        sending = false;
        controls();
        if (connected) field.focus();
    }
};
ipc.on('terminal:connected', (_, next: boolean) => {
    if (next !== connected || !next) state.textContent = next ? '' : 'Disconnected';
    const focus = next && !connected && document.activeElement === document.body;
    connected = next;
    controls();
    if (focus) field.focus();
});
ipc.on('terminal:history', (_, hex: string, total: number) => {
    const atEnd = history.scrollTop + history.clientHeight >= history.scrollHeight - 2;
    const bytes = hex.toUpperCase().match(/../g) ?? [];
    const first = total - bytes.length;
    document.getElementById('empty-history')!.hidden = !!bytes.length;
    document.getElementById('count')!.textContent = !total ? '' : total > bytes.length
        ? 'Latest ' + bytes.length + ' of ' + total : String(total);
    for (const [offset, row] of rows) {
        if (offset + 8 <= first) { row.remove(); rows.delete(offset); }
    }
    for (let offset = first - first % 8; offset < total; offset += 8) {
        let row = rows.get(offset);
        if (!row) {
            row = document.createElement('div');
            row.className = 'byte-row';
            row.append(document.createElement('code'), document.createElement('samp'));
            received.append(row);
            rows.set(offset, row);
        }
        const start = Math.max(0, offset - first);
        const chunk = bytes.slice(start, offset + 8 - first);
        const skipped = Math.max(0, first - offset);
        const hexLine = '   '.repeat(skipped) + chunk.join(' ');
        const ascii = ' '.repeat(skipped) + chunk.map(pair => {
            const byte = parseInt(pair, 16);
            return byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '·';
        }).join('');
        if (row.firstChild!.textContent !== hexLine) row.firstChild!.textContent = hexLine;
        if (row.lastChild!.textContent !== ascii) row.lastChild!.textContent = ascii;
    }
    if (atEnd) history.scrollTop = history.scrollHeight;
});
export {};
