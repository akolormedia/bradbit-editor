<p align="center">
  <img src="docs/assets/lukuma-mark.svg" width="76" height="76" alt="Lukuma Text Editor" />
</p>

<h1 align="center">Lukuma Text Editor</h1>

<p align="center">
  A desktop writing room for screenwriters and authors.
</p>

<p align="center">
  <a href="https://github.com/akolormedia/lukuma-editor/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/akolormedia/lukuma-editor?include_prereleases&label=release" /></a>
  <img alt="macOS 13+" src="https://img.shields.io/badge/macOS-13%2B-black" />
  <img alt="Universal" src="https://img.shields.io/badge/arch-arm64%20%7C%20x64-blue" />
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-green" /></a>
  <a href="https://github.com/akolormedia/lukuma-editor/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/akolormedia/lukuma-editor/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
</p>

![Illustrative preview of the Lukuma writing workspace: chat on the left, Fountain script on the right, and a saved version card.](docs/assets/editor-overview.png)

<p align="center"><em>Illustrative preview of the writing workspace. The real app uses your project, theme and fonts.</em></p>

Lukuma Text Editor is a macOS app for writing **Markdown**, **MDX**, **Fountain** and **plain text**. It keeps your folder as the source of truth, saves versions without Git, and puts an optional AI writing room beside the page.

> **Alpha `0.1.0-alpha.5`** · macOS 13+ · Apple Silicon and Intel · ad-hoc signed, not notarized. See the [installation guide](docs/INSTALL.md) and [`CHANGELOG.md`](CHANGELOG.md).

## Why Lukuma

- **Your folder is the project.** No import, no proprietary project file, no database. Open any folder and keep writing.
- **Versions without the vocabulary.** Save a version, read changes in plain language, restore one file or open a parallel draft. Git works underneath with libgit2; you never have to see it.
- **An assistant with the manuscript open.** Chat beside the page. The agent reads the files you point to, proposes edits and asks before running tools. Every change can be reviewed in the diff.
- **Built for scripts.** Fountain highlighting, scene outline, paginated preview and screenplay-formatted PDF export.
- **Local-first and BYOK.** No account. AI keys live in the macOS Keychain. Writing works offline and never waits for a model.

## Download and install

**Requirements:** macOS 13 Ventura or later, Apple Silicon or Intel, about 1 GB free.

1. Download the latest `Lukuma.Text.Editor_<version>_universal.dmg` from the [releases page](https://github.com/akolormedia/lukuma-editor/releases/latest).
2. Drag **Lukuma Text Editor** into **Applications**.
3. On first launch, macOS blocks the app because it is ad-hoc signed but not notarized. Open **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.

No Git, Node, Rust, Xcode, Command Line Tools or OpenCode installation is required. History, versions and GitHub sync use the bundled libgit2 engine; the agent runtime is bundled as a sidecar.

Full instructions, troubleshooting and uninstall: **[English](docs/INSTALL.md)** · **[Español](docs/INSTALL.es.md)**.

## Quick start

1. Open Lukuma and choose **Open folder**, or create a project from a writing kit.
2. Write in the editor. Use the **Explorer**, **Outline** and **Versions** sections on the left.
3. Optional: open **Connect model** and follow the guided setup. Keys are stored in the macOS **Keychain**, never in the project.
4. Save a version from the **Versions** panel when you reach a point worth keeping. No terminal required.

## Writing kits

Three kits ship with the app. Each one is a plain folder with agents, commands, skills and examples; you can edit it or create your own.

| Kit | What it is for | Spanish command examples |
|---|---|---|
| **Screenwriting** (`guionista-kit`) | Film, series and microdrama; story bible, structure, scenes, research and Fountain scripts. | `/escena`, `/revisar`, `/voz` |
| **Novel** (`libro-kit`) | Novels and long-form books; chapters, characters, continuity, revision and pitch. | `/capitulo`, `/personaje`, `/sinopsis` |
| **Advertising campaigns** (`campaign-kit`) | Client workspaces, briefs, strategy, concepts, copy, deliverables and approvals. | `/cliente`, `/brief`, `/concepto` |

Kit instructions are in English; the agent replies and writes in the language configured in the app. See the [feature guide](docs/FEATURES.md) for the full feature inventory.

## Screenwriting

- **Fountain commands:** the screenwriting toolbar opens the right completion list at the cursor instead of rewriting the line:
  - **Scene** opens `INT.`, `EXT.`, `INT./EXT.`, `EXT./INT.`, `I/E.` and `EST.`; after choosing one, Lukuma opens the location list automatically.
  - **Character**, **Parenthetical**, **Transition** and **Section** open their own lists.
  - **Note** inserts `[[]]` with the caret inside.
  - Times of day and parentheticals are shown in the app language.
- Shortcuts: **⌘1** Scene, **⌘2** Character, **⌘3** Parenthetical, **⌘4** Transition, **⌘5** Section, **⌘6** Note.
- Scene headings are numbered automatically in the Outline, in the Preview and in exported screenplay PDFs. In code mode the number appears when hovering the scene line, so the editor keeps its normal left margin.
- Autocomplete never opens by itself inside dialogue. `Ctrl+Space` forces it, `Enter` or `Tab` accepts, `Esc` closes.
- **Symbols are declarative:** characters and locations come from the project's optional `lukuma-kit.json` (`contributes.symbolSources`). The editor core has no hardcoded `bible/` paths. Projects without a manifest still complete characters and locations already used in the script.
- The **Fountain suggestions** switch in Settings → Editor can turn autocomplete off.

## Import and export

- **Import a Word manuscript:** with a folder open, choose **File → Import → DOCX…**. It creates a single `manuscript/imported.md` (or `imported-2.md` if needed) and shows what will be kept and what will be lost before writing. Headings, paragraphs, bold and italic are preserved; images, tables, comments, tracked changes and advanced Word styles are not.
- **Import a Final Draft screenplay:** choose **File → Import → Final Draft (.fdx)…**. It converts the FDX to Fountain in `script/imported.fountain` and previews the result before writing.
- **Export a Markdown manuscript to DOCX:** choose **File → Export DOCX…**. It uses the standard manuscript preset: A4, 2.5 cm margins, Times New Roman 12 pt, double spacing, title page and page numbers.
- **Export a screenplay:** Fountain files have **Export PDF** (`⌘E`) with deterministic screenplay formatting.
- **Export any folder to PDF:** right-click a folder under **Files** and choose **Export folder to PDF…**. A Markdown folder becomes one A4 book PDF (`exports/<folder>/<folder>.pdf`) with a title page, chapter breaks and page numbers; Markdown is rendered (headings, emphasis, links, lists, quotes, code and tables), not printed as source. A Fountain folder produces one screenplay PDF per script under `exports/`. If a folder mixes both formats, Lukuma shows an explicit explanation with the counts and asks you to choose a single-format folder instead of guessing.

## Documentation

- [Installation guide (English)](docs/INSTALL.md) · [Español](docs/INSTALL.es.md)
- [Feature guide](docs/FEATURES.md)
- [Changelog](CHANGELOG.md)
- [Issues](https://github.com/akolormedia/lukuma-editor/issues)
- Public site and docs: **`lukuma.io/docs`** (coming with the beta; the URL will be the canonical documentation home).

## Architecture

- **Tauri v2 + Rust** for the native macOS shell, menus, file system, Keychain, PDF export and process management.
- **CodeMirror 6** for the editor, Markdown/MDX and Fountain syntax, search and the writing workspace.
- **libgit2** for local versions, diffs, branches and GitHub sync. No system Git or Command Line Tools.
- **`bradbit` sidecar** (renamed to `lukuma` in the CLI ticket) for the agent runtime, built from [`lukuma-cli`](https://github.com/akolormedia/lukuma-cli), a fork of OpenCode.
- **Project kits** in `.lukuma/` for agents, commands and skills; `.bradbit/` and `.opencode/` remain legacy-compatible.

The editor is intentionally agnostic: scene, character and outline behavior belongs to the kit, not to the editor engine.

## Development

```bash
npm install
npm run fetch:bradbit      # download the sidecar for the current architecture
npm run tauri dev          # native app with hot reload
```

The packaged WebView has developer tools disabled (`app.windows[0].devtools` in
`src-tauri/tauri.conf.json`) so the writer-facing app never exposes *Inspect
Element*. For UI inspection, run the Vite frontend in a browser with
`npm run dev`; use the Rust tests for native behavior.

Useful checks:

```bash
npm run typecheck
npm run version:check
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

`main` requires the **Frontend (typecheck, tests, build)** and
**Backend (format, clippy, tests)** checks. The frontend job also verifies
`versions.json` with `npm run version:check`. Wait for both to be green before
merging; the macOS backend runner can queue for a few minutes.

Build the universal installer:

```bash
npm run sidecar:universal
npm run tauri build -- --target universal-apple-darwin --config src-tauri/tauri.sidecar.conf.json
# DMG: src-tauri/target/universal-apple-darwin/release/bundle/dmg/
```

The sidecar version and asset names are pinned in [`bradbit-cli.json`](bradbit-cli.json) until the CLI rename. Downloaded binaries live in `src-tauri/binaries/` and are not committed.

### Beta app

```bash
npm run tauri:beta        # release bundle
npm run tauri:beta:debug  # debug .app for side-by-side checks
```

The beta uses `Lukuma Text Editor Beta`, `io.lukuma.text.beta`, its own icon,
`Lukuma Text Editor Beta` app data and an `io.lukuma.text.beta` Keychain namespace. The build sets
`LUKUMA_CHANNEL=beta`, so the bundled runtime also keeps its state under the
beta data folder. Stable and beta can open the same projects, but should not
edit the same project at the same time.

## Contributing

Issues and pull requests are welcome. Keep changes consistent with the editor's agnostic design: writing-specific behavior belongs in a kit or a template, not in the editor engine. For anything user-facing, include tests and update the docs in the same change.

## License

Lukuma Text Editor is **MIT licensed**. See [`LICENSE`](LICENSE).

The app bundles third-party components under their own licenses, including:

- **libgit2** — GPLv2 with linking exception (statically linked).
- **Tauri CSS stack and DOMPurify** — MPL-2.0 (DOMPurify is distributed under its Apache-2.0 option).
- **`bradbit` sidecar** — MIT, with OpenTUI/FFmpeg under LGPL-2.1-or-later.

The complete notices, source links and full license texts are in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and [`licenses/`](licenses/), and are bundled inside the app. Lukuma and the Lukuma mark are trademarks of Akolormedia.
