import { invoke } from "@tauri-apps/api/core";
import type { Note, Outcome } from "./session";
export type Notebook = {
  root: string | null;
  recent: string[];
  paths: string[];
  config: Record<string, unknown>;
};
export type Hit = { path: string; line: number; text: string };
export const disk = {
  notebook: (all: boolean) => invoke<Notebook>("notebook", { all }),
  folder: (recent: string | null = null) =>
    invoke<boolean>("choose_folder", { recent }),
  picker: (save = false, name: string | null = null) =>
    invoke<string | null>("choose_file", { save, name }),
  read: (path: string) => invoke<Note | null>("read_note", { path }),
  image: (note: string, relative: string) =>
    invoke<ArrayBuffer>("read_note_image", { note, relative }),
  write: (path: string, base: string | null, raw: string) =>
    invoke<Outcome>("save_note", { path, base, raw }),
  search: (query: string, all: boolean) =>
    invoke<Hit[]>("search_notes", { query, all }),
  versions: (path: string) => invoke<string[]>("versions", { path }),
  version: (path: string, version: string) =>
    invoke<string>("read_version", { path, version }),
  rename: (path: string, name: string, base: string) =>
    invoke<string>("rename_note", { path, name, base }),
  trash: (path: string, base: string) =>
    invoke<void>("trash_note", { path, base }),
  openUrl: (url: string) => invoke<void>("open_web_link", { url }),
  show: (path: string, external: boolean) =>
    invoke<void>("show_file", { path, external }),
  opened: () => invoke<string[]>("take_opened"),
};
