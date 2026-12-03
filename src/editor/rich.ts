import type { Range } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
} from "@codemirror/view";
import { htmlBreak, imageNote, InlineWidget, inlineHTML } from "./inline";

class TaskBox extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(other: TaskBox) {
    return this.checked === other.checked;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "md-task";
    box.checked = this.checked;
    box.setAttribute(
      "aria-label",
      this.checked ? "Completed task" : "Incomplete task",
    );
    box.onmousedown = (event) => event.preventDefault();
    box.onchange = () => {
      const from = view.posAtDOM(box);
      if (/^\[[ xX]\]$/.test(view.state.doc.sliceString(from, from + 3))) {
        view.dispatch({
          changes: {
            from: from + 1,
            to: from + 2,
            insert: box.checked ? "x" : " ",
          },
          userEvent: "input",
        });
      }
      view.focus();
    };
    return box;
  }
}

function decorations(view: EditorView) {
  const { state, visibleRanges } = view;
  const ranges: Range<Decoration>[] = [];
  const orderedNumbers = new Map<number, number>();
  const selected = state.selection.ranges.map((r) => [
    state.doc.lineAt(r.from).from,
    state.doc.lineAt(r.to).to,
  ]);
  const active = (from: number, to: number) =>
    selected.some(([a, b]) => a <= to && b >= from);
  const hide = (from: number, to: number, widget?: WidgetType) => {
    if (from < to) ranges.push(Decoration.replace({ widget }).range(from, to));
  };
  const lineStyle = (pos: number, cls: string) =>
    ranges.push(
      Decoration.line({ class: cls }).range(state.doc.lineAt(pos).from),
    );
  const mark = (from: number, to: number, name: string) =>
    ranges.push(Decoration.mark({ class: name }).range(from, to));
  for (const visible of visibleRanges) {
    syntaxTree(state).iterate({
      ...visible,
      enter(n) {
        const { name, from, to } = n;
        if (name === "Table" || from === to) return false;
        const line = state.doc.lineAt(from);
        const blockLines = (cls: string) => {
          const first = state.doc.lineAt(Math.max(from, visible.from)).number;
          const last = state.doc.lineAt(Math.min(to, visible.to)).number;
          for (let i = first; i <= last; i++)
            lineStyle(state.doc.line(i).from, cls);
        };
        const heading = /^(ATX|Setext)Heading([1-6])$/.exec(name);
        if (heading) {
          blockLines("heading heading-" + heading[2]);
        } else if (name === "FencedCode" || name === "CodeBlock") {
          blockLines("md-code-line");
        } else if (name === "Blockquote") {
          blockLines("md-quote-line");
        } else if (name === "Highlight") {
          ranges.push(Decoration.mark({ tagName: "mark" }).range(from, to));
        } else if (name === "LinkReference") {
          blockLines("md-definition");
          return false;
        } else if (
          name === "StrongEmphasis" ||
          name === "Emphasis" ||
          name === "Strikethrough"
        ) {
          mark(from, to, "md-" + name);
        }
        if (
          (name === "Comment" || name === "CommentBlock") &&
          !active(from, to)
        ) {
          // A block node includes text after its closing marker on the same line.
          const closingLine = state.doc.lineAt(to);
          const marker = closingLine.text.indexOf(
            "-->",
            Math.max(0, from + 4 - closingLine.from),
          );
          const end =
            marker < 0 ? to : Math.min(to, closingLine.from + marker + 3);
          const first = state.doc.lineAt(Math.max(from, visible.from)).number;
          const last = state.doc.lineAt(Math.min(end, visible.to)).number;
          for (let i = first; i <= last; i++) {
            const row = state.doc.line(i);
            if (from <= row.from && row.to <= end)
              lineStyle(row.from, "md-compact-line");
            hide(Math.max(row.from, from), Math.min(row.to, end));
          }
          return false;
        }
        if (
          name === "HTMLTag" &&
          to <= line.to &&
          !active(from, to) &&
          htmlBreak.test(state.doc.sliceString(from, to))
        ) {
          hide(from, to, new InlineWidget("<br>", null));
          return false;
        }
        if (name === "HeaderMark" && !active(from, to)) {
          if (n.node.parent?.name.startsWith("Setext")) {
            lineStyle(from, "md-compact-line");
            hide(from, to);
          } else {
            let start = from,
              end = to;
            if (from === n.node.parent?.from) {
              end += state.doc.sliceString(to, line.to).match(/^[ \t]*/)![0]
                .length;
            } else
              start -= state.doc
                .sliceString(line.from, from)
                .match(/[ \t]*$/)![0].length;
            hide(start, end);
          }
        } else if (
          name === "CodeMark" &&
          n.node.parent?.name === "FencedCode"
        ) {
          if (!active(from, to)) {
            hide(from, to);
            if (state.doc.sliceString(to, line.to).trim() === "")
              lineStyle(from, "md-fence-edge");
          }
        } else if (name === "CodeInfo") {
          mark(from, to, "md-language");
        } else if (
          name === "ListMark" &&
          !active(from, to) &&
          /^[-+*]$/.test(state.doc.sliceString(from, to))
        ) {
          const isTask = n.node.parent?.getChild("Task");
          hide(
            from,
            to,
            isTask
              ? undefined
              : new InlineWidget('<span class="md-bullet">•</span>', null),
          );
        } else if (name === "ListMark" && !active(from, to)) {
          const list = n.node.parent?.parent;
          if (list?.name === "OrderedList") {
            if (!orderedNumbers.has(from)) {
              let number = parseInt(
                state.doc.sliceString(
                  list.from,
                  Math.min(list.from + 9, list.to),
                ),
                10,
              );
              for (const item of list.getChildren("ListItem"))
                orderedNumbers.set(item.from, number++);
            }
            const number = orderedNumbers.get(from);
            if (number !== undefined)
              hide(from, to, new InlineWidget(String(number) + ".", null));
          }
        } else if (name === "InlineCode" && to > line.to) {
          mark(from, to, "md-InlineCode");
        } else if (name === "CodeMark" && !active(from, to)) {
          hide(from, to);
        } else if (name === "QuoteMark" && !active(from, to)) {
          const nested = state.doc.sliceString(line.from, from).includes(">");
          hide(
            from,
            to,
            new InlineWidget(
              nested
                ? '<span class="md-quote-mark md-nested-quote" aria-hidden="true"></span>'
                : '<span class="md-quote-mark" aria-hidden="true"></span>',
              null,
            ),
          );
        } else if (name === "HorizontalRule" && !active(from, to)) {
          hide(
            from,
            to,
            new InlineWidget(
              '<span class="md-rule" role="separator"></span>',
              null,
            ),
          );
        } else if (name === "TaskMarker" && !active(from, to)) {
          hide(
            from,
            to,
            new TaskBox(
              state.doc.sliceString(from, to).toLowerCase() === "[x]",
            ),
          );
        } else if (
          ["EmphasisMark", "StrikethroughMark", "HighlightMark"].includes(
            name,
          ) &&
          !active(from, to)
        ) {
          hide(from, to);
        } else if (
          name === "HardBreak" &&
          !active(from, from) &&
          state.doc.sliceString(from, from + 1) === "\\"
        ) {
          hide(from, from + 1);
        } else if (
          [
            "InlineCode",
            "Image",
            "Link",
            "Autolink",
            "Entity",
            "Escape",
          ].includes(name) &&
          to <= line.to
        ) {
          if (!active(from, to)) {
            hide(
              from,
              to,
              new InlineWidget(
                inlineHTML(state.doc.sliceString(from, to), state),
                state.facet(imageNote),
              ),
            );
            return false;
          }
          if (name === "InlineCode") mark(from, to, "md-InlineCode");
        }
      },
    });
  }
  return Decoration.set(ranges, true);
}

export const rich = ViewPlugin.define(
  (view) => ({
    decorations: decorations(view),
    update(u) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        u.startState.facet(imageNote) !== u.state.facet(imageNote) ||
        syntaxTree(u.startState) !== syntaxTree(u.state)
      )
        this.decorations = decorations(u.view);
    },
  }),
  { decorations: (p) => p.decorations },
);
