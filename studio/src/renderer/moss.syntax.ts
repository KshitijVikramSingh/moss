import * as monaco from 'monaco-editor';
import { highlightLine } from '../../../assembler/highlighting';

monaco.languages.register({ id: 'moss' });

monaco.languages.setLanguageConfiguration('moss', {
	comments: {
		lineComment: ';',
	},
	brackets: [['(', ')']],
	autoClosingPairs: [
		{ open: '(', close: ')' },
		{ open: '"', close: '"' },
	],
	surroundingPairs: [
		{ open: '(', close: ')' },
		{ open: '"', close: '"' },
	],
});

const lineState: monaco.languages.IState = {
	clone: () => lineState,
	equals: (other) => other === lineState,
};

monaco.languages.setTokensProvider('moss', {
	getInitialState: () => lineState,
	tokenize: (line) => ({ tokens: highlightLine(line), endState: lineState }),
});

monaco.editor.defineTheme('abandoned-plasma-industry', {
	base: 'vs-dark',
	inherit: true,
	colors: {
		'scrollbarSlider.background': '#686259',
		'scrollbarSlider.hoverBackground': '#898174',
		'scrollbarSlider.activeBackground': '#ab9d89',
		'editor.background': '#0a0a0a',
		'editor.foreground': '#fefefe',
		'editorCursor.foreground': '#fefefe',
		'editor.lineHighlightBackground': '#191919',
	},
	rules: [
		{ token: 'comment', foreground: '6b8f6b', fontStyle: 'italic' }, // *.color6
		{ token: 'label', foreground: 'facc15' }, // phosphor yellow
		{ token: 'keyword.mnemonic', foreground: 'c084fc' }, // *.color7
		{ token: 'keyword.directive', foreground: 'f97316' }, // *.color8 rusted bronze
		{ token: 'macro', foreground: '4de38d' }, // *.color5
		{ token: 'constant.definition', foreground: 'facc15' },
		{ token: 'register', foreground: '67e8f9' }, // *.color9
		{ token: 'number', foreground: 'ffcb6b' }, // *.color10
		{ token: 'number.hex', foreground: 'ffcb6b', fontStyle: 'italic' },
		{ token: 'string', foreground: 'fef08a' }, // *.color11
		{ token: 'string.escape', foreground: 'facc15' }, // phosphor yellow
		{ token: 'string.invalid', foreground: 'ff5577', fontStyle: 'italic underline' }, // *.color4
		{ token: 'operator', foreground: 'fefefe' },
		{ token: 'delimiter', foreground: 'bfbfbf' }, // *.color12
	],
});
