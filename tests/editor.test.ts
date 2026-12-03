// @vitest-environment jsdom
import { expect, test } from "vitest";
import { EditorView } from "@codemirror/view";
import { undo, redo } from "@codemirror/commands";
import {
  documentState,
  mode,
  presentation,
  completeFence,
  headings,
  currentSection,
} from "../src/editor/markdown";
import { tableHeaderHints } from "../src/editor/tables";
import { encode } from "../src/editor/format";
import { Session, type Backup, type Outcome } from "../src/workspace/session";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("real file: Rich edit → Raw → undo → redo → save preserves unrelated bytes", () => {
  const dir = mkdtempSync(join(tmpdir(), "mdquiet-")),
    path = join(dir, "example.md");
  const original = "\uFEFF# Title\r\nold word  \nlast";
  writeFileSync(path, original);
  const view = new EditorView({
    state: documentState(readFileSync(path, "utf8"), true),
  });
  try {
    view.dispatch({ changes: { from: 8, to: 11, insert: "new" } });
    view.dispatch({ effects: mode.reconfigure(presentation(false)) });
    expect(undo(view)).toBe(true);
    expect(encode(view.state, true)).toBe(original);
    expect(redo(view)).toBe(true);
    writeFileSync(path, encode(view.state, true));
    expect(readFileSync(path)).toEqual(
      Buffer.from(original.replace("old", "new")),
    );
  } finally {
    view.destroy();
    rmSync(dir, { recursive: true });
  }
});
test("second editor writes before autosave; disk and recoverable draft remain available for diff", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mdquiet-")),
    path = join(dir, "note.md");
  let backup: Backup | null = null;
  writeFileSync(path, "base");
  try {
    const state = documentState("base", true);
    const s = new Session(
      path,
      path,
      "base",
      state,
      false,
      async (p, base, raw) => {
        const disk = readFileSync(p, "utf8");
        if (disk !== base)
          return {
            kind: "conflict",
            disk: { path: p, revision: disk, raw: disk },
          };
        writeFileSync(p, raw);
        return { kind: "saved", revision: raw };
      },
      (v) => {
        backup = v;
      },
      () => {},
      10,
    );
    s.edit(
      state.update({ changes: { from: 0, to: 4, insert: "local" } }).state,
    );
    writeFileSync(path, "external");
    await new Promise((r) => setTimeout(r, 40));
    expect(s.conflict?.raw).toBe("external");
    expect(backup).toMatchObject({ raw: "local" });
    expect(readFileSync(path, "utf8")).toBe("external");
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("an edit during an in-flight save uses the acknowledged revision", async () => {
  const written: string[] = [];
  let finish!: (v: Outcome) => void;
  const s = new Session(
    "a",
    "a",
    "initial",
    documentState("", true),
    false,
    async (_p, base, raw) => {
      written.push(base + " " + raw);
      return written.length === 1
        ? new Promise((r) => (finish = r))
        : { kind: "saved", revision: "v2" };
    },
    () => {},
    () => {},
  );
  s.edit(s.state.update({ changes: { from: 0, insert: "A" } }).state);
  const wait = s.flush();
  s.edit(s.state.update({ changes: { from: 1, insert: "B" } }).state);
  finish({ kind: "saved", revision: "v1" });
  await wait;
  expect(written).toEqual(["initial A", "v1 AB"]);
  expect(s.dirty).toBe(false);
});
test("headings exclude fenced examples and section copy includes nested headings", () => {
  const text = "# A\n### B\n~~~\n# code\n~~~\n# C";
  const state = documentState(text, true);
  expect(headings(state).map((h) => h.title)).toEqual(["A", "B", "C"]);
  expect(currentSection(state)).toBe(text.slice(0, text.indexOf("# C")));
});
test("fence completion at opening fence only", () => {
  for (const [raw, expected] of [
    ["~~~ts", true],
    ["~~~ts\ncode\n~~~", false],
  ] as const) {
    const view = new EditorView({ state: documentState(raw, true) });
    view.dispatch({ selection: { anchor: 5 } });
    expect(completeFence(view)).toBe(expected);
    if (expected) expect(view.state.doc.toString()).toBe("~~~ts\n\n~~~");
    view.destroy();
  }
});

test("mixed separators survive inserts, deletions and grouped undo", () => {
  const raw = "one\r\ntwo\nthree\rfour";
  const view = new EditorView({ state: documentState(raw, false) });
  try {
    view.dispatch({
      changes: { from: 3, to: 4, insert: "" },
      userEvent: "delete.backward",
    });
    view.dispatch({
      changes: { from: 6, to: 7, insert: "" },
      userEvent: "delete.backward",
    });
    while (undo(view)) {}
    expect(encode(view.state, false)).toBe(raw);
  } finally {
    view.destroy();
  }
});
test("a failed save leaves edits recoverable and allows a retry", async () => {
  let writes = 0,
    backup: Backup | null = null;
  const doc = documentState("old", false);
  const session = new Session(
    "id",
    "note.md",
    "old",
    doc,
    false,
    async () => {
      if (++writes === 1) throw Error("disk full");
      return { kind: "saved", revision: "ok" };
    },
    (v) => {
      backup = v;
    },
    () => {},
  );
  session.edit(doc.update({ changes: { from: 3, insert: " text" } }).state);
  await session.flush();
  expect(session.error).toContain("disk full");
  expect(session.dirty).toBe(true);
  expect(backup).toMatchObject({ raw: "old text" });
  await session.flush();
  expect(session.dirty).toBe(false);
  expect(backup).toBe(null);
});

test("switching notes while autosave is pending keeps writes attached to each file", async () => {
  const { Workspace } = await import("../src/workspace/workspace");
  const { disk } = await import("../src/workspace/ipc");
  const { vi } = await import("vitest");
  const written = new Map<string, string>();
  const spy = vi
    .spyOn(disk, "write")
    .mockImplementation(async (path, _base, raw) => {
      written.set(path, raw);
      return { kind: "saved", revision: raw };
    });
  const host = document.createElement("div");
  const ws = new Workspace(() => {});
  const unmount = ws.mount(host);
  try {
    const first = ws.make("A", "/book/a.md", "a"),
      second = ws.make("B", "/book/b.md", "b");
    ws.activate(first);
    ws.view!.dispatch({ changes: { from: 1, insert: " one" } });
    ws.activate(second);
    ws.view!.dispatch({ changes: { from: 1, insert: " two" } });
    await ws.close();
    expect(Object.fromEntries(written)).toEqual({
      "/book/a.md": "A one",
      "/book/b.md": "B two",
    });
  } finally {
    unmount();
    spy.mockRestore();
    localStorage.clear();
  }
});

test("pasted tables respect alignment, escaped pipes and missing cells, and fenced examples stay literal", () => {
  const source = [
    "Left | Center | Right",
    ":--- | :---: | ---:",
    "a\\|b | *middle* | `code`",
    "last | |",
    "",
    "```md",
    "| example |",
    "| --- |",
    "```",
  ].join("\n");
  const view = new EditorView({ state: documentState("", true) });
  try {
    view.dispatch({
      changes: { from: 0, insert: source },
      selection: { anchor: source.length },
      userEvent: "input.paste",
    });
    expect(view.dom.querySelectorAll("table")).toHaveLength(1);
    const rows = view.dom.querySelectorAll("tr");
    expect([...rows[0].cells].map((c) => c.style.textAlign)).toEqual([
      "left",
      "center",
      "right",
    ]);
    expect([...rows[1].cells].map((c) => c.textContent)).toEqual([
      "a|b",
      "middle",
      "code",
    ]);
    expect(rows[1].querySelector("em")?.textContent).toBe("middle");
    expect(rows[1].querySelector("code")?.textContent).toBe("code");
    expect([...rows[2].cells].map((c) => c.textContent)).toEqual([
      "last",
      "",
      "",
    ]);
  } finally {
    view.destroy();
  }
});

test("reference edits refresh table and prose together; ordered lists use their authored start", () => {
  const source =
    "\nSee [spec][doc].\n\n| Link |\n| --- |\n| [spec][doc] |\n\n[doc]: /v1\n\n3. one\n1. two\n\n~~~\n# literal\n";
  const view = new EditorView({ state: documentState(source, true) });
  try {
    const destinations = () =>
      [...view.dom.querySelectorAll(".md-link")].map((el) =>
        el.getAttribute("title"),
      );
    expect(destinations()).toEqual(["/v1", "/v1"]);
    const from = source.indexOf("/v1");
    view.dispatch({ changes: { from, to: from + 3, insert: "/v2" } });
    expect(destinations()).toEqual(["/v2", "/v2"]);
    expect(view.dom.textContent).toContain("4. two");
    expect(
      view.dom.querySelector(".md-code-line")?.parentElement?.textContent,
    ).toContain("# literal");
    expect(view.dom.querySelector(".heading-1")).toBeNull();
  } finally {
    view.destroy();
  }
});

test("highlights work inside emphasis, links and cells while code and escapes stay literal", () => {
  const source = [
    "",
    "**==bold==** and [==label==](https://example.org)",
    "",
    "| Header |",
    "| --- |",
    "| ==cell== |",
    "",
    "`==code==` and \\==escaped==",
    "",
    "~~~~",
    "==literal==",
    "~~~~",
    "",
    "Setext",
    "======",
    "",
    "== unfinished",
    "",
  ].join("\n");
  const view = new EditorView({ state: documentState(source, true) });
  try {
    expect(
      [...view.dom.querySelectorAll("mark")].map((el) => el.textContent),
    ).toEqual(["bold", "label", "cell"]);
    const pos = source.indexOf("bold");
    view.dispatch({ selection: { anchor: pos } });
    expect(view.dom.querySelector(".md-StrongEmphasis")?.textContent).toContain(
      "==bold==",
    );
    expect(view.state.doc.toString()).toBe(source);
  } finally {
    view.destroy();
  }
});

test("table hints explain an annotated header and ignore fenced and escaped pipes", () => {
  const header = "| First name | Last name | (not working for table)";
  const divider = "| ---------- | --------- |";
  const source = [
    header,
    divider,
    "| Marie | Curie |",
    "",
    "`````js",
    header,
    divider,
    "`````",
    "",
    "| First\\|name | Last |",
    divider,
  ].join("\n");
  expect(tableHeaderHints(documentState(source, true))).toEqual([
    {
      from: 0,
      to: header.length,
      severity: "info",
      message:
        "Table header has 3 columns and the separator has 2. Give both rows the same number of columns.",
    },
  ]);
});
