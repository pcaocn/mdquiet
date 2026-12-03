// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { renderCommonMark } from "../src/editor/commonmark";
import { documentState, mode, presentation } from "../src/editor/markdown";
import { encode } from "../src/editor/format";
import examples from "./fixtures/commonmark/0.31.2.json";

test("the complete fixture is the unmodified CommonMark 0.31.2 corpus", () => {
  const bytes = readFileSync("tests/fixtures/commonmark/0.31.2.json");
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(
    "d431b29d97b6f73e69d547109cf5081578fac931e72afe95639ebe766c1b2a20",
  );
  expect(examples.map((item) => item.example)).toEqual(
    Array.from({ length: 652 }, (_, i) => i + 1),
  );
});

test("every numbered example in the full specification matches the JSON fixture", () => {
  const spec = readFileSync("tests/fixtures/commonmark/0.31.2.txt", "utf8");
  expect(createHash("sha256").update(spec).digest("hex")).toBe(
    "bfef4ddc97276b6ab6c2a28ace48478e35b1c50e60cde9f517ab8ab030aa3b82",
  );
  const blocks = spec.matchAll(
    /^`{32} example\n([\s\S]*?)^\.\n([\s\S]*?)^`{32}$/gm,
  );
  const pairs = Array.from(blocks, ([, markdown, html]) => [
    markdown.replaceAll("→", "\t"),
    html.replaceAll("→", "\t"),
  ]);
  expect(pairs).toEqual(examples.map(({ markdown, html }) => [markdown, html]));
});

test.each(examples)("CommonMark $example — $section", ({ markdown, html }) => {
  const view = new EditorView({ state: documentState(markdown, true) });
  try {
    expect(renderCommonMark(view.state.doc.toString())).toBe(html);
    view.dispatch({ effects: mode.reconfigure(presentation(false)) });
    expect(encode(view.state, false)).toBe(markdown);
  } finally {
    view.destroy();
  }
});

test("line endings, null replacement and Unicode code points (§2.1 and §2.3)", () => {
  for (const end of ["\n", "\r", "\r\n"]) {
    const source = "🌱\u0000é" + end + end + "e\u0301" + end;
    expect(renderCommonMark(source)).toBe("<p>🌱�é</p>\n<p>e\u0301</p>\n");
    const state = documentState(source, true);
    expect(renderCommonMark(state.doc.toString())).toBe(
      renderCommonMark(source),
    );
    expect(encode(state, false)).toBe(source);
  }
});

test("the strict preview treats editor extensions as ordinary text", () => {
  expect(
    renderCommonMark("| A | B |\n|---|---|\n\n- [x] ~~done~~ ==today=="),
  ).toBe(
    "<p>| A | B |\n|---|---|</p>\n<ul>\n<li>[x] ~~done~~ ==today==</li>\n</ul>\n",
  );
});
