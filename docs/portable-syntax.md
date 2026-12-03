# Portable Markdown coverage

Open [portable-syntax.md](../tests/fixtures/portable-syntax.md) in Rich view to try the examples. Open its containing folder as a notebook to follow the link to the companion note. Raw shows the authored characters. In Rich view, moving the cursor into a passage reveals its editing syntax.

The audit follows the topics in Obsidian’s [basic syntax](https://obsidian.md/help/syntax) and [advanced syntax](https://obsidian.md/help/advanced-syntax). Core syntax follows [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/). Tables, tasks and strikethrough are the existing [GFM extensions](https://github.github.com/gfm/). Plain double-equals highlighting is a previously requested mdquiet extension.

| Guide topic | What the tests exercise in mdquiet |
| --- | --- |
| Paragraphs, line breaks and spaces | Blank lines, soft continuations, two trailing spaces, a trailing backslash, inline HTML breaks and nonbreaking spaces. The editable Rich view displays soft breaks as line endings, a CommonMark-permitted presentation. Source spaces and blank lines survive a mode switch. |
| Headings | All six ATX levels and the existing Setext regression. |
| Inline formatting and escaping | Asterisks and underscores for bold and italics, nested and combined styles, escaped punctuation, an escaped ordered-list period, code spans, strikeout and plain highlights. |
| Internal and external Markdown links | Relative notebook files, heading fragments, URL-encoded spaces and angle-bracket destinations containing spaces. Reference links, autolinks and links in table cells use the same interaction. Browser tests check relative navigation, Back, keyboard activation and the handoff to the native URL-opening command. |
| Local and external images | The regular suite covers local images and missing-file labels. A remote image shows a **Load image** button. The browser test serves a known PNG and verifies the request happens on activation and the bitmap appears. |
| Quotes, lists and tasks | Lazy quote continuation and nested quotes, all three bullet markers, ordered lists using a period or closing parenthesis, non-one starts, mixed nesting, checked and unchecked tasks, toggle/save/undo. |
| Horizontal rules | Asterisks, underscores and hyphens, including longer runs and space-separated markers. |
| Code | Inline spans with literal backticks, indented blocks, backtick and tilde fences, longer outer fences and mixed nested-fence examples. JavaScript info strings select JavaScript token coloring. Other language labels keep the literal block. |
| Comments and HTML | Inline and multiline HTML comments hide until editing. Text after the closing marker stays visible. Plain HTML breaks work in prose and table cells. General raw HTML is displayed as source. |
| Tables | Optional outer pipes, short delimiter rows, unequal source widths, left/center/right alignment, formatted cells, links, escaped pipes in text and code, missing cells and empty headers. |

**Outside this pass.** Footnotes (named, numbered, multiline and inline), Mermaid and math belong to extensions beyond CommonMark. A Mermaid fence still behaves as an ordinary code block. Obsidian wikilinks, embeds, vault URIs, image-size suffixes, color-emoji highlights, callouts, custom task states, diagram-to-note links and percent-sign comments have no special behavior. Obsidian menus, sorting controls, keyboard bindings and Reading view preferences are app features.

[Editor assertions](../tests/portable-syntax.test.ts) check the rendered document and Raw round trips. [Browser tests](../e2e/desktop.spec.ts) exercise the application with temporary notebook files.

For conformance testing, open **Document actions → CommonMark preview**. The [full specification and example corpus](../tests/fixtures/commonmark/README.md) cover all 652 official examples across 26 sections. The editable Rich view uses CodeMirror decorations and also supports tables, tasks, strikethrough and highlights.
