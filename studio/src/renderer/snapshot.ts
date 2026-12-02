import { icon } from './studio-icons';
import { follow, observePC } from './memdump';
const ipc = window.electron.ipcRenderer;
const labels = new Map<string, string>();
ipc.on('debug:symbols', (_event, text: string) => {
    labels.clear();
    for (const line of text.trim().split('\n')) {
        const [address, label] = line.split(' ');
        if (label) labels.set(label, address.toUpperCase());
    }
});

const execution = document.querySelector<HTMLButtonElement>('#execution')!;
const inspect = document.querySelector<HTMLButtonElement>('#inspect')!;
function control(button: HTMLButtonElement, action: 'pause' | 'resume' | 'capture' | 'step', label: string) {
    if (button.dataset.action === action) return;
    button.dataset.action = action;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.replaceChildren(icon(action));
    button.onclick = () => ipc.send('debug:command', action);
}
control(execution, 'pause', 'Pause');
control(inspect, 'capture', 'Capture Snapshot');

let state = 'Attaching';
let capturedAt = '';
function updateTitle() {
    document.title = ['0xM0SS Debugger', state, capturedAt].filter(Boolean).join(' — ');
}
ipc.on('memory:data', () => {
    capturedAt = 'Snapshot ' + new Date().toLocaleTimeString();
    updateTitle();
});

ipc.on('snapshot:data', (_event, text: string) => {
    const fields = Object.fromEntries(text.trim().split('\n').map(line => line.split(':')));
    const label = Array.from(labels).find(([, address]) => address === fields.PC)?.[0];
    state = fields.State === 'Breakpoint' ? 'Paused at breakpoint' :
        ['Stepped', 'Reset'].includes(fields.State) ? 'Paused' : fields.State;
    const running = fields.State === 'Running';
    control(execution, running ? 'pause' : 'resume', running ? 'Pause' : 'Resume');
    control(inspect, running ? 'capture' : 'step', running ? 'Capture Snapshot' : 'Step Instruction');
    execution.disabled = inspect.disabled = false;
    updateTitle();
    document.getElementById('pc')!.textContent = fields.PC;
    document.getElementById('pc')!.title = label || '';
    document.getElementById('instruction')!.textContent = fields.Instruction;
    document.getElementById('bytes')!.textContent = fields.Bytes || '';
    observePC(fields.PC);
    const body = document.querySelector('#snapshot-body')!;
    body.replaceChildren();
    for (let group = 0; group < 16; group += 4) {
        const row = document.createElement('tr');
        for (let i = group; i < group + 4; i++) {
            const header = document.createElement('th');
            header.textContent = 'R' + i;
            row.append(header);
            const value = document.createElement('button');
            value.textContent = fields['R' + i];
            value.title = 'Inspect memory at ' + value.textContent;
            value.onclick = () => follow(fields['R' + i]);
            row.insertCell().append(value);
        }
        body.append(row);
    }
});
