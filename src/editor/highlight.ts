import type { MarkdownConfig } from "@lezer/markdown";

const delimiter = { resolve: "Highlight", mark: "HighlightMark" };
const punctuation = /[\p{P}\p{S}]/u;

// Use the same flanking rules as markdown-it-mark, which renders table cells and link labels.
export const highlight: MarkdownConfig = {
  defineNodes: ["Highlight", "HighlightMark"],
  parseInline: [
    {
      name: "Highlight",
      parse(cx, next, pos) {
        if (next !== 61 || cx.char(pos + 1) !== 61) return -1;
        let end = pos + 2;
        while (cx.char(end) === 61) end++;
        const before = cx.slice(Math.max(cx.offset, pos - 1), pos);
        const after = cx.slice(end, end + 1);
        const spaceBefore = !before || /\s/.test(before);
        const spaceAfter = !after || /\s/.test(after);
        const canOpen =
          !spaceAfter &&
          (!punctuation.test(after) || spaceBefore || punctuation.test(before));
        const canClose =
          !spaceBefore &&
          (!punctuation.test(before) || spaceAfter || punctuation.test(after));
        if (canOpen || canClose) {
          for (let i = pos + ((end - pos) % 2); i < end; i += 2) {
            cx.addDelimiter(delimiter, i, i + 2, canOpen, canClose);
          }
        }
        return end;
      },
    },
  ],
};
