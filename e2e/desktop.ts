import type { Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export async function desktop(
  page: Page,
  root: string,
  openedUrls: string[] = [],
  paths = ["spec.md", "other.md"],
) {
  await page.exposeFunction(
    "native",
    async (cmd: string, args: Record<string, string>) => {
      const path = args.path;
      switch (cmd) {
        case "notebook":
          return {
            root,
            paths,
            recent: [root],
            config: {},
          };
        case "read_note": {
          const raw = await readFile(path, "utf8");
          return { path, raw, revision: digest(raw) };
        }
        case "read_note_image":
          return [...(await readFile(join(root, args.relative)))];
        case "save_note": {
          const raw = await readFile(path, "utf8"),
            revision = digest(raw);
          if (revision !== args.base)
            return { kind: "conflict", disk: { path, raw, revision } };
          await writeFile(path, args.raw);
          return { kind: "saved", revision: digest(args.raw) };
        }
        case "open_web_link":
          openedUrls.push(args.url);
          return;
        case "take_opened":
          return [];
        default:
          if (cmd.startsWith("plugin:")) return 1;
          throw Error("Unexpected command " + cmd);
      }
    },
  );
  // Exercise the complete webview UI with real temporary files at the IPC boundary.
  await page.addInitScript(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: {
          currentWindow: { label: "main" },
          currentWebview: { label: "main" },
        },
        transformCallback: () => 1,
        invoke: async (cmd: string, args: unknown) => {
          const value = await (
            window as unknown as { native: Function }
          ).native(cmd, args);
          return cmd === "read_note_image"
            ? new Uint8Array(value).buffer
            : value;
        },
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
    });
  });
  await page.goto("/");
}
