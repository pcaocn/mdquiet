import DOMPurify from "dompurify";
import { useLayoutEffect, useMemo, useRef } from "react";
import { renderCommonMark } from "./editor/commonmark";

const readingTags = [
  "p",
  "br",
  "hr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "ul",
  "ol",
  "li",
  "pre",
  "code",
  "strong",
  "em",
  "a",
  "img",
  "b",
  "i",
  "s",
  "del",
  "ins",
  "sub",
  "sup",
  "kbd",
  "mark",
  "small",
  "div",
  "span",
  "table",
  "caption",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
];

export default function CommonMarkPreview({ source }: { source: string }) {
  const article = useRef<HTMLElement>(null);
  const html = useMemo(() => renderCommonMark(source), [source]);
  useLayoutEffect(() => {
    // A template keeps source markup inert until the passive reading copy is ready.
    const template = document.createElement("template");
    template.innerHTML = html;
    const fragment = DOMPurify.sanitize(template.content, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: readingTags,
      ALLOWED_ATTR: ["alt", "title", "start", "colspan", "rowspan"],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
    });
    article.current!.replaceChildren(fragment ?? "");
  }, [html]);
  return (
    <>
      <h2>CommonMark preview</h2>
      <article
        ref={article}
        className="commonmark-page"
        aria-label="Rendered Markdown"
      />
      <details>
        <summary>Generated HTML</summary>
        <pre className="commonmark-html">
          <code>{html}</code>
        </pre>
      </details>
    </>
  );
}
