# mdquiet

A small macOS editor for local Markdown files. Open a folder as a notebook, switch between Rich and Raw, and edit the same files in Finder or another editor. The filename and the Markdown text stay yours.

## Run on macOS

Install Node.js 24, a current stable Rust toolchain, and Xcode Command Line Tools. From the repository root run:

```sh
npm ci
npm run tauri dev
```

Choose **Open notebook** in the sidebar or **Open file** in the document menu. **New Draft** starts an unnamed note. Its first explicit save chooses a filename. Named files autosave. If a file changes externally while you have edits, use **Review changes** to inspect both copies. Revision history restores to a separate file.

| Shortcut | Action |
| --- | --- |
| Cmd+O / Cmd+Shift+O | Open a file / notebook |
| Cmd+N / Cmd+S | New draft / save |
| Cmd+E | Toggle Rich and Raw globally |
| Cmd+F / Cmd+Shift+F | Find in this note / search the notebook |
| Cmd+K / Cmd+Shift+H | Quick Open or create a note / go to heading |
| Cmd+[ / Cmd+] | Back / forward |

## Test and package

```sh
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
npx playwright install chromium
npm run test:e2e
npm run tauri build
```

Vitest exercises editor transactions and the save queue. Rust tests use temporary directories for file integrity, conflicts and notebook boundaries. Playwright exercises the editor window with temporary files through a test IPC adapter. The macOS workflow also packages the desktop application and exercises Finder document events. Local builds appear under `src-tauri/target/release/bundle/`.

Notes are UTF-8 Markdown files. Window preferences and recoverable drafts use persistent webview storage. The native app keeps recent folder grants and up to 30 prior versions per edited file in its application-data directory. Full-text search returns up to 200 matching lines at a time. The implementation plan and later ideas are in [PLAN.md](PLAN.md).
