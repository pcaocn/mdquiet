import { Compartment, EditorState, Prec, type Range } from "@codemirror/state";
import {
  EditorView,
  Decoration,
  ViewPlugin,
  keymap,
  highlightActiveLine,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import {
  markdown,
  commonmarkLanguage,
  insertNewlineContinueMarkupCommand,
} from "@codemirror/lang-markdown";
import { Table, TaskList } from "@lezer/markdown";
import {
  syntaxTree,
  ensureSyntaxTree,
  syntaxHighlighting,
  defaultHighlightStyle,
} from "@codemirror/language";
import { search, searchKeymap } from "@codemirror/search";
import { linter, lintKeymap, type Diagnostic } from "@codemirror/lint";
import { richTables } from "./tables";
import { decode } from "./format";

export const mode = new Compartment();
export const assists = new Compartment();
export type Options = { lists: boolean; fences: boolean; hints: boolean };
export const defaults: Options = { lists: true, fences: true, hints: true };

function decorations(view: EditorView) {
  const ranges: Range<Decoration>[] = [];
  const { state } = view;
  const selected = state.selection.ranges.map((r) => [
    state.doc.lineAt(r.from).from,
    state.doc.lineAt(r.to).to,
  ]);
  const tree = syntaxTree(state);
  for (const visible of view.visibleRanges)
    tree.iterate({
      from: visible.from,
      to: visible.to,
      enter(n) {
        const { from, to, name } = n;
        if (name === "Table") return false;
        if (from === to) return;
        if (/^ATXHeading[1-6]$/.test(name)) {
          ranges.push(
            Decoration.line({
              class: "heading heading-" + name.slice(-1),
            }).range(state.doc.lineAt(from).from),
          );
        } else if (
          name === "StrongEmphasis" ||
          name === "Emphasis" ||
          name === "InlineCode"
        ) {
          ranges.push(Decoration.mark({ class: "md-" + name }).range(from, to));
        } else if (name === "CodeText") {
          ranges.push(Decoration.mark({ class: "md-code" }).range(from, to));
        }
        if (
          ["HeaderMark", "EmphasisMark", "CodeMark"].includes(name) &&
          !selected.some(([a, b]) => a <= to && b >= from)
        ) {
          ranges.push(Decoration.replace({}).range(from, to));
        }
      },
    });
  return Decoration.set(ranges, true);
}
const rich = ViewPlugin.define(
  (view) => ({
    decorations: decorations(view),
    update(u: import("@codemirror/view").ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        syntaxTree(u.startState) !== syntaxTree(u.state)
      )
        this.decorations = decorations(u.view);
    },
  }),
  { decorations: (p) => p.decorations },
);
export function presentation(isRich: boolean) {
  return isRich
    ? [richTables, rich, highlightActiveLine()]
    : EditorView.editorAttributes.of({ class: "raw-mode" });
}

export function completeFence(view: EditorView) {
  const { state } = view;
  if (
    view.composing ||
    !state.selection.main.empty ||
    state.selection.ranges.length !== 1
  )
    return false;
  const line = state.doc.lineAt(state.selection.main.head);
  const spec = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line.text);
  if (!spec || line.to !== state.selection.main.head) return false;
  const tree = ensureSyntaxTree(state, state.doc.length, 40);
  let node = tree?.resolveInner(line.from + spec[1].length + 1, 1);
  while (node && node.name !== "FencedCode") node = node.parent ?? undefined;
  if (
    !node ||
    state.doc.lineAt(node.from).number !== line.number ||
    node.getChildren("CodeMark").length > 1
  )
    return false;
  view.dispatch({
    changes: {
      from: line.to,
      insert: "\n" + spec[1] + "\n" + spec[1] + spec[2],
    },
    selection: { anchor: line.to + 1 + spec[1].length },
    userEvent: "input",
  });
  return true;
}
export function writing(
  options: Options,
  config: Record<string, unknown> = {},
) {
  const keys = [];
  if (options.fences) keys.push({ key: "Enter", run: completeFence });
  if (options.lists)
    keys.push({
      key: "Enter",
      run: insertNewlineContinueMarkupCommand({ nonTightLists: false }),
    });
  return [
    Prec.high(keymap.of(keys)),
    options.hints
      ? linter(
          async (view) => {
            const doc = view.state.doc;
            const { lint } = await import("markdownlint/sync");
            if (view.state.doc !== doc || view.composing) return [];
            const findings = lint({
              strings: { note: doc.toString() },
              config: { default: false, MD018: true, ...config },
            }).note;
            const result: Diagnostic[] = [];
            for (const issue of findings) {
              const line = doc.line(issue.lineNumber),
                fix = issue.fixInfo;
              const from = Math.min(
                line.to,
                line.from + (issue.errorRange?.[0] ?? 1) - 1,
              );
              const offset = fix?.editColumn ?? 1,
                target = doc.line(fix?.lineNumber ?? issue.lineNumber);
              result.push({
                from,
                to: Math.min(
                  line.to,
                  from + (issue.errorRange?.[1] ?? line.length),
                ),
                severity: "info",
                message: issue.ruleNames.includes("MD018")
                  ? "This renders as plain text. Add a space to make it a heading."
                  : issue.ruleDescription,
                actions:
                  fix && (fix.deleteCount ?? 0) >= 0
                    ? [
                        {
                          name: "Fix",
                          apply(v) {
                            if (v.state.doc === doc)
                              v.dispatch({
                                changes: {
                                  from: target.from + offset - 1,
                                  to:
                                    target.from +
                                    offset -
                                    1 +
                                    (fix.deleteCount ?? 0),
                                  insert: fix.insertText ?? "",
                                },
                              });
                          },
                        },
                      ]
                    : undefined,
              });
            }
            return result;
          },
          { delay: 650 },
        )
      : [],
  ];
}
export function documentState(
  raw: string,
  isRich: boolean,
  options: Options = defaults,
  config: Record<string, unknown> = {},
) {
  const format = decode(raw);
  return EditorState.create({
    doc: format.text,
    extensions: [
      format.extension,
      history(),
      markdown({
        base: commonmarkLanguage,
        extensions: [TaskList, Table],
        addKeymap: false,
      }),
      mode.of(presentation(isRich)),
      assists.of(writing(options, config)),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      search({ top: true }),
      keymap.of([
        ...searchKeymap,
        ...lintKeymap,
        ...historyKeymap,
        ...defaultKeymap,
      ]),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({
        "aria-label": "Markdown document",
        spellcheck: "false",
      }),
    ],
  });
}
export function headings(state: EditorState) {
  const result: { title: string; at: number; level: number }[] = [];
  const tree =
    ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state);
  tree.iterate({
    enter(n) {
      const m = /^(?:ATX|Setext)Heading([1-6])$/.exec(n.name);
      if (m)
        result.push({
          title: state.doc
            .lineAt(n.from)
            .text.replace(/^ {0,3}#{1,6}\s+/, "")
            .trim(),
          at: n.from,
          level: Number(m[1]),
        });
    },
  });
  return result;
}
export function currentSection(state: EditorState) {
  const list = headings(state),
    at = state.selection.main.head;
  const item = list.filter((h) => h.at <= at).at(-1);
  const end =
    list.find(
      (h) => h.at > (item?.at ?? -1) && (!item || h.level <= item.level),
    )?.at ?? state.doc.length;
  return state.sliceDoc(item?.at ?? 0, end);
}
