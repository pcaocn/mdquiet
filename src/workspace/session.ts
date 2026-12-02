import type { EditorState } from "@codemirror/state";
import { encode } from "../editor/format";

export type Note = { path: string; raw: string; revision: string };
export type Outcome =
  | { kind: "saved"; revision: string }
  | { kind: "conflict"; disk: Note | null };
export type Save = (
  path: string,
  base: string | null,
  raw: string,
) => Promise<Outcome>;
export type Backup = {
  id: string;
  path: string | null;
  base: string | null;
  raw: string;
};

export class Session {
  version = 0;
  saved = 0;
  conflict: Note | null | undefined = undefined;
  error = "";
  scroll = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<void>;
  constructor(
    public id: string,
    public path: string | null,
    public base: string | null,
    public state: EditorState,
    public bom: boolean,
    readonly write: Save,
    readonly backup: (v: Backup | null, id: string) => void,
    readonly changed: () => void,
    readonly delay = 800,
  ) {}
  get dirty() {
    return this.version !== this.saved;
  }
  get busy() {
    return !!this.pending;
  }
  get raw() {
    return encode(this.state, this.bom);
  }
  persist() {
    this.backup(
      { id: this.id, path: this.path, base: this.base, raw: this.raw },
      this.id,
    );
  }
  edit(state: EditorState) {
    this.state = state;
    this.version++;
    this.error = "";
    try {
      this.persist();
    } catch (e) {
      this.error = "Draft recovery failed: " + String(e);
    }
    clearTimeout(this.timer);
    if (this.path && this.conflict === undefined)
      this.timer = setTimeout(() => void this.flush(), this.delay);
    this.changed();
  }
  async flush() {
    clearTimeout(this.timer);
    if (this.pending) {
      await this.pending;
      return;
    }
    if (!this.path || !this.dirty || this.conflict !== undefined) return;
    this.pending = this.drain();
    this.changed();
    try {
      await this.pending;
    } finally {
      this.pending = undefined;
      this.changed();
    }
  }
  private async drain() {
    try {
      while (this.path && this.dirty && this.conflict === undefined) {
        const version = this.version;
        const out = await this.write(this.path, this.base, this.raw);
        if (out.kind === "conflict") {
          this.conflict = out.disk;
          this.persist();
          break;
        }
        this.base = out.revision;
        this.saved = version;
        this.error = "";
        if (this.dirty) this.persist();
        else this.backup(null, this.id);
      }
    } catch (e) {
      this.error = String(e);
    }
  }
}
