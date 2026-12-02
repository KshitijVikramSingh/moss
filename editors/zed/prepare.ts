import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const source = dirname(fileURLToPath(import.meta.url));
const output = resolve(source, '../../target/zed-moss16');
const parser = join(output, 'parser');
const extension = join(output, 'extension');

if (!Bun.which('tree-sitter')) {
	throw new Error('Install the Tree-sitter CLI and run this command again.');
}

function run(cwd: string, ...cmd: string[]) {
	const result = Bun.spawnSync(cmd, { cwd, stdout: 'inherit', stderr: 'inherit' });
	if (!result.success) throw new Error(`${cmd.join(' ')} failed with status ${result.exitCode}`);
}

mkdirSync(parser, { recursive: true });
mkdirSync(extension, { recursive: true });
run(source, 'bun', '../generate-highlighting.ts', '--check');

for (const file of ['grammar.js', 'syntax.json']) {
	cpSync(join(source, 'tree-sitter-moss16', file), join(parser, file));
}
run(parser, 'tree-sitter', 'generate', '--abi', '14');
run(parser, 'git', 'init', '--quiet');
run(parser, 'git', 'add', '--', 'src');
const diff = Bun.spawnSync(['git', 'diff', '--cached', '--quiet'], { cwd: parser });
if (diff.exitCode === 1) {
	run(parser, 'git', '-c', 'user.name=Moss16', '-c', 'user.email=moss16@example.invalid', '-c', 'commit.gpgsign=false',
		'commit', '--quiet', '-m', 'Generate Moss16 Tree-sitter parser');
} else if (!diff.success) {
	throw new Error(diff.stderr.toString());
}

const revision = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { cwd: parser });
if (!revision.success) throw new Error(revision.stderr.toString());

cpSync(join(source, 'languages'), join(extension, 'languages'), { recursive: true });
const manifest = readFileSync(join(source, 'extension.toml.in'), 'utf8');
writeFileSync(join(extension, 'extension.toml'), [
	manifest.trimEnd(),
	`repository = ${JSON.stringify(pathToFileURL(parser).href)}`,
	`rev = "${revision.stdout.toString().trim()}"`,
	'',
].join('\n'));

console.log(`Open Zed's Install Dev Extension action and select:\n${extension}`);
