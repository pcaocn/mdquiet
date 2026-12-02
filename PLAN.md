# mdquiet build plan

mdquiet is a small, local Markdown editor for macOS. Open a file or folder you already own, browse it like a notebook, and edit the same files in Finder, another editor, or a Git working tree. A notebook can hold loose observations, technical notes, specifications, and instructions. The interface, help, and diagnostic messages are in English. Preserve Unicode in filenames and document content.

## Files and navigation

| In the app | On disk | Behavior |
| --- | --- | --- |
| Notebook | Any user-selected folder | Open existing folders directly. Switch among recently opened notebooks. |
| Section | A subfolder | Show nested folders in one collapsible sidebar. Remember expanded folders per notebook. |
| Page | A Markdown file | Include files at the root and at any depth. Show the actual filename and relative path where needed. |
| Heading | A heading inside a file | Use the heading outline to navigate within a page. Editing a heading leaves the filename intact. |

Support creating and renaming files, moving them to the system Trash, revealing them in Finder, and opening them in an external editor. Opening a single file from Finder grants access to that file. Opening its enclosing folder as a notebook is a separate explicit action. In repository folders, respect ignore rules when listing and searching, with a way to show ignored Markdown files.

Find (`Cmd+F`) opens a temporary search bar for the active note in either view. Enter advances to the next match, Shift+Enter goes back, and Escape closes the bar and returns focus to the editor. Search the live buffer so unsaved edits are included.

Quick Open (`Cmd+K`) shows recent files, matches filenames and relative paths, and offers an explicit create-file result. Folder-wide text search shows the matching passage and opens at the match. Go to Heading navigates the current file. Back and Forward restore the cursor and scroll position. Copy Relative Path is relative to the notebook root. Copy Section as Markdown includes its heading, any subordinate sections, and their original markup.

## Writing and checking Markdown

Mount one CodeMirror editor. Raw view shows every character. Rich view styles the same text and reveals markup on the active line. Use Rich on first launch. The toolbar switch and `Cmd+E` update one app-wide preference stored in app data. Apply the last choice to every note opened or reopened, including after a restart. Switching views preserves the selection and undo history. Use standard Markdown headings and list markers. Start with CommonMark plus task lists and tables. Render pipe tables in Rich view. Click a cell to edit the underlying Markdown and press Escape to return to the table. The toolbar offers a persistent light/dark switch, with system appearance available in Settings. Use the same syntax rules for styling, section navigation, and checking.

| Editing action | Default behavior |
| --- | --- |
| Press Enter in a list or blockquote | Continue its marker. An empty list item provides a way out of the list. |
| Press Enter after an opening code fence | Add a matching fence when one is needed, place the cursor inside, and allow one-step undo. |
| Finish a line such as `##Results` | Explain how the line renders and offer to insert the missing space. Apply the fix on request. |
| Paste into fenced code | Preserve literal text, including indentation, backticks, and blank lines. |
| Save | Preserve formatting, trailing spaces, and the final newline as authored. |

Run live checks after a typing pause. Let the writer finish incomplete syntax. Keep typing assists individually configurable and style rules optional. Honor supported rules from a notebook's declarative markdownlint configuration. Apply a quick fix to the smallest affected range after confirming the diagnostic still matches the current text.

## Saving, recovery, and external editing

- Support explicit save and debounced autosave. Associate each pending write with its file and document version. Serialize writes per file and mark only the saved revision clean.
- Track the disk revision read or last saved. Check it before replacement and write via a temporary file in the destination directory followed by an atomic rename. The watcher supplements this check. Independent editors can still write concurrently, so retain recovery copies.
- Reload a clean buffer after an external edit and preserve the reader's place. If local edits are pending, suspend autosave, preserve both versions, and show a diff. Keep an unsaved buffer recoverable if the file disappears or a write fails.
- Opening an existing file and toggling views must leave its bytes intact. Preserve UTF-8 BOM, line endings (including mixed endings on untouched lines), and trailing whitespace across edits. Handle unsupported encodings explicitly before editing.
- New Draft opens immediately. Recover unnamed drafts after restart and let the first explicit save choose a path. Keep bounded local revision history in app data and restore a selected revision as a separate Markdown file.

## Implementation

### Main window

Use the macOS mockup as the first running screen. The title bar holds Back/Forward, the active file's path, and a Rich/Raw switch. A collapsible left sidebar holds the notebook picker, Quick Open, folder tree, and New Draft. Give the editor the remaining width. Use the system font for prose, a monospace font for code, and a single muted accent for selection. Show save status in the bottom corner. Put secondary actions such as Reveal in Finder and Copy Relative Path in the file menu or context menu.

### Scaffold and ownership

Start with the standard Tauri 2 React/TypeScript template at the repository root. Keep one frontend package and one Rust crate. Pin tested dependency versions and commit `package-lock.json` and `src-tauri/Cargo.lock`. Keep the Tauri core and plugin packages compatible across both toolchains.

| Location | What belongs there |
| --- | --- |
| `src/App.tsx`, `src/styles.css` | Window layout, active document, keyboard shortcuts, and appearance. |
| `src/components/Editor.tsx`, `src/editor/` | Mount CodeMirror once. Keep the Markdown configuration, Rich-view decorations, typing assists, and lint actions here. |
| `src/workspace/` | Keep per-document sessions and save timers here. Put typed Tauri calls and event subscriptions in `ipc.ts`. Add navigation history with the sidebar. |
| `src-tauri/src/lib.rs`, `commands.rs` | Initialize Tauri, register commands, and translate filesystem results into small typed replies. |
| `src-tauri/src/files.rs` | Resolve selected files, decode bytes, check revisions, and perform saves. Add `watcher.rs` and `recovery.rs` with external editing and drafts. |
| `src-tauri/src/notebook.rs`, `search.rs` | Walk the selected folder, apply ignore rules, and scan Markdown files for matching lines. Add these with navigation. |
| `tests/fixtures/` | Small Markdown samples for frontend editing tests and Rust byte-for-byte round-trip tests. |

### Editor behavior

CodeMirror owns the live text, selection, and undo history. React displays the filename, view mode, and save state. Keep the language parser and history installed in both modes. Switch Rich decorations through a CodeMirror compartment. For the prototype, style headings, emphasis, and fenced code. Reveal markup on the caret line and across selected text so copying always uses the source. Run lint after typing pauses and apply an accepted fix as one undoable transaction. Discard diagnostics computed for an older document version.

### Open, edit, save, and recover

1. **Open.** Rust returns a document ID, decoded UTF-8 text, a revision derived from the file bytes, and format metadata. Record the BOM and original separators. When CodeMirror normalizes line breaks, keep a per-document map of the original separators alongside the buffer. Update it with edits and undo. New breaks inherit the nearby convention.
2. **Edit.** Each text change advances that document's version. Schedule autosave for the named file and version. `Cmd+S` flushes the same queue immediately. Switching files keeps pending edits associated with their original session. Unnamed drafts autosave to app data until the user chooses a path.
3. **Write.** Send Rust the document ID, expected disk revision, and a snapshot of the editor version, text, and format metadata. Serialize saves per file. Stage the new bytes in the destination directory, recheck the disk revision immediately before replacement, then rename the temporary file into place. On success, update the base revision. Mark the buffer **Saved** only if its current version matches the acknowledged snapshot. Retain newer edits for the next write.
4. **Handle an external change.** Watch the parent directory so saves made by replacing a file are visible. Re-read the affected path and compare its revision with the last acknowledged write. Reload a clean buffer in place. For a dirty buffer, pause its save queue, retain the local draft, and offer a diff with actions to reload from disk or save a separate copy. A failed write leaves edits recoverable and shows the error with a retry action.
5. **Close.** Finish pending writes or persist the latest draft before releasing the session. If both fail, keep the window open with the unsaved text. Store settings, drafts, and bounded revision history in app data so opening a notebook adds nothing to its folder.

### First runnable slice

Use `npm run tauri dev` to open a window, choose one real Markdown file through a native picker, and display it in CodeMirror. Implement Rich/Raw switching and verify selection and undo before adding disk writes. Then implement explicit save and its round-trip tests, followed by autosave, external-change handling, and draft recovery. Include in-note Find in the editor prototype. Run both checks below before starting the folder tree and folder-wide search. Use Vitest for editor transactions, `cargo test` for file operations, and a packaged `npm run tauri build` for the Finder launch checks.

**Acceptance checks before sidebar work**

1. Open a real `.md` file, change one word in Rich, switch to Raw, undo, then redo and save. Compare the saved bytes with the original. The only difference should be the edited word.
2. Keep an unsaved edit in mdquiet and save a different edit to the same file from a second editor. Let the pending autosave run. Verify that the external edit is still on disk, the local edit is recoverable, and the conflict view shows both versions.

## Milestones

| Milestone | Deliverable | Acceptance check |
| --- | --- | --- |
| 1. Editor prototype | Launch the desktop app, edit one sample in both views, use in-note Find, and try list continuation, code-fence completion, and a heading quick fix. | Choose Raw, restart, and open a different note in Raw. Find visits successive matches and returns focus on Escape. Switching views preserves selection and undo. Code examples survive copy and paste verbatim. |
| 2. Trustworthy file editing | Single-file and notebook opening, file operations, safe saving, drafts, external-change review, and revision recovery. | An external edit during pending autosave preserves both versions. Switching from A to B cannot write A's content into B. A failed save keeps edits recoverable. |
| 3. Daily navigation | Notebook sidebar, Quick Open, heading navigation, text search, Back/Forward, external editor handoff, and copy commands. | Distinguish two files with the same name, jump to a match, copy the exact section, and return to the previous cursor position. |
| 4. First macOS release | Finder integration, light/dark/system appearance, font and line width settings, window state, and a packaged app. | Test cold and warm Finder opens, restart recovery, keyboard-only operation, and responsiveness with a 10,000-line file. Record launch time, idle memory, and installer size. |
| Later, optional | User-editable Markdown templates, links to files/headings, incoming references, broken-link checks, and screenshot paste to a local asset with a relative link. Add HTML/PDF export after the core workflow is stable. | Links and pasted images work when the folder is opened outside mdquiet. Surface affected references before applying rename repairs. |

Automate file round trips, including a one-word edit in fixtures with CRLF, BOM, trailing spaces, and no final newline. Exercise external writes, renames and deletions, delayed saves, and path handling for nested files and symlinks. Test decorations and section copying with nested headings, lists, selections, and Markdown examples inside code fences.

## Design references

| Product | What to study | How it applies to mdquiet |
| --- | --- | --- |
| Obsidian | The closest product comparison. A vault is a local folder of Markdown files. Live Preview and Source mode both support editing, and the vault refreshes after external changes. [File storage](https://obsidian.md/help/data-storage) · [Editing modes](https://obsidian.md/help/edit-and-read) | Use it to benchmark opening an existing folder, switching between Rich and Raw, navigating by filename or heading, and picking up edits from another app. |
| OneNote | Notebook → section → page navigation. | Keep the familiar browsing order in one sidebar. A notebook opens a real folder, a section opens a subfolder, and a page opens its Markdown file. |
| Inkdrop | Its CodeMirror 6 editor shows how cursor movement, fenced code, and Markdown rendering work in a technical note. It supports Mermaid previews and stores notes in PouchDB. [Editor and renderer](https://forum.inkdrop.app/t/inkdrop-desktop-v6-0-0/5571) · [Storage](https://developers.inkdrop.app/guides/access-the-local-database) | Compare selection, paste, undo, and Back/Forward navigation. Preserve `mermaid` fences as editable source in v1. Diagram rendering is a candidate for later evaluation. |
| Anarlog | The desktop app uses Tauri 2, React, TypeScript, and Vite. Meeting records live in local SQLite. The community app is MIT-licensed, and enterprise components carry separate terms. [Desktop source](https://github.com/fastrepl/anarlog/tree/main/apps/desktop) · [Storage](https://anarlog.so/about/) · [Licensing](https://github.com/fastrepl/anarlog/blob/main/LICENSING.md) | Study how the React frontend calls native Rust code when organizing the desktop app. Adapt its recurring-document templates as ordinary editable Markdown files. |
| Joplin | Its database-backed notes support external editing and revision history. Restoring a revision creates a separate note. [Architecture](https://joplinapp.org/help/dev/spec/architecture/) · [Revision recovery](https://joplinapp.org/help/apps/note_history/) | Open the actual file in the external editor. Restore an older revision to a sibling Markdown file so the writer can inspect both versions. |
| Logseq OG | OG is the file-based Markdown outliner. The main Logseq project develops the database-backed edition. The outliner exposes incoming references to individual passages. [Project split](https://github.com/logseq/docs/blob/master/db-version-changes.md) · [File-based edition](https://github.com/logseq/og) | Borrow passage-level navigation. Use standard relative links to Markdown headings and let readers find documents that cite them. |
| Memos | Quick capture before choosing a title, plus literal paste inside code blocks. [Capture](https://usememos.com/features) · [Editor behavior](https://github.com/usememos/editor/blob/main/docs/architecture.md) | Start with a recoverable unnamed draft. Preserve clipboard text when pasting a command, log, or Markdown example into a fence. |
| VS Code | Section-aware selection, local link validation, relative image paths, and visible diffs. [Markdown editing](https://code.visualstudio.com/docs/languages/markdown) | Copy a heading with its full section. Flag broken file and heading links, store pasted images as local assets, and show the changed lines when reviewing external edits. |

### Milestone 1 editor comparison

1. Prepare a Markdown sample with a heading, inline formatting across two lines, a nested list, and a fenced code block. Keep an untouched copy for comparison.
2. Try the sample in Obsidian and Inkdrop. Move across formatting markers with the arrow keys, select across the two formatted lines, paste indented text inside the fence, and undo. Record where the cursor lands and what text is selected or restored.
3. Repeat in mdquiet, switching between Rich and Raw with the selection active. Check that the selection covers the same source text, pasted code is literal, and undo restores the original content. Finally, change one word, save, and compare the file with the untouched copy. Only that word should differ.
