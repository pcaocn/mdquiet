import { test, expect } from "@playwright/test";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desktop } from "./desktop";
const mod = process.platform === "darwin" ? "Meta" : "Control";
const documentEnd =
  process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End";
test("edit across views, find, save, and reopen another file in the global mode", async ({
  page,
}) => {
  const root = await mkdtemp(join(tmpdir(), "mdquiet-e2e-")),
    p = join(root, "spec.md");
  const raw = "\uFEFF# Design\r\nretry old\nretry once  ";
  try {
    await writeFile(p, raw);
    await writeFile(join(root, "other.md"), "another file");
    await desktop(page, root);
    await page.getByRole("button", { name: "spec.md", exact: true }).click();
    const editor = page.getByLabel("Markdown document");
    await editor.click();
    await page.keyboard.press(documentEnd);
    await page.keyboard.type("changed");
    await page.getByRole("button", { name: "Raw", exact: true }).click();
    await page.keyboard.press(mod + "+z");
    await expect(editor).not.toContainText("changed");
    await page.keyboard.press(mod + "+Shift+z");
    await expect(editor).toContainText("changed");
    await page.keyboard.press(mod + "+s");
    await expect.poll(() => readFile(p, "utf8")).toBe(raw + "changed");
    await page.keyboard.press(mod + "+f");
    const find = page.locator(".cm-search input[name=search]");
    await find.fill("retry");
    await find.press("Enter");
    await find.press("Enter");
    await find.press("Escape");
    await expect(find).toHaveCount(0);
    await expect(editor).toBeFocused();
    await page.reload();
    await page.getByRole("button", { name: "other.md", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Raw", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("conflict dialog shows both copies and draft survives restart", async ({
  page,
}) => {
  const root = await mkdtemp(join(tmpdir(), "mdquiet-e2e-")),
    path = join(root, "spec.md");
  try {
    await writeFile(path, "original");
    await writeFile(join(root, "other.md"), "other");
    await desktop(page, root);
    await page.getByRole("button", { name: "spec.md", exact: true }).click();
    await page.getByLabel("Markdown document").click();
    await page.keyboard.press(documentEnd);
    await page.keyboard.type(" local");
    await writeFile(path, "external edit");
    await page.getByRole("button", { name: "Review changes" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("external edit");
    await expect(dialog).toContainText("original local");
    expect(await readFile(path, "utf8")).toBe("external edit");
    await page.reload();
    await expect(page.getByLabel("Markdown document")).toContainText(
      "original local",
    );
    await expect(
      page.getByRole("button", { name: "Review changes" }),
    ).toBeVisible();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("ten-thousand-line note supports a heading quick fix and a literal code paste", async ({
  page,
}) => {
  const root = await mkdtemp(join(tmpdir(), "mdquiet-large-")),
    path = join(root, "spec.md");
  const text =
    "##Results\n\n~~~sh\n\n~~~\n" +
    Array.from({ length: 9995 }, (_, i) => "line " + i).join("\n");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await writeFile(path, text);
    await desktop(page, root);
    const start = Date.now();
    await page.getByRole("button", { name: "spec.md", exact: true }).click();
    const editor = page.getByLabel("Markdown document");
    await expect(editor).toContainText("##Results");
    console.log("10k-line click to visible text:", Date.now() - start, "ms");
    const problem = page.locator(".cm-lintRange").first();
    await expect(problem).toBeVisible();
    await problem.hover();
    await page.getByRole("button", { name: /Action: Fix/ }).click();
    await expect(editor).toContainText("## Results");
    await editor.locator(".cm-line").nth(3).click();
    const snippet = "  echo '# tag'\n\n    echo '**literal**'";
    await editor.evaluate((el, content) => {
      const clipboard = new DataTransfer();
      clipboard.setData("text/plain", content);
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: clipboard,
        }),
      );
    }, snippet);
    await page.keyboard.press(mod + "+s");
    await expect.poll(() => readFile(path, "utf8")).toContain(snippet);
    expect(errors).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("toolbar toggles the effective theme and remembers the choice after restart", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Dark mode", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const paper = () =>
    page.locator("main").evaluate((el) => getComputedStyle(el).backgroundColor);
  const dark = await paper();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(await paper()).not.toBe(dark);
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  expect(await paper()).toBe(dark);
  await page.getByRole("button", { name: "Document actions" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  const appearance = page.getByLabel("Appearance");
  await expect(appearance).toHaveValue("dark");
  await appearance.selectOption("system");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("dark caret and multiline selection remain visible across editing modes and notes", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const root = await mkdtemp(join(tmpdir(), "mdquiet-selection-"));
  const source =
    "Check the **output**.\nKeep this line selected.\nInclude `inline code` and ==a highlight==.\nLast line.";
  try {
    await writeFile(join(root, "spec.md"), source);
    await writeFile(join(root, "other.md"), "Another note.");
    await desktop(page, root);
    await page.getByTitle("spec.md", { exact: true }).click();
    const editor = page.getByLabel("Markdown document");
    const toggle = page.getByRole("button", { name: "Dark mode" });
    const caret = () =>
      editor.evaluate((el) => getComputedStyle(el).caretColor);
    for (const mode of ["Rich", "Raw"]) {
      await page.getByRole("button", { name: mode, exact: true }).click();
      await expect.poll(caret).toBe("rgb(244, 255, 249)");
      await editor.press(mod === "Meta" ? "Meta+ArrowUp" : "Control+Home");
      for (let i = 0; i < 3; i++) await editor.press("Shift+ArrowDown");
      expect(
        await editor.evaluate(() => window.getSelection()?.toString()),
      ).toContain("Keep this line selected.");
      const selection = await editor
        .locator(".cm-line")
        .nth(1)
        .evaluate((el) => {
          const style = getComputedStyle(el, "::selection");
          return [style.color, style.backgroundColor];
        });
      expect(selection).toEqual([
        "rgb(255, 255, 255)",
        "rgba(57, 113, 159, 0.99)",
      ]);
      // WebKit can report the requested CSS color and paint a much darker one.
      const line = await editor.locator(".cm-line").nth(1).screenshot();
      const bluePixels = await page.evaluate(async (png) => {
        const image = new Image();
        image.src = "data:image/png;base64," + png;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (
            Math.abs(data[i] - 57) < 4 &&
            Math.abs(data[i + 1] - 113) < 4 &&
            Math.abs(data[i + 2] - 159) < 4
          )
            count++;
        }
        return count;
      }, line.toString("base64"));
      expect(bluePixels).toBeGreaterThan(100);
    }
    await editor.press(mod + "+f");
    const find = page.locator(".cm-search input[name=search]");
    await find.fill("");
    await find.pressSequentially("line");
    await find.press("Enter");
    await expect(editor.locator(".cm-searchMatch-selected")).toHaveCSS(
      "background-color",
      "rgb(244, 205, 135)",
    );
    await expect(
      editor.locator(".cm-searchMatch:not(.cm-searchMatch-selected)").first(),
    ).toHaveCSS("outline-color", "rgb(228, 183, 105)");
    await find.press("Escape");
    await toggle.click();
    expect(await caret()).not.toBe("rgb(244, 255, 249)");
    await page.getByTitle("other.md", { exact: true }).click();
    await toggle.click();
    await page.getByTitle("spec.md", { exact: true }).click();
    await expect.poll(caret).toBe("rgb(244, 255, 249)");
    expect(await readFile(join(root, "spec.md"), "utf8")).toBe(source);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Rich renders the comparison table and cell edits preserve the source", async ({
  page,
}) => {
  const root = await mkdtemp(join(tmpdir(), "mdquiet-table-"));
  const path = join(root, "spec.md");
  const source = [
    '| | quick ("End") | highscore ("Home") |',
    "| --- | --- | --- |",
    "| Score per game (mean) | 4,726,478 | **5,666,758** |",
    "| Lines per game | **31,943** | 25,941 |",
    "| Tetrises per game | 11.9 | **308.6** |",
    "| Points per line | 148 | **218** |",
    "| Early deaths (died under 3,000 lines) | **0/100** | 6/100 |",
  ].join("\r\n");
  try {
    await writeFile(path, source);
    await desktop(page, root);
    await page.getByRole("button", { name: "spec.md", exact: true }).click();
    const table = page.getByRole("table");
    await expect(table.getByRole("columnheader")).toHaveText([
      "",
      'quick ("End")',
      'highscore ("Home")',
    ]);
    await expect(table.getByRole("row")).toHaveCount(6);
    await expect(table.getByRole("cell")).toHaveCount(15);
    await expect(table.locator("strong")).toHaveText([
      "5,666,758",
      "31,943",
      "308.6",
      "218",
      "0/100",
    ]);
    await page.getByRole("button", { name: "Raw", exact: true }).click();
    await expect(table).toHaveCount(0);
    await expect(page.locator(".cm-line")).toHaveText(source.split("\r\n"));
    await page.getByRole("button", { name: "Rich", exact: true }).click();
    await table.getByRole("cell", { name: "4,726,478", exact: true }).click();
    await expect(table).toHaveCount(0);
    await page.keyboard.type("~");
    await page.keyboard.press("Escape");
    await expect(
      table.getByRole("cell", { name: "~4,726,478", exact: true }),
    ).toBeVisible();
    await page.keyboard.press(mod + "+s");
    await expect
      .poll(() => readFile(path, "utf8"))
      .toBe(source.replace("4,726,478", "~4,726,478"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const theme of ["light", "dark"] as const) {
  for (const width of [620, 1060]) {
    test(`technical note rendering and editable source in ${theme} at ${width}px`, async ({
      page,
    }, testInfo) => {
      const root = await mkdtemp(join(tmpdir(), "mdquiet-render-"));
      const file = join(root, "spec.md");
      const source = await readFile("tests/fixtures/rendering.md", "utf8");
      const raw = "\uFEFF" + source.replaceAll("\n", "\r\n");
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      try {
        await writeFile(file, raw);
        await writeFile(
          join(root, "trace.png"),
          Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ZkAAAAASUVORK5CYII=",
            "base64",
          ),
        );
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize({
          width,
          height: 800,
        });
        await desktop(page, root);
        await page
          .getByRole("button", { name: "spec.md", exact: true })
          .click();
        const editor = page.getByLabel("Markdown document");
        const scroll = page.locator(".cm-scroller");
        await expect(editor.locator(".heading-2").first()).toHaveText(
          "Setext heading",
        );
        const sizes = await Promise.all(
          [1, 2, 3, 4, 5, 6].map((i) =>
            editor
              .locator(".heading-" + i)
              .first()
              .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
          ),
        );
        expect(sizes).toEqual([...new Set(sizes)].sort((a, b) => b - a));
        await expect(
          editor.locator(".md-link").filter({ hasText: "datasheet" }),
        ).toHaveAttribute("title", "https://example.org/part");
        await expect(
          editor.locator(".md-link").filter({ hasText: "reference" }),
        ).toHaveAttribute("title", "https://example.org/guide");
        const contrast = await editor
          .locator(".md-link")
          .first()
          .evaluate((el) => {
            const luminance = (rgb: string) => {
              const channels = rgb
                .match(/[\d.]+/g)!
                .slice(0, 3)
                .map((v) => {
                  const c = Number(v) / 255;
                  return c <= 0.04045
                    ? c / 12.92
                    : ((c + 0.055) / 1.055) ** 2.4;
                });
              return (
                channels[0] * 0.2126 +
                channels[1] * 0.7152 +
                channels[2] * 0.0722
              );
            };
            const a = luminance(getComputedStyle(el).color);
            const b = luminance(
              getComputedStyle(el.closest("main")!).backgroundColor,
            );
            return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          });
        expect(contrast).toBeGreaterThanOrEqual(4.5);
        await expect(editor).toContainText("an escaped * and 10 < 20");
        await expect(editor.locator(".md-Strikethrough")).toHaveCSS(
          "text-decoration-line",
          "line-through",
        );
        await expect(editor.locator(".md-quote-line").first()).toContainText(
          "differential",
        );
        const box = editor.getByRole("checkbox", { name: "Incomplete task" });
        await box.click();
        await expect(
          editor.getByRole("checkbox", { checked: true }),
        ).toHaveCount(2);
        await page.keyboard.press(mod + "+s");
        await expect
          .poll(() => readFile(file, "utf8"))
          .toBe(raw.replace("[ ] Repeat", "[x] Repeat"));
        await page.keyboard.press(mod + "+z");
        await page.keyboard.press(mod + "+s");
        await expect.poll(() => readFile(file, "utf8")).toBe(raw);
        await scroll.evaluate((el) => (el.scrollTop = 680));
        await expect(editor.getByRole("separator")).toHaveCount(1);
        await expect(
          editor.locator(".md-code-line").filter({ hasText: "printf" }),
        ).toContainText("**literal** | a > b");
        await expect(
          editor.locator(".md-code-line").filter({ hasText: "indented" }),
        ).toContainText("indented **literal**");
        const table = editor.getByRole("table");
        await expect(table.locator("s")).toHaveText("44");
        await expect(table.locator(".md-link")).toHaveAttribute(
          "title",
          "https://example.org/guide",
        );
        await expect(table.locator("th").last()).toHaveCSS(
          "text-align",
          "right",
        );
        expect(
          await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        ).toBe(true);
        // CodeMirror mounts only the visible portion of long notes.
        const trace = editor.getByRole("img", { name: "Scope trace" });
        await trace.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await expect(trace).toBeInViewport();
        const missing = editor
          .locator(".md-image")
          .filter({ hasText: "Unavailable plot" });
        await missing.scrollIntoViewIfNeeded();
        await expect(missing).toBeInViewport();
        await testInfo.attach(theme + "-rendering", {
          body: await page.screenshot(),
          contentType: "image/png",
        });
        await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight));
        await expect(editor).toContainText("<span>literal HTML</span>");
        await expect(
          editor.locator(".md-code-line").filter({ hasText: "A --> B" }),
        ).toHaveCount(1);
        await page.getByRole("button", { name: "Raw", exact: true }).click();
        await expect(
          editor.locator(".md-table,.md-image,.md-task"),
        ).toHaveCount(0);
        await page.getByRole("button", { name: "Rich", exact: true }).click();
        expect(await readFile(file, "utf8")).toBe(raw);
        expect(errors).toEqual([]);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
}

test("formatting sample renders on open and survives a Raw round trip", async ({
  page,
}) => {
  const root = await mkdtemp(join(tmpdir(), "mdquiet-sample-"));
  const file = join(root, "spec.md");
  const source = await readFile("tests/fixtures/formatting-sample.md", "utf8");
  try {
    await writeFile(file, source);
    await desktop(page, root);
    await page.getByRole("button", { name: "spec.md", exact: true }).click();
    const editor = page.getByLabel("Markdown document");
    await expect(editor.locator(".heading-1")).toContainText(
      "This is a heading 1",
    );
    await expect(editor.locator(".heading-2")).toHaveText(
      "This is a heading 2",
    );
    await expect(editor.locator(".md-StrongEmphasis").first()).toHaveText(
      "Bold text",
    );
    await expect(editor.locator(".md-Emphasis").first()).toHaveText(
      "Italic text",
    );
    const combined = editor
      .getByText("Bold and italic text", { exact: true })
      .last();
    await expect(combined).toHaveCSS("font-style", "italic");
    await expect(combined).toHaveCSS("font-weight", "700");
    await expect(
      editor.getByText("Striked out text", { exact: true }),
    ).toHaveCSS("text-decoration-line", "line-through");
    await expect(editor.getByRole("checkbox", { checked: true })).toHaveCount(
      1,
    );
    await editor.getByRole("checkbox", { checked: false }).click();
    await page.keyboard.press(mod + "+s");
    await expect
      .poll(() => readFile(file, "utf8"))
      .toBe(source.replace("[ ]", "[x]"));
    await page.keyboard.press(mod + "+z");
    await page.keyboard.press(mod + "+s");
    await expect.poll(() => readFile(file, "utf8")).toBe(source);
    await expect(
      editor.locator(".md-code-line").filter({ hasText: "$.facebox" }),
    ).toHaveText("    $.facebox({div:'#foo'})");
    const table = editor.getByRole("table");
    await expect(table.getByRole("columnheader")).toHaveText([
      "First name",
      "Last name",
    ]);
    await expect(table.getByRole("cell")).toHaveText([
      "Max",
      "Planck",
      "Marie",
      "Curie",
    ]);
    const highlight = editor
      .locator("mark")
      .filter({ hasText: "Highlighted text" });
    await expect(highlight).toHaveText("Highlighted text");
    const lightColor = await highlight.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(lightColor).not.toBe("rgba(0, 0, 0, 0)");
    await page.getByRole("button", { name: "Dark mode" }).click();
    expect(
      await highlight.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe(lightColor);
    await page.getByRole("button", { name: "Raw", exact: true }).click();
    await expect(editor.locator(".cm-line")).toHaveText(source.split("\n"));
    await page.getByRole("button", { name: "Rich", exact: true }).click();
    await expect(highlight).toBeVisible();
    await expect(table).toBeVisible();
    expect(await readFile(file, "utf8")).toBe(source);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("portable notebook links open notes, web links use macOS and remote images load on request", async ({
  page,
}) => {
  const root = await mkdtemp(join(tmpdir(), "mdquiet-portable-"));
  const source = [
    "# Notebook",
    "",
    "[First target](Field%20notes.md#bench-results)",
    "[Second target](<Field notes.md>)",
    "[Web reference][ref]",
    "",
    "[ref]: https://example.org/report",
    "",
    "![Plot](https://example.org/plot.png)",
    "",
    "| File |",
    "| --- |",
    "| [From table](<Field notes.md>) |",
  ].join("\n");
  const urls: string[] = [];
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ZkAAAAASUVORK5CYII=",
    "base64",
  );
  const events: string[] = [];
  try {
    const file = join(root, "spec.md");
    await writeFile(file, source);
    await writeFile(
      join(root, "Field notes.md"),
      "# Measurements\n\n## Bench results\n\nProbe calibrated.",
    );
    await page.route("https://example.org/plot.png", (route) => {
      events.push(route.request().url());
      return route.fulfill({ contentType: "image/png", body: bytes });
    });
    await desktop(page, root, urls);
    await page.getByRole("button", { name: "spec.md", exact: true }).click();
    const editor = page.getByLabel("Markdown document");
    expect(events).toEqual([]);
    await editor.getByRole("button", { name: "Load image: Plot" }).click();
    await expect(editor.getByRole("img", { name: "Plot" })).toBeVisible();
    expect(events).toHaveLength(1);
    await editor.getByRole("link", { name: "Web reference" }).press("Enter");
    await expect.poll(() => urls).toEqual(["https://example.org/report"]);
    for (const name of ["First target", "Second target", "From table"]) {
      await editor.getByRole("link", { name, exact: true }).click();
      await expect(editor).toContainText("Probe calibrated.");
      if (name === "First target")
        await expect(editor.locator(".cm-activeLine")).toContainText(
          "Bench results",
        );
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(
        editor.getByRole("link", { name, exact: true }),
      ).toBeAttached();
    }
    expect(await readFile(file, "utf8")).toBe(source);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
