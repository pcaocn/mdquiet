# mdquiet

A small macOS editor for local Markdown files. Open a folder as a notebook, switch between Rich and Raw, and edit the same files in Finder or another editor. The filename and the Markdown text stay yours.

## Build and open on macOS

Install Node.js 24, stable Rust with Cargo, and Xcode Command Line Tools once on your Mac.

For your first checkout, run these commands.

```sh
git clone https://github.com/pcaocn/mdquiet.git
cd mdquiet
```

For an existing checkout, run `git pull --ff-only` from the repository root. Then build and open the app.

```sh
npm ci
npm run tauri build
open src-tauri/target/release/bundle/macos/mdquiet.app
```

To install mdquiet in Applications, open the disk image in `src-tauri/target/release/bundle/dmg/` and drag **mdquiet** to **Applications**.

## Using mdquiet

Choose **Open notebook** in the sidebar or **Open file** in the document menu. **New Draft** starts an unnamed note. Its first explicit save chooses a filename. Named files autosave. If a file changes externally while you have edits, use **Review changes** to inspect both copies. Revision history restores to a separate file.

Use the sun or moon button beside **Rich / Raw** to switch appearance. Your choice is remembered. To follow macOS again, choose **Document actions → Settings → Appearance → system**.

In **Rich**, Markdown pipe tables display as rows and columns. Click a cell to edit its Markdown, then press **Esc** to see the formatted table again. Use `==text==` to highlight a passage and `~~text~~` for strikethrough. **Raw** shows the entire file as Markdown. Open the [formatting sample](tests/fixtures/formatting-sample.md) in mdquiet to try these features. The [syntax checklist](docs/portable-syntax.md) links each topic to its tests. The [rendering review](docs/rendering.md) shows the editor in use.

Choose **Document actions → CommonMark preview** to read the current note using strict CommonMark 0.31.2. Expand **Generated HTML** to inspect its exact output. The read-only preview displays image descriptions and link text. Rich supports following links, loading images, editing tables and checking tasks.

| Shortcut | Action |
| --- | --- |
| Cmd+O / Cmd+Shift+O | Open a file / notebook |
| Cmd+N / Cmd+S | New draft / save |
| Cmd+E | Toggle Rich and Raw globally |
| Cmd+F / Cmd+Shift+F | Find in this note / search the notebook |
| Cmd+K / Cmd+Shift+H | Quick Open or create a note / go to heading |
| Cmd+[ / Cmd+] | Back / forward |

Notes are UTF-8 Markdown files. Window preferences and recoverable drafts use persistent webview storage. The native app keeps recent folder grants and up to 30 prior versions per edited file in its application-data directory. Full-text search returns up to 200 matching lines at a time. The implementation plan and later ideas are in [PLAN.md](PLAN.md).

<details>
<summary>Contributor tools and optional tests</summary>

Run `npm run tauri dev` for a development window with live frontend updates.

```sh
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

To run the browser integration tests, install Chromium through Playwright.

```sh
npx playwright install chromium
npm run test:e2e
```

The test suite verifies the [full CommonMark specification and official examples](tests/fixtures/commonmark/README.md). Each example must produce the exact official HTML and retain its Markdown through a Rich-to-Raw switch. The browser tests open every example as a note and check the preview through the document menu.

The macOS workflow also builds the app and tests opening documents through Finder.

</details>
