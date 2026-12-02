import { defineConfig, externalizeDepsPlugin } from 'electron-vite';

export default defineConfig({
	main: {
		build: {
			rollupOptions: {
				input: { studio: 'src/main/studio.ts', machine: 'src/main/machine.ts' },
			},
		},
		plugins: [externalizeDepsPlugin()],
	},
	preload: {
		plugins: [externalizeDepsPlugin()],
	},
	renderer: {
		base: './',
		build: {
			rollupOptions: {
				input: {
					editor: 'src/renderer/editor.html',
					picker: 'src/renderer/picker.html',
					debugger: 'src/renderer/debugger.html',
					terminal: 'src/renderer/terminal.html',
					screen: 'src/renderer/screen.html',
				},
			},
		},
	},
});
