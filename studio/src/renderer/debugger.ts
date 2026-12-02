const screenSlot = document.getElementById('screen-slot')!;
function reportBounds() {
    if (screenSlot.hidden) return;
    const { x, y, width, height } = screenSlot.getBoundingClientRect();
    window.electron.ipcRenderer.send('screen:bounds', { x, y, width, height });
}
new ResizeObserver(reportBounds).observe(screenSlot);
window.addEventListener('resize', reportBounds);
window.electron.ipcRenderer.on('screen:docked', (_event, docked: boolean) => {
    screenSlot.hidden = !docked;
    reportBounds();
});
window.electron.ipcRenderer.send('screen:layout');
