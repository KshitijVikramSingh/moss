let pc = 0;
export function observePC(address: string) { pc = parseInt(address, 16); }
let captured: Uint8Array | undefined;
let selected = 0;
const hex = (n: number, width: number) => n.toString(16).toUpperCase().padStart(width, '0');

export function follow(address: string) {
    selected = parseInt(address, 16);
    render();

}
function render() {
    if (!captured) return;
    const body = document.querySelector<HTMLTableSectionElement>('#memdump-body')!;
    const rows = document.createDocumentFragment();
    let blankStart = 0;
    let blankRows = 0;
    function flushBlank() {
        if (!blankRows) return;
        const row = document.createElement('tr');
        const gap = row.insertCell();
        gap.colSpan = 18;
        gap.className = 'ellipsis';
        gap.textContent = hex(blankStart, 4) + '–' + hex(blankStart + blankRows * 16 - 1, 4) + '  ·  00';
        rows.append(row);
        blankRows = 0;
    }
    for (let addr = 0; addr < captured.length; addr += 16) {
        const bytes = captured.subarray(addr, addr + 16);
        if ((selected & 0xfff0) !== addr && bytes.every(byte => byte === 0)) {
            if (!blankRows) blankStart = addr;
            blankRows++;
            continue;
        }
        flushBlank();
        const row = document.createElement('tr');
        const location = row.insertCell();
        location.className = 'addr';
        location.textContent = hex(addr, 4);
        let ascii = '';
        bytes.forEach((byte, offset) => {
            const cell = row.insertCell();
            cell.textContent = hex(byte, 2);
            cell.className = addr + offset === selected ? 'selected-byte' : byte ? 'nonzero' : 'zero';
            ascii += byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '.';
        });
        const text = row.insertCell();
        text.className = 'ascii';
        text.textContent = ascii;
        rows.append(row);
    }
    flushBlank();
    body.replaceChildren(rows);
    body.querySelector('.selected-byte')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
window.electron.ipcRenderer.on('memory:data', (_event, bytes: Uint8Array) => {
    captured = bytes;
    selected = pc;
    render();
});
