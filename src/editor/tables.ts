import {
  StateEffect,
  StateField,
  type EditorState,
  type Range,
} from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";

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

// Render only recognized inline styles. Everything else stays literal text.
function appendInline(
  parent: HTMLElement,
  node: SyntaxNode,
  state: EditorState,
) {
  let at = node.from;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    parent.append(state.doc.sliceString(at, child.from));
    const tag = {
      StrongEmphasis: "strong",
      Emphasis: "em",
      InlineCode: "code",
    }[child.name];
    if (tag) {
      const element = document.createElement(tag);
      appendInline(element, child, state);
      parent.append(element);
    } else if (child.name !== "EmphasisMark" && child.name !== "CodeMark") {
      parent.append(
        state.doc.sliceString(
          child.name === "Escape" ? child.from + 1 : child.from,
          child.to,
        ),
      );
    }
    at = child.to;
  }
  parent.append(state.doc.sliceString(at, node.to));
}

class TableWidget extends WidgetType {
  constructor(
    readonly node: SyntaxNode,
    readonly source: string,
  ) {
    super();
  }
  eq(other: TableWidget) {
    return this.node.from === other.node.from && this.source === other.source;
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
          appendInline(cells[column], part, state);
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
    return tr.docChanged ||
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
