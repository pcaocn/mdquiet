# Rich view rendering review

The [test note](../tests/fixtures/rendering.md) combines technical prose, nested structures, a command example, a results table, and images. It runs through the same editor as a normal file. The comparisons below use the reference apps’ published examples and editing documentation. The visual checks and screenshots come from running mdquiet.

| Reference | Behavior used for comparison | Decision for mdquiet |
| --- | --- | --- |
| [Obsidian Live Preview](https://help.obsidian.md/edit-and-read) and [basic formatting](https://help.obsidian.md/syntax) | Markup gives way to formatted text while editing. Moving the cursor into formatted text reveals its source. | Keep a single editable document. Reveal inline markup on the active line. Click a table cell to edit the underlying table. |
| [Joplin Markdown Guide](https://joplinapp.org/help/apps/markdown/) | Its rendered examples show nested lists, working checkboxes, fenced code and the effect of alignment markers in tables. | Give these constructs distinct treatments, allow a checkbox edit to be undone, and apply the same inline formatting to prose and cells. |
| [VS Code Markdown preview](https://code.visualstudio.com/docs/languages/markdown#_markdown-preview) | Preview tracks the source. Selecting an element can take the writer back to its Markdown. | Keep Raw and Rich on one selection and undo history. Preserve authored whitespace, literal commands, and the original file bytes. |

## The same note before and after

| Before | After |
| --- | --- |
| ![Before the review, showing raw links, weak contrast, and literal task markers](images/rich-before.png) | ![After the review, showing legible link labels, a nested quote, and task checkboxes](images/rich-after.png) |

## Findings and coverage

| Element | Finding and behavior |
| --- | --- |
| Headings | Setext headings lacked a visual level, and levels four through six looked alike. Both heading syntaxes now use the same six-level scale. |
| Paragraphs and breaks | The editable view keeps authored lines and blank lines. Explicit backslash breaks hide the backslash away from the cursor. Literal escapes and character entities display their text. |
| Inline text and links | Bold, italics, strikeout, code spans, link labels, reference links and angle-bracket autolinks render in prose and tables. Hover over a link label to inspect its destination. Activate a link to follow it. Click the surrounding line or use Raw to edit its destination. Reference definitions remain visible as subdued source. |
| Lists, tasks and quotes | Bullets and nesting are visible. Ordered lists count from the first marker. Task markers become checkboxes. Clicking one changes a single character. Quoted passages have a margin rule that also marks nested quotes. |
| Rules and code blocks | Thematic breaks draw a horizontal rule. Fenced and indented code have a continuous background, including blank lines. A fence’s language appears as a label. Markdown punctuation inside code stays literal. |
| Tables | Coverage includes an empty first header, missing cells, long values, escaped pipes, per-column alignment and inline content. The original score-comparison regression also checks saving an edit with CRLF endings. |
| Images | Relative PNG, JPEG, GIF and WebP images up to 16 MiB can display from an open notebook. A missing local image shows its label. Choose **Load image** for a remote HTTP(S) image. PNG, JPEG, GIF and WebP data URLs can display directly. |
| Appearance and width | Theme colors apply to Markdown tokens and links. The test checks six heading sizes, link contrast, table overflow, and source fidelity at 620 and 1060 pixels in light and dark mode. |

HTML line breaks render and HTML comments hide away from the active passage. Other raw HTML stays visible as text. Math notation and Mermaid fences stay editable as source. Relative Markdown links open inside the selected notebook. Web links open in the system browser.

The browser suite opens a temporary note, checks its rendered elements, toggles a task, undoes it, saves, switches views, and compares the original bytes. It attaches a screenshot for each theme and width. The same cases can run with Chromium or WebKit.
