# How mdquiet works

mdquiet opens a folder you already own and edits the Markdown files inside it. To understand the program, follow one note through three representations: the UTF-8 bytes on disk, the editable text in memory, and the marks on the screen. Changing **Rich** to **Raw** changes the third. Typing changes the second. Saving updates the first. This distinction explains why a checkbox can be clickable, a table can have real columns, and the file can still open in another editor exactly as you wrote it.

This guide describes the desktop app at [the revision that merged the CommonMark and dark-mode work](https://github.com/pcaocn/mdquiet/commit/79b698747dfe70806782d1ccf47a6a472db307b2). For installation and everyday shortcuts, start with the [README](README.md).

1. [The scaffold and the running app](#1-the-scaffold-and-the-running-app)
2. [Opening a notebook and navigating it](#2-opening-a-notebook-and-navigating-it)
3. [How CodeMirror turns Markdown into an editable page](#3-how-codemirror-turns-markdown-into-an-editable-page)
4. [What counts as Markdown](#4-what-counts-as-markdown)
5. [What happens when you type](#5-what-happens-when-you-type)
6. [Saving, conflicts, and recovery](#6-saving-conflicts-and-recovery)
7. [Building and checking your understanding](#7-building-and-checking-your-understanding)

## 1. The scaffold and the running app

There are two programs to keep in mind when reading the source. Rust runs the native macOS application. Inside its window, the system webview runs the JavaScript compiled from TypeScript. React builds the window contents and CodeMirror owns the editable region. Vite prepares the frontend during development and bundles it for release. Node.js and Cargo are build tools. Opening the installed app launches the packaged desktop application.

| Start here | What it owns |
| --- | --- |
| [package.json](package.json), [index.html](index.html), [src/main.tsx](src/main.tsx) | The frontend dependencies and commands, the HTML entry, and the call that mounts React into the root element. |
| [src/App.tsx](src/App.tsx), [src/Navigation.tsx](src/Navigation.tsx), [src/styles.css](src/styles.css) | The toolbar, editor host, save status, folder tree, search dialogs, document actions, and their layout and colors. |
| [src/workspace/workspace.ts](src/workspace/workspace.ts), [session.ts](src/workspace/session.ts), [ipc.ts](src/workspace/ipc.ts) | Navigation across files, the lifetime of each editable note, and typed requests to the native app. |
| [src/editor/markdown.ts](src/editor/markdown.ts), [rich.ts](src/editor/rich.ts), [tables.ts](src/editor/tables.ts) | Editor setup, keyboard behavior, live formatting, and table editing. [inline.ts](src/editor/inline.ts), [highlight.ts](src/editor/highlight.ts), and [format.ts](src/editor/format.ts) handle inline widgets, double-equals highlights, and file-format preservation. |
| [src/CommonMarkPreview.tsx](src/CommonMarkPreview.tsx), [src/editor/commonmark.ts](src/editor/commonmark.ts) | The separate read-only preview and its full-document HTML renderer. |
| [src-tauri/src/main.rs](src-tauri/src/main.rs), [lib.rs](src-tauri/src/lib.rs), [desktop.rs](src-tauri/src/desktop.rs) | The native entry point, platform boundary, Tauri commands, Finder integration, file dialogs, filesystem notifications, and window-state plugin. |
| [src-tauri/src/files.rs](src-tauri/src/files.rs), [Cargo.toml](src-tauri/Cargo.toml) | Portable Rust code for reading, validating, hashing, and writing files, plus the native dependency manifest. This split lets the file tests run independently of a macOS window. |
| [src-tauri/tauri.conf.json](src-tauri/tauri.conf.json), [capabilities](src-tauri/capabilities/default.json) | The frontend build hooks, window and bundle settings, document associations, and Tauri permissions for the main window. |

### How the window appears

On macOS, Rust's `main` calls `mdquiet::desktop::run()`. The Tauri builder installs the dialog and window-state plugins, prepares the file watcher and application data, and registers native commands. The webview loads the frontend. In `src/main.tsx`, `createRoot(...).render(<App />)` starts React. The header, sidebar, document menu, and status bar are HTML elements produced by React. Flexbox gives the remaining width and height to the editor.

The most important element React creates is an initially empty editor host. After it mounts, `Workspace.mount` constructs a CodeMirror `EditorView` inside it. React can update the footer from “Unsaved changes” to “Saved” without rebuilding the editor or moving the caret. When you open another note, the workspace installs that session’s editor state in the same view. A **session** is one open note together with its text, save status, and recovery information.

Appearance crosses that ownership boundary. React resolves **System**, **Light**, or **Dark** and sets `data-theme` on the main element. CSS variables supply surface, text, selection, and search colors. The workspace also sets CodeMirror’s dark-theme setting. Both steps matter: the dark-caret regression happened when the window changed color while CodeMirror still used its light defaults. Text size and line width become CSS variables. The sidebar, typing options, and appearance preferences persist in the webview. [Window](src/App.tsx) · [Workspace](src/workspace/workspace.ts) · [Styles](src/styles.css) · [Tauri architecture](https://v2.tauri.app/concept/architecture/)

## 2. Opening a notebook and navigating it

Imagine opening a folder named `Bench` with a note at `validation/startup.md`. **Notebook** is the selected folder, **section** is a subfolder, and **page** is a Markdown file. The tree is built from the relative paths of discovered files. Consequently, a folder that contains no Markdown files will have no branch in the tree. The filename and the first heading are independent.

1. **Choose a folder.** The React action calls `disk.folder`. The TypeScript wrapper uses Tauri’s `invoke` to request `choose_folder` in Rust. This is interprocess communication (IPC). Rust presents the native picker, canonicalizes the selected path, remembers the grant, and starts watching that folder recursively.
2. **Build the tree.** `Workspace.refresh` requests `notebook`. Rust walks the folder, applies ignore rules, and returns sorted relative paths ending in `.md` or `.markdown`, along with recent notebooks and supported lint configuration. The React `Tree` splits each path into folders and a filename. **Show ignored** changes the walk settings. The walker always skips `.git` and does not follow directory symlinks.
3. **Open the page.** Clicking `startup.md` calls `Workspace.open`. If the file has no session yet, `disk.read` requests `read_note`. Rust validates the path and returns the path, UTF-8 text, and a SHA-256 revision of the original bytes. The workspace creates a session, puts its state in the editor, and focuses it. Reopening an existing session reuses its state and checks whether the file changed on disk.

Opening a standalone file through the native picker grants access to that file. Finder can also deliver a file before the frontend is listening. Rust holds early URLs in `FinderInbox`, resolves macOS file-reference URLs to paths, and queues granted documents. The frontend drains that queue on startup and on the `finder-open` event. This explains why the same file opens whether mdquiet is already running or has to launch first. [IPC calls](src/workspace/ipc.ts) · [Native handlers](src-tauri/src/desktop.rs) · [File operations](src-tauri/src/files.rs)

### Which search are you using?

| Action | Data it reads | What happens |
| --- | --- | --- |
| Quick Open (`⌘K`) | Recent paths and the current notebook’s file list | Matches a case-insensitive substring or ordered sequence of characters. Shows relative paths to distinguish duplicate names. A new filename can create a file at the notebook root. |
| Find (`⌘F`) | The active CodeMirror document | Finds text in the current buffer, including unsaved edits. Enter and Shift+Enter move between matches. |
| Search notebook (`⌘⇧F`) | Markdown files on disk | Rust performs a case-insensitive substring search by line. A hit carries the path and one-based line number. Results stop at 200 matching lines. A just-typed edit can appear in Find before it appears here. |
| Go to Heading (`⌘⇧H`) | Heading nodes in the active syntax tree | Lists ATX headings such as `## Results` and Setext headings with an underline. A line beginning with `#` inside a fenced example is code and stays out of this list. |
| Back / Forward | A session, cursor offset, and scroll position | Restores a previous reading location. This history is separate from undo, which reverses edits in a document. |

**Copy Section as Markdown** finds the preceding heading and copies source through its subordinate headings, stopping at the next heading of equal or higher rank. **Copy Relative Path** uses the notebook root when available. **Reveal in Finder** asks macOS to show the file. **Open in TextEdit** first flushes the active session and proceeds when its contents are saved. [Navigation UI](src/Navigation.tsx) · [Heading and section code](src/editor/markdown.ts) · [Document actions](src/App.tsx)

## 3. How CodeMirror turns Markdown into an editable page

### What is CodeMirror?

CodeMirror is a reusable text editor for the web. An application embeds it wherever a user needs to edit text. In mdquiet, that is the large area where you type your note. It runs locally inside the Mac window’s webview, the system component that displays HTML and runs JavaScript. [CodeMirror project](https://codemirror.net/)

CodeMirror 6 comes as a set of packages. Its core tracks the document and selection and connects them to an editable view. The application chooses extensions for capabilities such as undo, search, keyboard commands, and language support. This design is useful for Markdown because the characters you type are both the content of the file and instructions for how parts of it should look. [CodeMirror reference manual](https://codemirror.net/docs/ref/)

Consider pressing **⌘Z** just after checking a task in Rich view. mdquiet drew the checkbox and translated your click into a text edit from `[ ]` to `[x]`. CodeMirror’s history extension recorded that edit, so undo restores the original characters. The same editor handles undo when you type those characters by hand in Raw. React supplies the surrounding toolbar and sidebar, and the workspace sends the resulting Markdown to Rust when it is time to save. [Editor setup](src/editor/markdown.ts) · [Task widget](src/editor/rich.ts)

### From source characters to bold text

Take the line `Measure **gain** again.`. Its source contains four asterisks. In Rich, with the caret on a different line, you see the word **gain** in bold. Move the caret onto that line and the markers become available for editing. Switch to Raw and the markers stay visible everywhere. Here is how the editor produces those three appearances from one string.

**State holds the document.** `documentState` constructs a CodeMirror 6 `EditorState` containing the text, selection, and extensions. A keystroke creates a *transaction* describing the change and the next selection. Applying it produces the next state. The `EditorView` connects that state to the editable browser elements. A selection-only transaction can change what the view displays without making the note dirty.

**The parser locates the syntax.** The Markdown language extension uses Lezer’s incremental parser. Its syntax tree identifies a `StrongEmphasis` range around `**gain**` and `EmphasisMark` ranges at the delimiters. Those ranges are offsets in the original text. The same asterisks inside a code span have a different parent in the tree, so the Rich plugin leaves them literal there. The parser can reuse unchanged structure after an edit.

**Decorations change what is drawn.** A CodeMirror *mark decoration* styles a span, a *line decoration* styles a line, and a *replacement decoration* can hide a source range or draw a widget in its place. For our example, `rich.ts` marks the strong-emphasis range and hides its delimiters away from the selection. The browser applies the bold style. The plugin revisits visible ranges when the text, selection, viewport, or parse tree changes. Scrolling and moving the caret are sufficient reasons to redraw even when every byte stays the same.

**A compartment switches modes.** A compartment is a replaceable group of CodeMirror extensions. `Workspace.setMode` reconfigures the `mode` compartment. Raw keeps source characters visible, with syntax highlighting and a monospace font. Rich installs live decorations, table handling, and an active-line highlight. The document, history, and search extensions sit outside that compartment. That is why you can edit in Rich, switch to Raw, and undo the edit. [State and extensions](src/editor/markdown.ts) · [Rich decorations](src/editor/rich.ts) · [CodeMirror system guide](https://codemirror.net/docs/guide/)

### A table with an empty header

```markdown
| | Typical | Maximum |
| --- | ---: | ---: |
| Gain | **12** | 15 |
```

The separator row declares **three** columns and right-aligns the last two. The leading blank cell belongs to the first column. Dropping empty strings while splitting the header would shift “Typical” and “Maximum” left.

In Rich, Lezer identifies a `Table` block. A CodeMirror state field tracks which table is being edited. For a table being displayed, a block replacement widget constructs a real HTML `table` with header and body rows. It allocates the cells from the separator row, then fills them by position from the parsed rows. This keeps the empty first header. Inside a cell, `markdown-it` renders inline Markdown such as `**12**`. The widget records source offsets on the cells. Clicking “12” places the caret in the underlying Markdown. Escape collapses the source back into the grid. A selection crossing the block also exposes its source. The Markdown file never needs to store HTML table markup. [Table widget](src/editor/tables.ts) · [Inline renderer](src/editor/inline.ts)

### Other Rich elements

| What you see | How the source produces it |
| --- | --- |
| Headings, quotes, rules, and numbered lists | Syntax nodes determine the ranges. Line classes set heading size and quote styling. Replacement widgets can draw a rule or a list marker. An ordered list starts at its authored number. |
| A clickable task | A `TaskMarker` produces a checkbox widget. Toggling it dispatches a three-character replacement between `[ ]` and `[x]`. The change follows the ordinary undo and save path. |
| Code and highlights | Fenced and indented code get block styling. A `js` or `javascript` fence also selects the JavaScript language for token coloring. Other labels preserve the code as written. A small parser extension recognizes matching `==` delimiters for highlights. |
| Links and images | Inline rendering resolves reference definitions and makes link labels interactive. A relative note link opens the Markdown file inside the notebook. A fragment finds the first matching heading title or normalized heading slug. Web and mail links are handed to macOS. |
| Image contents | For a relative path, Rust resolves it from the note’s directory, checks that it stays inside the notebook, and checks its size and image signature. The accepted local formats are PNG, JPEG, GIF, and WebP, up to 16 MiB. Remote HTTP(S) images expose a **Load image** button. |
| HTML and comments | Plain HTML line breaks can display as breaks. HTML comments can hide until edited. General raw HTML stays visible as source in the editable view. |

[Source decorations](src/editor/rich.ts) · [Inline links and images](src/editor/inline.ts) · [Highlight grammar](src/editor/highlight.ts) · [Link navigation](src/workspace/workspace.ts)

## 4. What counts as Markdown?

The baseline is **CommonMark 0.31.2**. The reference defines, among other things, how blocks nest, how many spaces affect a list continuation, when asterisks form emphasis, and which HTML a conforming renderer should produce for its numbered examples. Three Rich-view additions come from GitHub Flavored Markdown: pipe tables, task list items, and strikethrough. Double-equals highlighting is an additional mdquiet editing convention. [CommonMark specification](https://spec.commonmark.org/0.31.2/) · [GFM specification](https://github.github.com/gfm/)

| Surface | Input and implementation | What to expect |
| --- | --- | --- |
| **Raw** | The active CodeMirror state, with the Markdown language extension installed | Edit every source character, including formatting marks and table pipes. |
| **Rich** | The same CodeMirror state, Lezer syntax ranges, decorations, and `markdown-it` for selected inline content | Edit Markdown in place. Active lines reveal markup. Tables and tasks have interactive controls. |
| **CommonMark preview** | The current buffer passed to `new Parser().parse(source)` and `new HtmlRenderer().render(...)` from the `commonmark` package | Read the document using the strict grammar and inspect the exact reference HTML under **Generated HTML**. A Markdown pipe table appears as ordinary text under this grammar. |

**Why the preview has two outputs.** Open **Document actions → CommonMark preview**. The renderer produces an HTML string for the entire note, including permitted raw HTML syntax. The preview places that string in an inert template, uses DOMPurify to retain selected elements and attributes, and inserts the resulting fragment into the reading pane. The pane displays link text and image descriptions. Expanding **Generated HTML** shows the original string as selectable text, including the original destinations. This lets you inspect exactly what the Markdown means while keeping authored HTML passive in the window. [Reference renderer](src/editor/commonmark.ts) · [Preview component](src/CommonMarkPreview.tsx)

**What the 652 examples establish.** The repository contains the complete specification text and the official JSON examples. Tests verify both file hashes and extract the examples from the text to compare them with the JSON. For each example, the preview renderer must produce the expected HTML exactly, including whitespace. Each source also passes through Rich and Raw with its bytes preserved. Browser tests open the cases as notebook files and check both the generated HTML and the displayed reading DOM. Rich has separate tests for editing behavior and extensions. The 652 exact HTML comparisons apply to the full-document preview. [Official corpus and attribution](tests/fixtures/commonmark/README.md) · [Conformance tests](tests/commonmark.test.ts) · [Browser checks](e2e/commonmark.spec.ts) · [Rich syntax checklist](docs/portable-syntax.md)

## 5. What happens when you type?

Press Enter after a list item and the Markdown editing command can continue its marker. Press Enter immediately after an opening code fence and `completeFence` checks the caret, line text, and parsed block. If that opener needs a closing fence, it inserts the blank line and matching delimiter in one transaction, then places the caret inside. An existing closing fence changes the outcome. Pasting a multiline command inside a fence preserves literal indentation and punctuation.

Now type `##Results`. CommonMark reads that as ordinary paragraph text. After a 650 ms pause, the lint extension runs `markdownlint` against a snapshot of the buffer. The default configuration enables the missing-space heading rule, MD018. Its **Fix** action inserts the space, producing `## Results`. The editor checks that the document still matches the snapshot before applying the suggested change. A separate check explains a table header whose column count disagrees with its separator row. This distinction is useful while writing: a typing assist can finish a delimiter immediately, while a diagnostic gives you a choice about text that might be intentional.

Settings expose independent switches for list continuation, fence completion, and Markdown hints. A notebook can supply additional declarative rules in `.markdownlint.json`. An explicit save preserves the source formatting. [Typing assists and lint actions](src/editor/markdown.ts) · [Table diagnostics](src/editor/tables.ts) · [Notebook configuration loader](src-tauri/src/desktop.rs)

## 6. Saving, conflicts, and recovery

Suppose you edit `validation/startup.md` and immediately open `summary.md`. The first note still needs to save to `startup.md`. This is why each `Session` owns its path, editor state, timer, and pending write. The active window is free to show another session while that write completes.

| Value | What it tells you |
| --- | --- |
| `version` and `saved` | Local edit counters. The note is dirty while these differ. |
| `base` | The hash of the disk bytes that the session last read or successfully wrote. It answers “Which disk version did I edit?” |
| `pending` | A write is in flight for this session. Another flush waits for it. |
| `conflict` | `undefined` means no conflict, a note holds the competing disk copy, and `null` represents a missing file. |

### From a keystroke to an atomic replacement

1. A document-changing transaction calls `Session.edit`. It records the new state, increments `version`, and saves a recoverable copy in webview local storage. A named note normally starts an **800 ms** autosave timer. Typing again resets it. An unnamed draft waits for its first explicit save to choose a filename.
2. When the timer fires, `flush` starts a per-session write loop. It captures the current version and sends the path, expected disk hash, and encoded text to `save_note`. A named note’s `⌘S` goes through the same flush operation.
3. Rust stages the UTF-8 bytes in a temporary file in the destination directory, preserves existing file permissions when available, and syncs the staged file. For a new path it uses a no-overwrite operation. For an existing file it reads the current revision, compares it with `base`, snapshots the old contents when a replacement is needed, and checks the disk revision again before renaming the staged file into place.
4. On success Rust returns the new hash. The session marks **the version sent** as saved. If version 7 was in flight and you typed version 8, acknowledging 7 leaves the session dirty. The loop writes 8 using the newly acknowledged hash. Only a clean session clears the recovery copy.

Atomic replacement means a reader sees the old file or the complete replacement. An independent editor can still write between the last revision check and the rename. The checks narrow that interval. Revision history and draft recovery address different ways work can be lost. [Session write loop](src/workspace/session.ts) · [Native save algorithm](src-tauri/src/files.rs)

The same save request has three possible paths through the running app.

```mermaid
sequenceDiagram
    participant E as Editor view
    participant S as Note session
    participant R as Rust file commands
    E->>S: Record edit and schedule save
    S->>R: Send path, base revision, and text
    alt Disk revision differs
        R-->>S: Return competing disk copy
        S-->>E: Show conflict and keep draft
    else Write succeeds
        R-->>S: Return new revision
        opt More edits arrived during save
            S->>R: Write latest text against new revision
        end
    else Write fails
        R-->>S: Return error
        S-->>E: Show save needs attention
    end
```

### Why an edit to one word preserves the rest of the file

CodeMirror works with logical lines. A file on disk can use LF, CRLF, or even different separators on different lines. `decode` records the original separator at each boundary, remembers an optional UTF-8 byte-order mark, and gives CodeMirror a normalized document. A state field carries the separator list through edits. An edit within a line leaves its boundaries alone. For inserted boundaries the implementation draws on nearby separators and falls back to LF. Undo also records how to restore the separator map.

On save, `encode` reconstructs the text using that map and the original byte-order mark. A one-word edit can therefore leave trailing spaces, mixed line endings, and the absence of a final newline intact. Rust reports a decoding error if the incoming bytes are invalid UTF-8. [Format implementation](src/editor/format.ts) · [Round-trip and undo tests](tests/editor.test.ts)

### If another editor changes the file

Rust watches the notebook recursively and the parent directories of standalone files. Watching the parent matters because an external editor may save by replacing the file. Native change events are batched in the frontend. The workspace re-reads affected open sessions and compares revisions. It also checks the active note when the window regains focus.

A clean note reloads from disk, with its reading position restored as far as the new file allows. A dirty note keeps its draft and suspends autosave when a competing disk revision is found. **Review changes** compares the disk text and local text by line. **Save my draft as a copy** gives the local version a new filename. **Keep draft and reload disk** retains the local text in a recovered draft and reopens the disk version. A missing file and a write failure also leave local work available for recovery. On a normal window-close request the app attempts to flush each session and persist remaining work before destroying the window. [Watcher](src-tauri/src/desktop.rs) · [Reconciliation](src/workspace/workspace.ts) · [Conflict dialog](src/App.tsx)

### Where things live

| Location | Contents and purpose |
| --- | --- |
| The chosen notebook or standalone file | The user’s Markdown. Relative links and local images resolve from the note’s directory. Opening a notebook does not require creating a metadata folder in it. |
| Webview local storage | Interface preferences, recent note paths, collapsed folders, and recovery records containing draft text, path, and base revision. The workspace reconstructs recoverable sessions on startup. |
| Native application data | `workspace.json` contains file grants and recent notebooks. `revisions/` holds up to 30 prior saved versions per file, grouped by a hash of its path. **Revision history** reads a snapshot and offers to restore it as a separate file. |

Rename and Trash operate on the real filesystem. Rust checks the expected revision before either action. Rename accepts a Markdown filename in the same directory, refuses an existing destination, and attempts to move the file’s history to its new path key. Trash uses the system Trash. These operations explain why the notebook still makes sense when you inspect it in Finder. [Native document actions](src-tauri/src/desktop.rs) · [Snapshot retention](src-tauri/src/files.rs)

## 7. Building and checking your understanding

For a normal macOS build, follow the [README](README.md). `npm ci` installs the frontend dependencies recorded in `package-lock.json`. `npm run tauri build` invokes the native build and its configured frontend hook. That hook runs the TypeScript type check and Vite production build. Tauri packages the resulting `dist/` assets with the Rust executable and produces the `.app` and `.dmg`. In development, `npm run tauri dev` points the window at the local Vite server instead. [Frontend scripts](package.json) · [Bundle configuration](src-tauri/tauri.conf.json)

| Check | What it actually exercises |
| --- | --- |
| `npm test` | Editor transactions, round trips, session save races, Rich fixtures, and the official CommonMark corpus. [Editor tests](tests/editor.test.ts) · [Rich tests](tests/portable-syntax.test.ts) · [CommonMark tests](tests/commonmark.test.ts) |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml` | Filesystem behavior against temporary paths, including conflicting writes, missing files, name collisions, invalid encodings, ignore rules, and notebook image boundaries. [Rust tests](src-tauri/tests/files.rs) |
| `npm run test:e2e` | Playwright drives the web UI. A test adapter supplies the native commands and uses temporary files. The tests run the actual React components, editor, menus, and preview. Tests include sampling screenshot pixels to check that a multiline dark selection is actually visible. Playwright’s browser installation is a contributor test dependency. [Desktop scenarios](e2e/desktop.spec.ts) · [Adapter](e2e/desktop.ts) · [Corpus in the UI](e2e/commonmark.spec.ts) |
| macOS CI | Runs the suites, builds the actual application and disk image, and uses the macOS `open` command to send documents to a cold and a running app. It checks the native grants file for each delivered path and uploads the DMG. [Build workflow](.github/workflows/macos.yml) |

**A five-minute reading exercise.** Open the [formatting sample](tests/fixtures/formatting-sample.md) in Rich. Click a table cell, change one word, press Escape, switch to Raw, and undo. You have exercised a table widget, a transaction, a compartment change, and the shared history. Next, open the CommonMark preview and expand **Generated HTML**. The same table pipes survive as text there. Finally, try an edit in a disposable note while it is open in a second editor. The difference between a clean reload and a dirty conflict will make the purpose of `base` and `version` much easier to remember.

### Original plan and design references

The original milestones were editor behavior, file safety, navigation, and macOS packaging. Their acceptance checks now have concrete homes in the test suites above. The earlier plan also recorded design influences from Obsidian, Joplin, Anarlog, Logseq, Inkdrop, Memos, OneNote, and VS Code. The original comparisons, prototype criteria, and deferred feature ideas remain available in the [historical build plan](https://github.com/pcaocn/mdquiet/blob/79b698747dfe70806782d1ccf47a6a472db307b2/PLAN.md). For examples of the shipped interface, see the [rendering review](docs/rendering.md).
