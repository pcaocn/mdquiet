import MarkdownIt from "markdown-it";
import mark from "markdown-it-mark";
import { Compartment, Facet, type EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { Tree } from "@lezer/common";
import { EditorView, WidgetType } from "@codemirror/view";
import { disk } from "../workspace/ipc";

// Use one inline renderer in prose and table cells. Raw HTML stays text.
const md = new MarkdownIt({ html: false }).use(mark);
const escape = md.utils.escapeHtml;
md.renderer.rules.link_open = (tokens, i) => {
  const href = String(tokens[i].attrGet("href") ?? "");
  return '<span class="md-link" title="' + escape(href) + '">';
};
md.renderer.rules.link_close = () => "</span>";
md.renderer.rules.image = (tokens, i, options, env, renderer) => {
  const token = tokens[i];
  const alt = renderer.renderInlineAsText(token.children ?? [], options, env);
  const src = String(token.attrGet("src") ?? "");
  return (
    '<span class="md-image" data-source="' +
    escape(src) +
    '" title="' +
    escape(src) +
    '">' +
    escape(alt || src || "Image") +
    "</span>"
  );
};

export const imageContext = new Compartment();
export const imageNote = Facet.define<string | null, string | null>({
  combine: (values) => values[0] ?? null,
});

type References = {
  source: string;
  env: NonNullable<Parameters<typeof md.renderInline>[1]>;
};
const cached = new WeakMap<Tree, References>();
export function references(state: EditorState): References {
  const tree = syntaxTree(state);
  const found = cached.get(tree);
  if (found) return found;
  const definitions: string[] = [];
  tree.iterate({
    enter(n) {
      if (n.name === "LinkReference")
        definitions.push(state.doc.sliceString(n.from, n.to));
      return (
        n.name === "Document" ||
        n.name === "BulletList" ||
        n.name === "OrderedList" ||
        n.name === "ListItem" ||
        n.name === "Blockquote"
      );
    },
  });
  const source = definitions.join("\n\n");
  const env = {};
  if (source) md.parse(source, env);
  const result = { source, env };
  cached.set(tree, result);
  return result;
}

export function inlineHTML(source: string, state: EditorState) {
  return md.renderInline(source, references(state).env);
}

export function loadImages(parent: HTMLElement, view: EditorView) {
  const note = view.state.facet(imageNote);
  for (const holder of parent.querySelectorAll<HTMLElement>(".md-image")) {
    const src = holder.dataset.source!;
    const show = (url: string) => {
      const img = document.createElement("img");
      img.alt = holder.textContent ?? "";
      img.onload = () => {
        holder.replaceChildren(img);
        view.requestMeasure();
      };
      img.src = url;
    };
    if (/^data:image\/(?:png|gif|jpeg|webp);base64,/i.test(src)) show(src);
    else if (note && src && !/^(?:[a-z][a-z0-9+.-]*:|[/#?])/i.test(src)) {
      try {
        const relative = decodeURIComponent(src.split(/[?#]/)[0]);
        void disk
          .image(note, relative)
          .then((bytes) => {
            const reader = new FileReader();
            reader.onload = () => show(String(reader.result));
            reader.readAsDataURL(
              new Blob([bytes], {
                type:
                  "image/" +
                  (/\.jpe?g$/i.test(relative)
                    ? "jpeg"
                    : relative.split(".").pop()!.toLowerCase()),
              }),
            );
          })
          .catch(() => {});
      } catch {
        /* Invalid URL escape. Keep the authored image label. */
      }
    }
  }
}

export class InlineWidget extends WidgetType {
  constructor(
    readonly html: string,
    readonly note: string | null,
  ) {
    super();
  }
  eq(other: InlineWidget) {
    return this.html === other.html && this.note === other.note;
  }
  toDOM(view: EditorView) {
    const span = document.createElement("span");
    span.innerHTML = this.html;
    loadImages(span, view);
    return span;
  }
  ignoreEvent() {
    return false;
  }
}
