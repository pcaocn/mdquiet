import { HtmlRenderer, Parser } from "commonmark";

export function renderCommonMark(source: string): string {
  // This is the reference HTML. The preview separately creates a passive DOM
  // for display and exposes this exact string as selectable text.
  return new HtmlRenderer().render(new Parser().parse(source));
}
