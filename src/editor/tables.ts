import {
  StateEffect,
  StateField,
  type EditorState,
  type Range,
} from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";

import { imageNote, inlineHTML, loadImages, references } from "./inline";

const editTable = StateEffect.define<number | null>();
const editing = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects)
      if (effect.is(editTable)) return effect.value;
    if (!tr.selection && !tr.docChanged) return value;
    if (value !== null) value = tr.changes.mapPos(value);
    const head = tr.state.selection.main.head;
    let node: SyntaxNode | null = syntaxTree(tr.state).resolveInner(head, -1);
    while (node && node.name !== "Table") node = node.parent;
    if (node && (value === node.from || (head < node.to && head > node.from)))
      return node.from;
    return value !== null && value === head ? value : null;
  },
});

class TableWidget extends WidgetType {
  constructor(
    readonly node: SyntaxNode,
    readonly source: string,
    readonly definitions: string,
    readonly note: string | null,
  ) {
    super();
  }
  eq(other: TableWidget) {
    return (
      this.node.from === other.node.from &&
      this.source === other.source &&
      this.definitions === other.definitions &&
      this.note === other.note
    );
  }
  toDOM(view: EditorView) {
    const { state } = view;
    const wrapper = document.createElement("div");
    wrapper.className = "md-table";
    wrapper.contentEditable = "false";
    const table = wrapper.appendChild(document.createElement("table"));
    const divider = this.node.getChild("TableDelimiter")!;
    const alignments = state.doc
      .sliceString(divider.from, divider.to)
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((cell) => {
        const left = cell.trimStart().startsWith(":"),
          right = cell.trimEnd().endsWith(":");
        return right ? (left ? "center" : "right") : "left";
      });
    const head = table.createTHead(),
      body = table.createTBody();
    for (let row = this.node.firstChild; row; row = row.nextSibling) {
      if (row.name !== "TableHeader" && row.name !== "TableRow") continue;
      const header = row.name === "TableHeader";
      const tr = (header ? head : body).insertRow();
      const rowStart = row.from;
      const cells = alignments.map((align) => {
        const cell = tr.appendChild(
          document.createElement(header ? "th" : "td"),
        );
        if (header) cell.scope = "col";
        cell.style.textAlign = align;
        cell.dataset.pos = String(rowStart);
        return cell;
      });
      let column = 0;
      for (let part = row.firstChild; part; part = part.nextSibling) {
        if (part.name === "TableDelimiter") {
          if (part.from !== row.from) column++;
          if (cells[column]) cells[column].dataset.pos = String(part.to);
        } else if (part.name === "TableCell" && cells[column]) {
          cells[column].dataset.pos = String(part.from);
          cells[column].innerHTML = inlineHTML(
            state.doc.sliceString(part.from, part.to).replace(/\\\|/g, "|"),
            state,
          );
        }
      }
    }
    table.title = "Click a cell to edit its Markdown";
    wrapper.onclick = (event) => {
      const cell = (event.target as Element).closest<HTMLElement>("[data-pos]");
      if (!cell) return;
      view.dispatch({
        effects: editTable.of(this.node.from),
        selection: { anchor: Number(cell.dataset.pos) },
      });
      view.focus();
    };
    loadImages(wrapper, view);
    return wrapper;
  }
}

function renderedTables(state: EditorState) {
  const ranges: Range<Decoration>[] = [];
  const active = state.field(editing);
  syntaxTree(state).iterate({
    enter(n) {
      if (n.name !== "Table")
        return n.type.is("Block") || n.name === "Document";
      if (
        n.from !== active &&
        !state.selection.ranges.some(
          (r) => !r.empty && r.from < n.to && r.to > n.from,
        )
      ) {
        ranges.push(
          Decoration.replace({
            block: true,
            widget: new TableWidget(
              n.node,
              state.doc.sliceString(n.from, n.to),
              references(state).source,
              state.facet(imageNote),
            ),
          }).range(n.from, n.to),
        );
      }
      return false;
    },
  });
  return Decoration.set(ranges);
}
const tableDecorations = StateField.define({
  create: renderedTables,
  update(value, tr) {
    const expandedSelectionMoved =
      tr.selection &&
      [tr.startState.selection, tr.state.selection].some((s) =>
        s.ranges.some((r) => !r.empty),
      );
    return tr.startState.facet(imageNote) !== tr.state.facet(imageNote) ||
      tr.docChanged ||
      expandedSelectionMoved ||
      tr.startState.field(editing, false) !== tr.state.field(editing) ||
      syntaxTree(tr.startState) !== syntaxTree(tr.state)
      ? renderedTables(tr.state)
      : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const richTables = [
  editing,
  tableDecorations,
  keymap.of([
    {
      key: "Escape",
      run(view) {
        if (view.state.field(editing) === null) return false;
        view.dispatch({ effects: editTable.of(null) });
        return true;
      },
    },
    {
      key: "Enter",
      run(view) {
        if (
          view.state.field(editing) !== null ||
          !view.state.selection.main.empty
        )
          return false;
        const at = view.state.selection.main.head;
        let found = false;
        view.state.field(tableDecorations).between(at, at, (from, to) => {
          if (from <= at && at <= to) {
            view.dispatch({ effects: editTable.of(from) });
            found = true;
          }
        });
        return found;
      },
    },
  ]),
];

// A mismatched header is parsed as a paragraph. Inspect that case, leaving
// valid tables, fenced examples and escaped pipes to the Markdown parser.
export function tableHeaderHints(state: EditorState) {
  const hints: import("@codemirror/lint").Diagnostic[] = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== "Paragraph")
        return node.name === "Document" || node.type.is("Block");
      const header = state.doc.lineAt(node.from);
      if (header.to >= node.to || !header.text.includes("|")) return false;
      const divider = state.doc.line(header.number + 1);
      if (!divider.text.includes("|")) return false;
      const cells = (text: string) =>
        text
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|");
      const rules = cells(divider.text);
      if (!rules.every((s) => /^\s*:?-+:?\s*$/.test(s))) return false;
      const unescaped = header.text.replace(/\\./g, "x");
      if (!unescaped.includes("|")) return false;
      const columns = cells(unescaped).length;
      if (columns !== rules.length) {
        hints.push({
          from: header.from,
          to: header.to,
          severity: "info",
          message: `Table header has ${columns} columns and the separator has ${rules.length}. Give both rows the same number of columns.`,
        });
      }
      return false;
    },
  });
  return hints;
}
