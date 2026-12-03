import { imageContext, imageNote } from "../editor/inline";
import { EditorView } from "@codemirror/view";

import {
  appearance,
  assists,
  defaults,
  documentState,
  headings,
  mode,
  presentation,
  writing,
  type Options,
} from "../editor/markdown";
import { disk, type Notebook } from "./ipc";
import { Session, type Backup, type Note } from "./session";

export function setting<T>(key: string, fallback: T): T {
  try {
    return (
      JSON.parse(localStorage.getItem("mdquiet." + key) ?? "null") ?? fallback
    );
  } catch {
    return fallback;
  }
}
export function remember(key: string, value: unknown) {
  localStorage.setItem("mdquiet." + key, JSON.stringify(value));
}
const prefix = "mdquiet.draft.";
function backup(value: Backup | null, id: string) {
  if (value) localStorage.setItem(prefix + id, JSON.stringify(value));
  else localStorage.removeItem(prefix + id);
}
type Location = { session: Session; at: number; scroll: number };
export class Workspace {
  sessions = new Map<string, Session>();
  active: Session;
  notebook: Notebook = { root: null, recent: [], paths: [], config: {} };
  rich = setting("rich", true);
  options = setting<Options>("typing", defaults);
  all = setting("ignored", false);
  recent = setting<string[]>("recent", []);
  view?: EditorView;
  message = "";
  back: Location[] = [];
  forward: Location[] = [];
  private dark = false;
  private sequence = 0;
  private refreshToken = 0;
  constructor(readonly notify: () => void) {
    for (const k of Object.keys(localStorage).filter((k) =>
      k.startsWith(prefix),
    )) {
      const draft = JSON.parse(localStorage.getItem(k)!) as Backup;
      const s = this.make(draft.raw, draft.path, draft.base, draft.id);
      s.version = 1;
    }
    this.active = this.sessions.values().next().value ?? this.make("");
  }
  private imageSource(path: string | null) {
    const root = this.notebook.root;
    return path && root && path.startsWith(root.replace(/\/$/, "") + "/")
      ? path
      : null;
  }
  make(
    raw: string,
    path: string | null = null,
    base: string | null = null,
    id: string = crypto.randomUUID(),
  ) {
    const s = new Session(
      id,
      path,
      base,
      documentState(
        raw,
        this.rich,
        this.options,
        this.notebook.config,
        this.imageSource(path),
      ),
      raw.startsWith("\uFEFF"),
      disk.write,
      backup,
      this.notify,
    );
    this.sessions.set(id, s);
    return s;
  }
  mount(parent: HTMLElement) {
    this.view = new EditorView({
      state: this.active.state,
      parent,
      dispatchTransactions: (transactions, view) => {
        view.update(transactions);
        if (transactions.some((t) => t.docChanged))
          this.active.edit(view.state);
        else this.active.state = view.state;
      },
    });
    const follow = (e: Event) => {
      const href = (e as CustomEvent<string>).detail;
      void this.run(() => this.followLink(href));
    };
    parent.addEventListener("mdquiet-follow-link", follow);
    return () => {
      parent.removeEventListener("mdquiet-follow-link", follow);
      this.view?.destroy();
    };
  }
  setDark(dark: boolean) {
    this.dark = dark;
    this.view?.dispatch({
      effects: appearance.reconfigure(EditorView.darkTheme.of(dark)),
    });
  }
  setMode(rich: boolean) {
    this.rich = rich;
    remember("rich", rich);
    this.view?.dispatch({ effects: mode.reconfigure(presentation(rich)) });
    this.notify();
    this.view?.focus();
  }
  reconfigure() {
    if (this.view)
      this.view.dispatch({
        effects: [
          appearance.reconfigure(EditorView.darkTheme.of(this.dark)),
          mode.reconfigure(presentation(this.rich)),
          imageContext.reconfigure(
            imageNote.of(this.imageSource(this.active.path)),
          ),
          assists.reconfigure(writing(this.options, this.notebook.config)),
        ],
      });
  }
  location(): Location {
    return {
      session: this.active,
      at: this.active.state.selection.main.head,
      scroll: this.view?.scrollDOM.scrollTop ?? 0,
    };
  }
  activate(s: Session, record = true, at?: number, scroll?: number) {
    const old = this.location();
    if (record && (s !== this.active || at !== undefined)) {
      this.back.push(old);
      this.forward = [];
    }
    this.active.scroll = old.scroll;
    this.active = s;
    this.view?.setState(s.state);
    this.reconfigure();
    if (at !== undefined) this.jump(at);
    if (this.view && (scroll !== undefined || at === undefined))
      this.view.scrollDOM.scrollTop = scroll ?? s.scroll;
    if (s.path) {
      this.recent = [s.path, ...this.recent.filter((p) => p !== s.path)].slice(
        0,
        30,
      );
      remember("recent", this.recent);
    }
    this.view?.focus();
    this.notify();
  }
  navigate(previous: boolean) {
    const source = previous ? this.back : this.forward,
      dest = previous ? this.forward : this.back;
    const point = source.pop();
    if (!point) return;
    dest.push(this.location());
    this.activate(point.session, false, point.at, point.scroll);
  }
  jump(at: number) {
    const pos = Math.max(0, Math.min(at, this.active.state.doc.length));
    this.view?.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: "center" }),
    });
  }
  async open(path: string, line?: number) {
    const token = ++this.sequence;
    let s = [...this.sessions.values()].find((s) => s.path === path);
    if (!s) {
      const note = await disk.read(path);
      if (token !== this.sequence) return;
      if (!note) throw Error("The file has been moved or deleted.");
      s = this.make(note.raw, note.path, note.revision);
    }
    this.activate(
      s,
      true,
      line === undefined
        ? undefined
        : s.state.doc.line(Math.min(line, s.state.doc.lines)).from,
    );
    await this.check(s);
  }
  private async followLink(href: string) {
    if (/^(https?:|mailto:)/i.test(href)) return disk.openUrl(href);
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href))
      throw Error("Unsupported link type.");
    const current = this.active.path;
    const base = new URL("file:///");
    base.pathname = (current ?? "/")
      .split("/")
      .map(encodeURIComponent)
      .join("/");
    const target = new URL(href, base);
    const path = decodeURIComponent(target.pathname);
    if (href && !href.startsWith("#")) {
      const root = this.notebook.root;
      if (!root || !current || !path.startsWith(root.replace(/\/$/, "") + "/"))
        throw Error("Open the linked file’s notebook first.");
      if (!/\.(?:md|markdown)$/i.test(path))
        throw Error("This link points to a non-Markdown file.");
      if (path !== current) {
        await this.open(path);
        if (this.active.path !== path) return;
      }
    }
    if (target.hash) {
      const fragment = decodeURIComponent(target.hash.slice(1)).toLowerCase();
      const slug = (s: string) =>
        s
          .toLowerCase()
          .replace(/[^\p{L}\p{N}_ -]/gu, "")
          .trim()
          .replace(/ +/g, "-");
      const heading = headings(this.active.state).find(
        (h) => h.title.toLowerCase() === fragment || slug(h.title) === fragment,
      );
      if (!heading) throw Error("Heading not found in this note.");
      this.jump(heading.at);
    }
  }
  async refresh() {
    const token = ++this.refreshToken;
    const n = await disk.notebook(this.all);
    if (token !== this.refreshToken) return;
    this.notebook = n;
    this.reconfigure();
    this.notify();
  }
  async check(s: Session) {
    if (!s.path) return;
    if (s.busy) await s.flush();
    const path = s.path,
      base = s.base;
    const note = await disk.read(path);
    if (s.busy || s.path !== path || s.base !== base || note?.revision === base)
      return;
    if (s.dirty || !note) {
      s.conflict = note;
      s.persist();
      this.notify();
      return;
    }
    this.replace(s, note);
  }
  replace(s: Session, note: Note) {
    const selected = s.state.selection.main.head,
      scroll = this.view?.scrollDOM.scrollTop ?? 0;
    s.state = documentState(
      note.raw,
      this.rich,
      this.options,
      this.notebook.config,
      this.imageSource(note.path),
    );
    s.base = note.revision;
    s.bom = note.raw.startsWith("\uFEFF");
    s.conflict = undefined;
    s.saved = s.version;
    s.error = "";
    backup(null, s.id);
    if (s === this.active) this.activate(s, false, selected, scroll);
    this.notify();
  }
  async save() {
    const s = this.active;
    if (!s.path) {
      await this.saveAs(s);
      return;
    }
    await s.flush();
    this.notify();
  }
  async saveAs(s: Session, suggested = "Untitled.md") {
    const path = await disk.picker(true, suggested);
    if (!path) return;
    const version = s.version;
    const out = await disk.write(path, null, s.raw);
    if (out.kind === "conflict")
      throw Error("That file already exists. Choose a new name for the copy.");
    s.path = path;
    s.base = out.revision;
    s.saved = version;
    s.conflict = undefined;
    s.error = "";
    if (s.dirty) {
      s.persist();
      await s.flush();
    } else backup(null, s.id);
    await this.refresh();
    this.notify();
  }
  newDraft(raw = "") {
    const s = this.make(raw);
    if (raw) {
      s.version = 1;
      s.persist();
    }
    this.activate(s);
    return s;
  }
  remove(s: Session) {
    backup(null, s.id);
    this.sessions.delete(s.id);
    this.back = this.back.filter((l) => l.session !== s);
    this.forward = this.forward.filter((l) => l.session !== s);
    if (this.active === s)
      this.activate(
        this.sessions.values().next().value ?? this.make(""),
        false,
      );
    this.notify();
  }
  async onDisk(paths: string[]) {
    await Promise.all(
      [...this.sessions.values()]
        .filter((s) => s.path && paths.includes(s.path))
        .map((s) => this.check(s)),
    );
    if (
      this.notebook.root &&
      paths.some((p) => p.startsWith(this.notebook.root + "/"))
    )
      await this.refresh();
  }
  async close() {
    for (const s of this.sessions.values()) {
      await s.flush();
      if (s.dirty || s.conflict !== undefined) s.persist();
    }
  }
  async run(task: () => void | Promise<unknown>) {
    try {
      await task();
    } catch (e) {
      this.message = String(e);
      this.notify();
    }
  }
}
