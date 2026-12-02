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

Quick Open (`Cmd+K`) shows recent files, matches filenames and relative paths, and offers an explicit create-file result. Folder-wide text search shows the matching passage and opens at the match. Go to Heading navigates the current file. Back and Forward restore the cursor and scroll position. Copy Relative Path is relative to the notebook root. Copy Section as Markdown includes its heading, any subordinate sections, and their original markup.

## Writing and checking Markdown

Mount one CodeMirror editor. Raw view shows every character. Rich view styles the same text and reveals markup on the active line. Switch views with `Cmd+E` while preserving the selection and undo history. Use standard Markdown headings and list markers. Start with CommonMark plus task lists and tables. Show tables as editable source in the first release. Use the same syntax rules for styling, section navigation, and checking.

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

## Implementation and milestones

Use Tauri 2, React, TypeScript, and CodeMirror 6. Rust handles filesystem operations, path validation, watching, and recovery. The frontend owns editor state, presentation, and keyboard navigation. Use a CodeMirror compartment for Raw/Rich switching, the Markdown syntax tree for decorations, and markdownlint diagnostics for suggested fixes. Start search with a folder scan. Pin tested dependencies and commit both lockfiles; keep Tauri core versions and plugin pairs compatible.

| Milestone | Deliverable | Acceptance check |
| --- | --- | --- |
| 1. Editor prototype | Launch the desktop app, edit one sample in both views, and try list continuation, code-fence completion, and a heading quick fix. | Switching views preserves selection and undo. Code examples survive copy and paste verbatim. |
| 2. Trustworthy file editing | Single-file and notebook opening, file operations, safe saving, drafts, external-change review, and revision recovery. | An external edit during pending autosave preserves both versions. Switching from A to B cannot write A's content into B. A failed save keeps edits recoverable. |
| 3. Daily navigation | Notebook sidebar, Quick Open, heading navigation, text search, Back/Forward, external editor handoff, and copy commands. | Distinguish two files with the same name, jump to a match, copy the exact section, and return to the previous cursor position. |
| 4. First macOS release | Finder integration, light/dark/system appearance, font and line width settings, window state, and a packaged app. | Test cold and warm Finder opens, restart recovery, keyboard-only operation, and responsiveness with a 10,000-line file. Record launch time, idle memory, and installer size. |
| 5. Document maintenance | User-editable Markdown templates, links to files/headings, incoming references, broken-link checks, and screenshot paste to a local asset with a relative link. Add HTML/PDF export after the core workflow is stable. | Links and pasted images work when the folder is opened outside mdquiet. Surface affected references before applying rename repairs. |

Automate file round trips, including a one-word edit in fixtures with CRLF, BOM, trailing spaces, and no final newline. Exercise external writes, renames and deletions, delayed saves, and path handling for nested files and symlinks. Test decorations and section copying with nested headings, lists, selections, and Markdown examples inside code fences.

## Design references

| Product | Idea adapted for mdquiet |
| --- | --- |
| OneNote | Notebook, section, and page browsing mapped to real folders and files. |
| Obsidian | Quick switching, recent notes, and heading navigation. |
| Joplin | Revision recovery and external editing. |
| Anarlog | Reusable document structure through editable templates. |
| Logseq | References to a specific passage and discovery of incoming links. |
| Inkdrop | Back/Forward navigation that remembers the writing position. |
| Memos | Immediate draft capture and literal code paste. |
| VS Code | Markdown-aware selection, link checks, relative image paths, and visible diffs. |
