// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { documentState, mode, presentation } from "../src/editor/markdown";
import { encode } from "../src/editor/format";

const fixture = readFileSync("tests/fixtures/portable-syntax.md", "utf8");
const sections = [
  "Prose",
  "Headings",
  "Inline formatting",
  "Links and images",
  "Quotes and lists",
  "Thematic breaks",
  "Code",
  "Tables",
];
function check(section: string, verify: (view: EditorView) => void) {
  const index = sections.indexOf(section);
  const start = fixture.indexOf("# " + section + "\n") + section.length + 3;
  const end = sections[index + 1]
    ? fixture.indexOf("# " + sections[index + 1] + "\n")
    : fixture.length;
  const source = fixture.slice(start, end);
  const view = new EditorView({ state: documentState(source, true) });
  try {
    verify(view);
    view.dispatch({ effects: mode.reconfigure(presentation(false)) });
    expect(encode(view.state, false)).toBe(source);
  } finally {
    view.destroy();
  }
}
test("paragraphs, both Markdown hard breaks, HTML breaks, entities, and inline and block comments", () =>
  check("Prose", (v) => {
    const lines = [...v.dom.querySelectorAll(".cm-line")].map(
      (l) => l.textContent,
    );
    expect(lines.slice(1, 4)).toEqual([
      "First paragraph with a soft",
      "continuation.",
      "",
    ]);
    const hardBreaks: string[] = [];
    syntaxTree(v.state).iterate({
      enter(n) {
        if (n.name === "HardBreak")
          hardBreaks.push(v.state.doc.sliceString(n.from, n.to));
      },
    });
    expect(hardBreaks).toEqual(["\\\n", "  \n"]);
    expect(v.dom.textContent).toContain("A\u00a0B");
    expect(v.dom.textContent).toContain("Beforeafter");
    expect(v.dom.textContent).toContain("Visible suffix.");
    expect(v.dom.textContent).not.toContain("editorial note");
    expect(v.dom.querySelector(".cm-line span > br")).toBeTruthy();
    v.dispatch({
      selection: { anchor: v.state.doc.toString().indexOf("inline editorial") },
    });
    expect(v.dom.textContent).toContain("<!-- inline editorial note -->");
  }));
test("all six heading levels", () =>
  check("Headings", (v) => {
    for (const [i, title] of [
      "One",
      "Two",
      "Three",
      "Four",
      "Five",
      "Six",
    ].entries())
      expect(v.dom.querySelector(".heading-" + (i + 1))?.textContent).toBe(
        title,
      );
  }));
test("asterisk and underscore emphasis, nested emphasis, combined styles, escapes and literal numbered text", () =>
  check("Inline formatting", (v) => {
    for (const text of ["bold one", "bold two", "both one", "both two"])
      expect(
        [...v.dom.querySelectorAll(".md-StrongEmphasis")].some(
          (el) => el.textContent === text,
        ),
      ).toBe(true);
    for (const text of [
      "italic one",
      "italic two",
      "italic inside",
      "both one",
      "both two",
    ])
      expect(
        [...v.dom.querySelectorAll(".md-Emphasis")].some(
          (el) => el.textContent === text,
        ),
      ).toBe(true);
    expect(v.dom.querySelector("mark")?.textContent).toBe("remember");
    expect(v.dom.querySelector(".md-Strikethrough")?.textContent).toBe(
      "discarded",
    );
    expect(v.dom.textContent).toContain(
      "*literal stars*, _literal underscore_, #hash, `tick, |pipe, ~tilde",
    );
    expect(v.dom.textContent).toContain(
      "1. This starts with a number and a period.",
    );
  }));
test("link destinations, references, autolinks and image descriptions", () =>
  check("Links and images", (v) => {
    expect(
      [...v.dom.querySelectorAll(".md-link")].map((el) =>
        el.getAttribute("href"),
      ),
    ).toEqual([
      "formatting-sample.md#this-is-a-heading-2",
      "https://github.com/pcaocn/mdquiet/issues?q=Markdown%20links",
      "https://github.com/pcaocn/mdquiet/issues?q=Markdown%20links",
      "https://spec.commonmark.org/0.31.2/",
      "https://spec.commonmark.org/0.31.2/",
    ]);
    expect(v.dom.querySelector(".md-image")?.textContent).toContain(
      "Editor screenshot",
    );
  }));
test("quote continuation and nesting; three bullet markers, both ordered delimiters, mixed and task nesting", () =>
  check("Quotes and lists", (v) => {
    expect(v.dom.querySelectorAll(".md-quote-line")).toHaveLength(3);
    expect(v.dom.querySelector(".md-nested-quote")).toBeTruthy();
    expect(v.dom.querySelectorAll(".md-bullet")).toHaveLength(4);
    expect(
      [...v.dom.querySelectorAll<HTMLInputElement>(".md-task")].map(
        (b) => b.checked,
      ),
    ).toEqual([true, false, false]);
    for (const line of [
      "3. third",
      "4. fourth",
      "1. inner ordered",
      "1. first parenthesis",
      "2. second parenthesis",
    ])
      expect(v.dom.textContent).toContain(line);
  }));
test("three thematic break characters, longer runs, and spaced variants", () =>
  check("Thematic breaks", (v) =>
    expect(v.dom.querySelectorAll("[role=separator]")).toHaveLength(9),
  ));
test("backticks inside code spans, indented blocks, optional language, and both kinds of nested fence", () =>
  check("Code", (v) => {
    expect(
      [...v.dom.querySelectorAll("code")].map((el) => el.textContent),
    ).toEqual(["literal", "a ` b"]);
    const lines = [...v.dom.querySelectorAll(".md-code-line")].map(
      (el) => el.textContent,
    );
    for (const text of [
      "    indented **literal**",
      "\tvia a tab",
      "# still code",
      "```js",
      "let inner = true;",
      "```",
    ])
      expect(lines).toContain(text);
    expect(v.dom.querySelectorAll(".heading")).toHaveLength(0);
    expect(v.dom.querySelector(".md-code-keyword")?.textContent).toBe(
      "function",
    );
  }));
test("tables with optional outer pipes, unequal widths, alignment, inline markup and escaped pipes", () =>
  check("Tables", (v) => {
    const tables = v.dom.querySelectorAll("table");
    expect(tables).toHaveLength(2);
    const rows = tables[0].rows;
    expect([...rows[0].cells].map((c) => c.style.textAlign)).toEqual([
      "left",
      "center",
      "right",
    ]);
    for (const tag of ["strong", "em", "code"])
      expect(rows[1].querySelector(tag)).toBeTruthy();
    expect(rows[2].cells[1].textContent).toBe("a|b");
    expect(rows[2].cells[2].querySelector("br")).toBeTruthy();
    expect(rows[3].cells[0].textContent).toBe("value shown");
    expect(rows[3].cells[1].querySelector("code")?.textContent).toBe("a|b");
  }));
