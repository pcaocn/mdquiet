import { expect, test } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import examples from "../tests/fixtures/commonmark/0.31.2.json" with { type: "json" };
import { desktop } from "./desktop";

for (const section of new Set(examples.map((item) => item.section))) {
  test("CommonMark notebook — " + section, async ({ page }) => {
    test.setTimeout(180_000);
    const cases = examples.filter((item) => item.section === section);
    const paths = cases.map((item) => item.example + ".md");
    const root = await mkdtemp(join(tmpdir(), "mdquiet-spec-"));
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        /CodeMirror plugin crashed/i.test(message.text())
      )
        errors.push(message.text());
    });
    try {
      await Promise.all(
        cases.map((item, i) => writeFile(join(root, paths[i]), item.markdown)),
      );
      await desktop(page, root, [], paths);
      for (const [i, item] of cases.entries()) {
        await test.step("example " + item.example, async () => {
          await page
            .getByTitle(paths[i], { exact: true })
            .dispatchEvent("click");
          await expect(page.locator(".crumb")).toHaveAttribute(
            "title",
            join(root, paths[i]),
          );
          await page
            .getByRole("button", { name: "Document actions" })
            .dispatchEvent("click");
          await page
            .getByRole("button", { name: "CommonMark preview" })
            .dispatchEvent("click");
          const html = await page
            .locator(".commonmark-html code")
            .textContent();
          expect(html).toBe(item.html);

          // Independently derive the expected passive reading DOM from the
          // official HTML using the browser. Never insert the reference into the page.
          const expected = await page.evaluate((html) => {
            const template = document.createElement("template");
            template.innerHTML = html;
            const root = template.content;
            const walker = document.createTreeWalker(
              root,
              NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_PROCESSING_INSTRUCTION,
            );
            const nonContent = [];
            while (walker.nextNode()) nonContent.push(walker.currentNode);
            for (const node of nonContent) node.parentNode!.removeChild(node);
            for (const el of root.querySelectorAll("script, style"))
              el.remove();
            for (const el of root.querySelectorAll("*")) {
              if (
                el instanceof HTMLUnknownElement ||
                el.localName.includes("-") ||
                el.localName === "textarea"
              ) {
                el.replaceWith(...el.childNodes);
                continue;
              }
              for (const attr of [...el.attributes]) {
                if (
                  ["alt", "title", "start", "colspan", "rowspan"].includes(
                    attr.name,
                  )
                )
                  el.setAttribute(attr.name, attr.value.trim());
                else el.removeAttribute(attr.name);
              }
            }
            return template.innerHTML;
          }, item.html);
          expect(
            await page
              .getByRole("article", { name: "Rendered Markdown" })
              .innerHTML(),
          ).toBe(expected);
          await page
            .getByRole("button", { name: "Close dialog" })
            .dispatchEvent("click");
        });
      }
      expect(errors).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}
