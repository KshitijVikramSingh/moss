# 0xM0SS editor support

## VS Code and VSCodium

To try the bundled extension from a 0xM0SS checkout, run this from the project root:

```sh
code --extensionDevelopmentPath="$PWD/editors/vscode" "$PWD/software/mossmon/mossmon.masm"
```

Use `codium` in place of `code` with VSCodium. The language picker should show **0xM0SS Assembly**. If another extension claims `.masm`, set its association in editor settings:

```json
{
  "files.associations": { "*.masm": "moss16-assembly" }
}
```

For a regular install or to share with others, package the extension from `editors/vscode` and install the resulting VSIX:

```sh
npx @vscode/vsce package --allow-missing-repository
code --install-extension moss16-assembly-0.1.0.vsix
```

The extension uses standard TextMate scopes so your installed theme supplies the colors. **Developer: Inspect Editor Tokens and Scopes** shows the scope under the cursor if you want to customize it. Other TextMate-compatible editors can reuse the grammar with their own language registration.

## Zed

With Bun, Git, and Tree-sitter CLI 0.25.10 available, run this from the project root:

```sh
bun editors/zed/prepare.ts
```

In Zed, run **zed: install dev extension** and select `target/zed-moss16/extension`. Then open a `.masm` file. The language picker should show **0xM0SS Assembly**. Zed compiles the grammar with its WASI SDK. The first installation may download that SDK. After editing the grammar or its queries, run the preparation command again and rebuild the dev extension from Zed's Extensions panel. See [Zed's dev extension documentation](https://zed.dev/docs/extensions/developing-extensions).

The preparation command generates the parser and pins its revision in a local Git repository under `target/zed-moss16/`. Everyone can build it from their checkout. To distribute through Zed's extension gallery, host the generated parser at a reachable repository and pin that revision in the extension manifest.

## Maintaining highlighting

`assembler/highlighting.ts` defines the ordered lexical rules used by Studio's Monaco tokens provider and the generated TextMate grammar. The Zed adapter uses the same vocabulary and literal patterns through its Tree-sitter grammar inputs and highlight queries. Mnemonics, directives, and operators come from the assembler. Each editor uses its own theme.

After changing the vocabulary or highlighting rules, regenerate the checked-in editor files:

```sh
bun editors/generate-highlighting.ts
bun editors/generate-highlighting.ts --check
```

Assembler-backed diagnostics, label navigation and instruction hover can come later through a language server. Each editor can use its own theme and use the same server for those features.
