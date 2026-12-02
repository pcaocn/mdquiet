import { EditorState, StateEffect, StateField } from "@codemirror/state";
import { invertedEffects } from "@codemirror/commands";

const restoreBreaks = StateEffect.define<readonly string[]>();
const breaks = StateField.define<readonly string[]>({
  create: () => [],
  update(current, tr) {
    const restored = tr.effects.filter((e) => e.is(restoreBreaks)).at(-1);
    if (restored) return restored.value;
    if (!tr.docChanged) return current;
    let changedBreaks = false;
    tr.changes.iterChanges((from, to, _a, _b, inserted) => {
      if (
        inserted.lines > 1 ||
        tr.startState.doc.lineAt(from).number !==
          tr.startState.doc.lineAt(to).number
      )
        changedBreaks = true;
    });
    if (!changedBreaks) return current;
    const next: string[] = [];
    let previous = 0;
    tr.changes.iterChanges((from, to, _a, _b, inserted) => {
      const first = tr.startState.doc.lineAt(from).number - 1;
      const last = tr.startState.doc.lineAt(to).number - 1;
      for (let i = previous; i < first; i++) next.push(current[i]);
      for (let i = 0; i < inserted.lines - 1; i++)
        next.push(
          current[first + Math.min(i, Math.max(0, last - first - 1))] ??
            current[first - 1] ??
            "\n",
        );
      previous = last;
    });
    return next.concat(current.slice(previous));
  },
});

export function decode(raw: string) {
  const bom = raw.startsWith("\uFEFF");
  const text = bom ? raw.slice(1) : raw;
  const endings = text.match(/\r\n|\n|\r/g) ?? [];
  return {
    bom,
    text: text.replace(/\r\n|\r/g, "\n"),
    extension: [
      breaks.init(() => endings),
      invertedEffects.of((tr) =>
        tr.docChanged ? [restoreBreaks.of(tr.startState.field(breaks))] : [],
      ),
    ],
  };
}

export function encode(state: EditorState, bom: boolean) {
  const endings = state.field(breaks);
  let index = 0;
  return (
    (bom ? "\uFEFF" : "") +
    state.doc.toString().replace(/\n/g, () => endings[index++] ?? "\n")
  );
}
