import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  Plus,
  Search,
} from "lucide-react";
import { disk, type Hit } from "./workspace/ipc";
import { remember, setting, Workspace } from "./workspace/workspace";
import { headings } from "./editor/markdown";

export const basename = (p: string) => p.split("/").at(-1) ?? p;
export const relative = (p: string, root: string | null) =>
  root && p.startsWith(root + "/") ? p.slice(root.length + 1) : p;
interface Branch {
  folders: Map<string, Branch>;
  files: string[];
}
function branch(): Branch {
  return { folders: new Map(), files: [] };
}
export function Tree({
  w,
  context,
}: {
  w: Workspace;
  context: (path: string) => void;
}) {
  const { root, paths } = w.notebook;
  const [closed, setClosed] = useState<string[]>(() =>
    setting("collapsed." + root, []),
  );
  const tree = useMemo(() => {
    const top = branch();
    for (const path of paths) {
      const parts = path.split("/");
      parts.pop();
      let node = top;
      for (const part of parts) {
        if (!node.folders.has(part)) node.folders.set(part, branch());
        node = node.folders.get(part)!;
      }
      node.files.push(path);
    }
    return top;
  }, [paths]);
  function toggle(path: string) {
    const list = closed.includes(path)
      ? closed.filter((p) => p !== path)
      : [...closed, path];
    setClosed(list);
    remember("collapsed." + root, list);
  }
  function render(
    node: Branch,
    prefix: string,
    depth: number,
  ): React.ReactNode {
    return (
      <>
        {[...node.folders].map(([name, child]) => {
          const path = prefix + name + "/",
            open = !closed.includes(path),
            Caret = open ? ChevronDown : ChevronRight;
          return (
            <div key={path}>
              <button
                className="row"
                style={{ paddingLeft: 8 + depth * 15 }}
                aria-expanded={open}
                onClick={() => toggle(path)}
              >
                <Caret size={13} />
                <Folder size={16} />
                <span>{name}</span>
              </button>
              {open && render(child, path, depth + 1)}
            </div>
          );
        })}
        {node.files.map((p) => {
          const full = root + "/" + p;
          return (
            <button
              className={
                "row file " + (w.active.path === full ? "selected" : "")
              }
              style={{ paddingLeft: 26 + depth * 15 }}
              key={p}
              title={p}
              onClick={() => void w.run(() => w.open(full))}
              onContextMenu={(e) => {
                e.preventDefault();
                context(full);
              }}
            >
              <FileText size={15} />
              <span>{basename(p)}</span>
            </button>
          );
        })}
      </>
    );
  }
  return <div className="tree">{render(tree, "", 0)}</div>;
}
export type FinderMode = "quick" | "search" | "heading";
function fuzzy(query: string, text: string) {
  const q = query.toLowerCase(),
    t = text.toLowerCase();
  if (!q || t.includes(q)) return true;
  let i = 0;
  for (const c of t) {
    if (c === q[i]) i++;
  }
  return i === q.length;
}
export function Finder({
  w,
  type,
  close,
}: {
  w: Workspace;
  type: FinderMode;
  close: () => void;
}) {
  const [q, setQ] = useState(""),
    [index, select] = useState(0),
    [hits, setHits] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(false);
  const root = w.notebook.root;
  useEffect(() => {
    if (type !== "search" || !root || !q.trim()) {
      setHits([]);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setHits([]);
    const t = setTimeout(() => {
      disk
        .search(q, w.all)
        .then((v) => {
          if (alive) setHits(v);
        })
        .catch((e) => {
          if (alive) {
            w.message = String(e);
            w.notify();
          }
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, 160);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [type, root, q, w]);
  const items: {
    key: string;
    label: string;
    detail: string;
    run: () => unknown;
  }[] = [];
  if (type === "quick") {
    const known = w.notebook.paths.map((p) => root + "/" + p);
    for (const path of [
      ...new Set([
        ...w.recent.filter((p) => !root || known.includes(p)),
        ...known,
      ]),
    ]) {
      const short = relative(path, root);
      if (!fuzzy(q, short)) continue;
      items.push({
        key: path,
        label: basename(path),
        detail: short,
        run: () => w.open(path),
      });
      if (items.length === 100) break;
    }
    if (root && q.trim() && !/[\/\\]/.test(q)) {
      const name = /\.m(?:d|arkdown)$/i.test(q) ? q : q + ".md",
        path = root + "/" + name;
      if (!known.includes(path))
        items.push({
          key: "create",
          label: "Create “" + name + "”",
          detail: "In this notebook",
          run: async () => {
            const out = await disk.write(path, null, "");
            if (out.kind === "conflict")
              throw Error("That name already exists.");
            await w.refresh();
            await w.open(path);
          },
        });
    }
  } else if (type === "heading") {
    for (const h of headings(w.active.state).filter((h) => fuzzy(q, h.title)))
      items.push({
        key: String(h.at),
        label: h.title,
        detail: "H" + h.level,
        run: () => w.activate(w.active, true, h.at),
      });
  } else
    for (const h of hits)
      items.push({
        key: h.path + ":" + h.line,
        label: h.text,
        detail: h.path + " · " + h.line,
        run: () => w.open(root + "/" + h.path, h.line),
      });
  function choose(i: number) {
    if (items[i]) {
      close();
      void w.run(async () => {
        await items[i].run();
      });
    }
  }
  return (
    <>
      <div className="findbox">
        <Search size={18} />
        <input
          autoFocus
          aria-label={
            type === "quick"
              ? "Quick Open"
              : type === "heading"
                ? "Go to Heading"
                : "Search notebook"
          }
          placeholder={
            type === "quick"
              ? "Find or create a note…"
              : type === "heading"
                ? "Go to heading…"
                : "Search notebook text…"
          }
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            select(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              select(Math.min(index + 1, items.length - 1));
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              select(Math.max(index - 1, 0));
            }
            if (e.key === "Enter") {
              e.preventDefault();
              choose(Math.max(0, index));
            }
          }}
        />
      </div>
      <div className="results">
        {items.map((item, i) => (
          <button
            key={item.key}
            className={i === index ? "current" : ""}
            onClick={() => choose(i)}
          >
            {item.key === "create" ? <Plus /> : <FileText />}
            <span>
              {item.label}
              <small>{item.detail}</small>
            </span>
          </button>
        ))}
        {!items.length && (
          <p>
            {loading
              ? "Searching…"
              : type === "search" && !root
                ? "Open a notebook to search its files."
                : q
                  ? "No matches."
                  : type === "search"
                    ? "Enter a word or phrase."
                    : "No results."}
          </p>
        )}
      </div>
    </>
  );
}
