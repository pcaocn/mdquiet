import { lazy, Suspense, useEffect, useReducer, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openSearchPanel } from "@codemirror/search";
import { diffLines } from "diff";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Folder,
  MoreHorizontal,
  Moon,
  Sun,
  PanelLeft,
  Plus,
  Search,
  X,
} from "lucide-react";
import { Workspace, remember, setting } from "./workspace/workspace";
import { disk } from "./workspace/ipc";
import { currentSection } from "./editor/markdown";
import {
  basename,
  relative,
  Tree,
  Finder,
  type FinderMode,
} from "./Navigation";

const CommonMarkPreview = lazy(() => import("./CommonMarkPreview"));

type Panel =
  | FinderMode
  | "commonmark"
  | "files"
  | "notebooks"
  | "conflict"
  | "history"
  | "rename"
  | "trash"
  | "settings"
  | null;

export function App() {
  const [, update] = useReducer((n) => n + 1, 0);
  const [w] = useState(() => new Workspace(update));
  const parent = useRef<HTMLDivElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = useState<Panel>(null),
    [sidebar, setSidebar] = useState(() => setting("sidebar", true));
  const [name, setName] = useState(""),
    [versions, setVersions] = useState<string[]>([]),
    [preview, setPreview] = useState("");
  const [revision, setRevision] = useState(""),
    [theme, setTheme] = useState(() => setting("theme", "system"));
  const [systemTheme] = useState(() =>
    matchMedia("(prefers-color-scheme: dark)"),
  );
  const [systemDark, setSystemDark] = useState(systemTheme.matches);
  useEffect(() => {
    const sync = () => setSystemDark(systemTheme.matches);
    systemTheme.addEventListener("change", sync);
    sync();
    return () => systemTheme.removeEventListener("change", sync);
  }, [systemTheme]);
  const dark = theme === "dark" || (theme === "system" && systemDark);
  function chooseTheme(value: string) {
    setTheme(value);
    remember("theme", value);
  }
  const [font, setFont] = useState(() => setting("font", 16)),
    [width, setWidth] = useState(() => setting("width", 78));
  const s = w.active,
    p = s.path,
    root = w.notebook.root;
  const run = (fn: () => unknown) =>
    void w.run(async () => {
      await fn();
    });
  const close = () => {
    setPanel(null);
    requestAnimationFrame(() => w.view?.focus());
  };
  function act(fn: () => unknown) {
    close();
    run(fn);
  }
  async function folder(recent: string | null = null) {
    if (await disk.folder(recent)) await w.refresh();
  }
  async function open() {
    const path = await disk.picker();
    if (path) await w.open(path);
  }
  async function history() {
    if (!p) return;
    setVersions(await disk.versions(p));
    setRevision("");
    setPreview("");
    setPanel("history");
  }
  useEffect(() => w.mount(parent.current!), [w]);
  useEffect(() => w.setDark(dark), [w, dark]);
  useEffect(() => {
    const cleanups: Promise<() => void>[] = [];
    if (!isTauri()) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const touched = new Set<string>();
    const consume = async () => {
      for (const path of await disk.opened()) if (alive) await w.open(path);
    };
    const init = async () => {
      cleanups.push(
        listen<string[]>("disk-change", (e) => {
          e.payload.forEach((p) => touched.add(p));
          clearTimeout(timer);
          timer = setTimeout(() => {
            const batch = [...touched];
            touched.clear();
            run(() => w.onDisk(batch));
          }, 130);
        }),
        listen("finder-open", () => run(consume)),
      );
      await Promise.all(cleanups);
      await w.refresh();
      await consume();
      for (const doc of w.sessions.values()) if (doc.path) await w.check(doc);
    };
    run(init);
    cleanups.push(
      getCurrentWindow().onCloseRequested(async (e) => {
        e.preventDefault();
        await w.run(async () => {
          await w.close();
          await getCurrentWindow().destroy();
        });
      }),
    );
    const focus = () => run(() => w.check(w.active));
    window.addEventListener("focus", focus);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("focus", focus);
      for (const p of cleanups) void p.then((unlisten) => unlisten());
    };
  }, [w]);
  useEffect(() => {
    if (panel && !dialog.current?.open) dialog.current?.showModal();
    if (!panel && dialog.current?.open) dialog.current.close();
  }, [panel]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.isComposing) return;
      const k = e.key.toLowerCase();
      if (panel) return;
      const commands: Record<string, () => unknown> = {
        s: () => w.save(),
        o: open,
        "shift+o": folder,
        n: () => w.newDraft(),
        e: () => w.setMode(!w.rich),
        k: () => setPanel("quick"),
        f: () => w.view && openSearchPanel(w.view),
        "shift+f": () => setPanel("search"),
        "shift+h": () => setPanel("heading"),
        "[": () => w.navigate(true),
        "]": () => w.navigate(false),
      };
      const action = commands[(e.shiftKey ? "shift+" : "") + k];
      if (action) {
        e.preventDefault();
        e.stopPropagation();
        run(action);
      }
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  const status =
    s.conflict !== undefined
      ? "Review external change"
      : s.error
        ? "Save needs attention"
        : s.busy
          ? "Saving…"
          : s.dirty
            ? p
              ? "Unsaved changes"
              : "Draft saved locally"
            : p
              ? "Saved"
              : "New draft";
  const [title, icon] = [
    p ? relative(p, root) : "Untitled",
    s.dirty ? null : <Check size={14} />,
  ];
  return (
    <main
      data-theme={dark ? "dark" : "light"}
      style={
        {
          "--font-size": font + "px",
          "--measure": width + "ch",
        } as React.CSSProperties
      }
    >
      <header>
        <strong>mdquiet</strong>
        <button
          title="Toggle sidebar"
          aria-label="Toggle sidebar"
          onClick={() => {
            remember("sidebar", !sidebar);
            setSidebar(!sidebar);
          }}
        >
          <PanelLeft />
        </button>
        <button
          aria-label="Back"
          disabled={!w.back.length}
          onClick={() => w.navigate(true)}
        >
          <ArrowLeft />
        </button>
        <button
          aria-label="Forward"
          disabled={!w.forward.length}
          onClick={() => w.navigate(false)}
        >
          <ArrowRight />
        </button>
        <span className="crumb" title={p ?? ""}>
          {root && p?.startsWith(root + "/") && (
            <span>{basename(root)} / </span>
          )}
          {title}
        </span>
        <div className="modes">
          {["Rich", "Raw"].map((m) => (
            <button
              key={m}
              aria-pressed={w.rich === (m === "Rich")}
              onClick={() => w.setMode(m === "Rich")}
            >
              {m}
            </button>
          ))}
        </div>
        <button
          aria-label="Dark mode"
          aria-pressed={dark}
          title={dark ? "Switch to light mode" : "Switch to dark mode"}
          onClick={() => chooseTheme(dark ? "light" : "dark")}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
        <button aria-label="Document actions" onClick={() => setPanel("files")}>
          <MoreHorizontal />
        </button>
      </header>
      <div className="body">
        {sidebar && (
          <aside>
            <button className="notebook" onClick={() => setPanel("notebooks")}>
              <Folder />
              <span>{root ? basename(root) : "Open notebook"}</span>
              <ChevronDown size={14} />
            </button>
            <button className="quick" onClick={() => setPanel("quick")}>
              <Search />
              <span>Quick Open</span>
              <kbd>⌘K</kbd>
            </button>
            <Tree
              key={root}
              w={w}
              context={(path) =>
                run(async () => {
                  await w.open(path);
                  setPanel("files");
                })
              }
            />
            <button className="new" onClick={() => w.newDraft()}>
              <Plus />
              New Draft
            </button>
          </aside>
        )}
        <section className="paper">
          <div className="editor" ref={parent} />
          {(w.message || s.error || s.conflict !== undefined) && (
            <div className="notice" role="status">
              {w.message ||
                s.error ||
                (s.conflict
                  ? "This file changed on disk."
                  : "This file was removed from disk.")}
              {s.conflict !== undefined ? (
                <button onClick={() => setPanel("conflict")}>
                  Review changes
                </button>
              ) : s.error ? (
                <button onClick={() => run(() => w.save())}>Retry</button>
              ) : null}
              {w.message && (
                <button
                  aria-label="Dismiss"
                  onClick={() => {
                    w.message = "";
                    update();
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          )}
          <footer>
            {icon}
            {status}
          </footer>
        </section>
      </div>
      <dialog
        className={panel === "commonmark" ? "commonmark-dialog" : undefined}
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          if (e.target === dialog.current) close();
        }}
      >
        <div className="dialog-inner">
          <button aria-label="Close dialog" className="close" onClick={close}>
            <X />
          </button>
          {(panel === "quick" || panel === "search" || panel === "heading") && (
            <Finder key={panel} type={panel} w={w} close={close} />
          )}
          {panel === "notebooks" && (
            <>
              <h2>Notebooks</h2>
              <div className="actions">
                <button onClick={() => act(() => folder())}>
                  Open folder…
                </button>
                <button onClick={() => act(open)}>Open file…</button>
                {w.notebook.recent.map((n) => (
                  <button key={n} onClick={() => act(() => folder(n))}>
                    {basename(n)}
                    <small>{n}</small>
                  </button>
                ))}
              </div>
            </>
          )}
          {panel === "commonmark" && (
            <Suspense fallback={<p>Opening preview…</p>}>
              <CommonMarkPreview source={s.state.doc.toString()} />
            </Suspense>
          )}
          {panel === "files" && (
            <>
              <h2>{p ? basename(p) : "Untitled"}</h2>
              <div className="actions">
                <button onClick={() => act(open)}>Open file…</button>
                <button onClick={() => act(() => folder())}>
                  Open notebook…
                </button>
                <button onClick={() => act(() => w.save())}>Save</button>
                <button onClick={() => setPanel("commonmark")}>
                  CommonMark preview
                </button>
                <button onClick={() => setPanel("heading")}>
                  Go to Heading
                </button>
                <button onClick={() => setPanel("search")}>
                  Search notebook
                </button>
                <button
                  onClick={() =>
                    act(() =>
                      navigator.clipboard.writeText(currentSection(s.state)),
                    )
                  }
                >
                  Copy Section as Markdown
                </button>
                {p && (
                  <>
                    <button
                      onClick={() =>
                        act(() =>
                          navigator.clipboard.writeText(relative(p, root)),
                        )
                      }
                    >
                      Copy {relative(p, root) === p ? "File" : "Relative"} Path
                    </button>
                    <button onClick={() => act(() => disk.show(p, false))}>
                      Reveal in Finder
                    </button>
                    <button
                      onClick={() =>
                        act(async () => {
                          await s.flush();
                          if (s.dirty) throw Error("Resolve the save first.");
                          await disk.show(p, true);
                        })
                      }
                    >
                      Open in TextEdit
                    </button>
                    <button onClick={() => run(history)}>
                      Revision history
                    </button>
                    <button
                      onClick={() => {
                        setName(basename(p));
                        setPanel("rename");
                      }}
                    >
                      Rename…
                    </button>
                    <button onClick={() => setPanel("trash")}>
                      Move to Trash…
                    </button>
                  </>
                )}
                <button onClick={() => setPanel("settings")}>Settings</button>
              </div>
            </>
          )}
          {panel === "settings" && (
            <>
              <h2>Settings</h2>
              <div className="settings">
                <label>
                  Appearance
                  <select
                    value={theme}
                    onChange={(e) => chooseTheme(e.target.value)}
                  >
                    {["system", "light", "dark"].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Text size
                  <input
                    type="range"
                    min="13"
                    max="23"
                    value={font}
                    onChange={(e) => {
                      setFont(+e.target.value);
                      remember("font", +e.target.value);
                    }}
                  />
                </label>
                <label>
                  Line width
                  <input
                    type="range"
                    min="48"
                    max="100"
                    value={width}
                    onChange={(e) => {
                      setWidth(+e.target.value);
                      remember("width", +e.target.value);
                    }}
                  />
                </label>
                {(
                  [
                    ["lists", "Continue lists and quotes"],
                    ["fences", "Complete code fences"],
                    ["hints", "Show Markdown hints"],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k}>
                    {label}
                    <input
                      type="checkbox"
                      checked={w.options[k]}
                      onChange={(e) => {
                        w.options = { ...w.options, [k]: e.target.checked };
                        remember("typing", w.options);
                        w.reconfigure();
                        update();
                      }}
                    />
                  </label>
                ))}
                <label>
                  Show ignored Markdown files
                  <input
                    type="checkbox"
                    checked={w.all}
                    onChange={(e) => {
                      w.all = e.target.checked;
                      remember("ignored", w.all);
                      run(() => w.refresh());
                    }}
                  />
                </label>
              </div>
            </>
          )}
          {panel === "rename" && p && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                act(async () => {
                  await s.flush();
                  if (s.dirty || !s.base)
                    throw Error("Resolve the save before renaming.");
                  s.path = await disk.rename(p, name, s.base);
                  w.recent = w.recent.filter((x) => x !== p);
                  w.activate(s, false);
                  await w.refresh();
                });
              }}
            >
              <h2>Rename file</h2>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <button>Rename</button>
            </form>
          )}
          {panel === "trash" && p && (
            <>
              <h2>Move {basename(p)} to Trash?</h2>
              <button
                onClick={() =>
                  act(async () => {
                    await s.flush();
                    if (s.dirty || !s.base)
                      throw Error("Resolve the save before moving to Trash.");
                    await disk.trash(p, s.base);
                    w.remove(s);
                    await w.refresh();
                  })
                }
              >
                Move to Trash
              </button>
            </>
          )}
          {panel === "conflict" && (
            <>
              <h2>External change</h2>
              <p>Compare the disk copy with your local draft.</p>
              <div className="diff">
                {diffLines(s.conflict?.raw ?? "", s.raw).map((v, i) => (
                  <pre
                    key={i}
                    className={v.added ? "added" : v.removed ? "removed" : ""}
                  >
                    {v.added ? "+ " : v.removed ? "− " : "  "}
                    {v.value}
                  </pre>
                ))}
              </div>
              <div className="buttons">
                <button
                  onClick={() =>
                    act(() =>
                      w.saveAs(s, "Recovered-" + basename(p ?? "note.md")),
                    )
                  }
                >
                  Save my draft as a copy…
                </button>
                {s.conflict && (
                  <button
                    onClick={() =>
                      act(async () => {
                        const diskCopy = await disk.read(p!);
                        if (!diskCopy)
                          throw Error("The disk copy was removed.");
                        const local = w.make(s.raw);
                        local.version++;
                        local.persist();
                        w.replace(s, diskCopy);
                        w.message =
                          "Disk version reloaded. Your previous edits are in a recovered draft.";
                      })
                    }
                  >
                    Keep draft and reload disk
                  </button>
                )}
              </div>
            </>
          )}
          {panel === "history" && (
            <>
              <h2>Revision history</h2>
              {!versions.length ? (
                <p>No earlier saved revisions.</p>
              ) : (
                <>
                  <select
                    aria-label="Revision"
                    value={revision}
                    onChange={(e) => {
                      const id = e.target.value;
                      setRevision(id);
                      run(async () => setPreview(await disk.version(p!, id)));
                    }}
                  >
                    <option value="">Choose a revision</option>
                    {versions.map((v) => (
                      <option key={v} value={v}>
                        {new Date(Number(v.split("-")[0])).toLocaleString()}
                      </option>
                    ))}
                  </select>
                  {revision && (
                    <>
                      <pre className="preview">{preview}</pre>
                      <button
                        onClick={() =>
                          act(async () => {
                            const text = await disk.version(p!, revision);
                            const draft = w.newDraft(text);
                            await w.saveAs(draft, "Restored-" + basename(p!));
                          })
                        }
                      >
                        Restore as separate file…
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}
          {panel === "notebooks" &&
            [...w.sessions.values()].some((x) => !x.path && x.dirty) && (
              <>
                <h3>Drafts</h3>
                <div className="actions">
                  {[...w.sessions.values()]
                    .filter((x) => !x.path && x.dirty)
                    .map((doc) => (
                      <button
                        key={doc.id}
                        onClick={() => act(() => w.activate(doc))}
                      >
                        {doc.state.doc.line(1).text.slice(0, 60) || "Untitled"}
                      </button>
                    ))}
                </div>
              </>
            )}
        </div>
      </dialog>
    </main>
  );
}
