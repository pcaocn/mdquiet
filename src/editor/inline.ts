import MarkdownIt from "markdown-it";
import mark from "markdown-it-mark";
import { Compartment, Facet, type EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { Tree } from "@lezer/common";
import { EditorView, WidgetType } from "@codemirror/view";
import { disk } from "../workspace/ipc";

// Interpret only the two inline HTML forms supported by the editor.
const md = new MarkdownIt({ html: true }).use(mark);
const escape = md.utils.escapeHtml;
export const htmlBreak = /^<br\s*\/?\s*>$/i;
md.renderer.rules.html_inline = (tokens, i) => {
  const html = tokens[i].content;
  if (htmlBreak.test(html)) return "<br>";
  if (html.startsWith("<!--") && html.endsWith("-->")) return "";
  return escape(html);
};
md.renderer.rules.link_open = (tokens, i) => {
  const href = String(tokens[i].attrGet("href") ?? "");
  return (
    '<a class="md-link" href="' +
    escape(href) +
    '" title="' +
    escape(href) +
    '">'
  );
};
md.renderer.rules.link_close = () => "</a>";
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

export function wireInline(parent: HTMLElement, view: EditorView) {
  for (const link of parent.querySelectorAll<HTMLAnchorElement>("a.md-link")) {
    link.onmousedown = (e) => e.stopPropagation();
    link.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      link.dispatchEvent(
        new CustomEvent("mdquiet-follow-link", {
          bubbles: true,
          detail: link.getAttribute("href"),
        }),
      );
    };
    link.onauxclick = (e) => e.preventDefault();
  }
  const note = view.state.facet(imageNote);
  for (const holder of parent.querySelectorAll<HTMLElement>(".md-image")) {
    const src = holder.dataset.source!;
    const alt = holder.textContent ?? "";
    const show = (url: string, failed?: () => void) => {
      const img = document.createElement("img");
      img.alt = alt;
      img.referrerPolicy = "no-referrer";
      img.onload = () => {
        holder.replaceChildren(img);
        view.requestMeasure();
      };
      if (failed) img.onerror = failed;
      img.src = url;
    };
    if (/^data:image\/(?:png|gif|jpeg|webp);base64,/i.test(src)) show(src);
    else if (/^https?:\/\//i.test(src)) {
      const load = document.createElement("button");
      load.type = "button";
      load.textContent = "Load image";
      load.setAttribute("aria-label", "Load image: " + alt);
      load.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        load.disabled = true;
        show(src, () => {
          load.disabled = false;
          load.textContent = "Retry image";
        });
      };
      holder.append(" ", load);
    } else if (note && src && !/^(?:[a-z][a-z0-9+.-]*:|[/#?])/i.test(src)) {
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
    wireInline(span, view);
    return span;
  }
  ignoreEvent(event: Event) {
    return (
      event.target instanceof Element &&
      !!event.target.closest("a.md-link, .md-image button")
    );
  }
}
