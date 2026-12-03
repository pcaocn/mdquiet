use crate::files::{self, Note, Outcome, Result};
use notify::{
    event::{CreateKind, ModifyKind, RemoveKind},
    Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher,
};
use objc2_foundation::{NSString, NSURL};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{Mutex, MutexGuard},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Default, Serialize, Deserialize)]
struct Grants {
    root: Option<PathBuf>,
    files: HashSet<PathBuf>,
    notebooks: Vec<PathBuf>,
}
struct Workspace {
    grants: Grants,
    data: PathBuf,
    watcher: RecommendedWatcher,
    watched: HashSet<(PathBuf, bool)>,
    pending: Vec<PathBuf>,
}
type Shared = Mutex<Workspace>;
fn lock<'a>(state: &'a Shared) -> Result<MutexGuard<'a, Workspace>> {
    state.lock().map_err(|_| "Workspace is unavailable.".into())
}
impl Workspace {
    fn persist(&self) -> Result<()> {
        let path = self.data.join("workspace.json");
        files::stage(
            &path,
            &serde_json::to_vec(&self.grants).map_err(|e| e.to_string())?,
        )?
        .persist(path)
        .map_err(|e| e.to_string())?;
        Ok(())
    }
    fn permitted(&self, path: &Path) -> Result<PathBuf> {
        let canonical = files::validate(path, None, true)?;
        let standalone = self.grants.files.contains(&canonical);
        if !standalone
            && !self
                .grants
                .root
                .as_ref()
                .is_some_and(|root| canonical.starts_with(root))
        {
            return Err("File is outside the selected notebook.".into());
        }
        Ok(canonical)
    }
    fn watch(&mut self, path: &Path, recursive: bool) -> Result<()> {
        if self.watched.contains(&(path.into(), recursive))
            || self
                .watched
                .iter()
                .any(|(root, deep)| *deep && path.starts_with(root))
        {
            return Ok(());
        }
        self.watcher
            .watch(
                path,
                if recursive {
                    RecursiveMode::Recursive
                } else {
                    RecursiveMode::NonRecursive
                },
            )
            .map_err(|e| e.to_string())?;
        self.watched.insert((path.into(), recursive));
        Ok(())
    }
    fn grant(&mut self, path: PathBuf) -> Result<PathBuf> {
        let p = files::validate(&path, None, true)?;
        self.grants.files.insert(p.clone());
        self.watch(p.parent().ok_or("Missing directory")?, false)?;
        self.persist()?;
        Ok(p)
    }
}
#[derive(Serialize)]
struct Notebook {
    root: Option<PathBuf>,
    recent: Vec<PathBuf>,
    paths: Vec<String>,
    config: serde_json::Value,
}
#[tauri::command]
async fn notebook(state: State<'_, Shared>, all: bool) -> Result<Notebook> {
    let (root, recent) = {
        let w = lock(&state)?;
        (w.grants.root.clone(), w.grants.notebooks.clone())
    };
    let paths = root
        .as_deref()
        .map(|r| files::list(r, all))
        .unwrap_or_default();
    let config = root
        .as_ref()
        .and_then(|r| {
            let path = r.join(".markdownlint.json").canonicalize().ok()?;
            if !path.starts_with(r) {
                return None;
            }
            serde_json::from_slice::<serde_json::Value>(&fs::read(path).ok()?)
                .ok()
                .filter(|v| v.is_object())
        })
        .unwrap_or_else(|| serde_json::json!({}));
    Ok(Notebook {
        root,
        paths,
        recent,
        config,
    })
}
#[tauri::command]
async fn choose_folder(
    app: AppHandle,
    state: State<'_, Shared>,
    recent: Option<PathBuf>,
) -> Result<bool> {
    let path = if let Some(p) = recent {
        if !lock(&state)?.grants.notebooks.contains(&p) {
            return Err("Select the notebook in Finder.".into());
        };
        p
    } else {
        let Some(file) = app.dialog().file().blocking_pick_folder() else {
            return Ok(false);
        };
        file.into_path().map_err(|e| e.to_string())?
    }
    .canonicalize()
    .map_err(|e| e.to_string())?;
    let mut w = lock(&state)?;
    w.watch(&path, true)?;
    w.grants.notebooks.retain(|p| p != &path);
    w.grants.notebooks.insert(0, path.clone());
    w.grants.notebooks.truncate(12);
    w.grants.root = Some(path);
    w.persist()?;
    Ok(true)
}
#[tauri::command]
async fn choose_file(
    app: AppHandle,
    state: State<'_, Shared>,
    save: bool,
    name: Option<String>,
) -> Result<Option<PathBuf>> {
    let mut dlg = app
        .dialog()
        .file()
        .add_filter("Markdown", &["md", "markdown"]);
    if let Some(root) = lock(&state)?.grants.root.clone() {
        dlg = dlg.set_directory(root);
    }
    let choice = if save {
        dlg.set_file_name(name.as_deref().unwrap_or("Untitled.md"))
            .blocking_save_file()
    } else {
        dlg.blocking_pick_file()
    };
    match choice {
        Some(p) => Ok(Some(
            lock(&state)?.grant(p.into_path().map_err(|e| e.to_string())?)?,
        )),
        None => Ok(None),
    }
}
#[tauri::command]
async fn read_note(state: State<'_, Shared>, path: PathBuf) -> Result<Option<Note>> {
    let mut w = lock(&state)?;
    let path = w.permitted(&path)?;
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(None);
    }
    let note = files::read(&path)?;
    w.watch(path.parent().ok_or("Missing directory")?, false)?;
    if w.grants.files.insert(path) {
        w.persist()?;
    }
    Ok(Some(note))
}
#[tauri::command]
async fn read_note_image(
    state: State<'_, Shared>,
    note: PathBuf,
    relative: PathBuf,
) -> Result<tauri::ipc::Response> {
    let (root, note) = {
        let w = lock(&state)?;
        (
            w.grants
                .root
                .clone()
                .ok_or("Open the image’s notebook first.")?,
            w.permitted(&note)?,
        )
    };
    files::read_image(&root, &note, &relative).map(tauri::ipc::Response::new)
}
#[tauri::command]
async fn save_note(
    state: State<'_, Shared>,
    path: PathBuf,
    base: Option<String>,
    raw: String,
) -> Result<Outcome> {
    let w = lock(&state)?;
    let path = w.permitted(&path)?;
    files::save(&w.data, &path, base.as_deref(), &raw)
}
#[derive(Serialize)]
struct Hit {
    path: String,
    line: usize,
    text: String,
}
#[tauri::command]
async fn search_notes(state: State<'_, Shared>, query: String, all: bool) -> Result<Vec<Hit>> {
    let root = lock(&state)?
        .grants
        .root
        .clone()
        .ok_or("Open a notebook first.")?;
    let mut hits = vec![];
    let needle = query.to_lowercase();
    if needle.trim().is_empty() {
        return Ok(hits);
    }
    for path in files::list(&root, all) {
        let Ok(text) = fs::read_to_string(root.join(&path)) else {
            continue;
        };
        for (i, line) in text.lines().enumerate() {
            if line.to_lowercase().contains(&needle) {
                hits.push(Hit {
                    path: path.clone(),
                    line: i + 1,
                    text: line.chars().take(240).collect(),
                });
            }
            if hits.len() >= 200 {
                return Ok(hits);
            }
        }
    }
    Ok(hits)
}
#[tauri::command]
async fn versions(state: State<'_, Shared>, path: PathBuf) -> Result<Vec<String>> {
    let w = lock(&state)?;
    files::history(&w.data, &w.permitted(&path)?)
}
#[tauri::command]
async fn read_version(state: State<'_, Shared>, path: PathBuf, version: String) -> Result<String> {
    let w = lock(&state)?;
    let path = w.permitted(&path)?;
    if !files::history(&w.data, &path)?.contains(&version) {
        return Err("Revision unavailable.".into());
    }
    fs::read_to_string(files::revisions(&w.data, &path).join(version)).map_err(|e| e.to_string())
}
#[tauri::command]
async fn rename_note(
    state: State<'_, Shared>,
    path: PathBuf,
    name: String,
    base: String,
) -> Result<PathBuf> {
    let mut w = lock(&state)?;
    let orig = w.permitted(&path)?;
    if Path::new(&name).file_name().and_then(|s| s.to_str()) != Some(&name)
        || !files::markdown(Path::new(&name))
    {
        return Err("Enter a Markdown filename.".into());
    }
    let dest = files::validate(&orig.with_file_name(name), None, true)?;
    if files::read(&orig)?.revision != base {
        return Err("File changed on disk. Review it first.".into());
    }
    if orig == dest {
        return Ok(orig);
    }
    // macOS renamex_np atomically refuses an existing destination.
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let a = CString::new(orig.as_os_str().as_bytes()).map_err(|e| e.to_string())?;
    let b = CString::new(dest.as_os_str().as_bytes()).map_err(|e| e.to_string())?;
    if unsafe { libc::renamex_np(a.as_ptr(), b.as_ptr(), libc::RENAME_EXCL) } != 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    let old_history = files::revisions(&w.data, &orig);
    if old_history.exists() {
        let _ = fs::rename(old_history, files::revisions(&w.data, &dest));
    }
    w.grants.files.remove(&orig);
    w.grant(dest)
}
#[tauri::command]
async fn trash_note(state: State<'_, Shared>, path: PathBuf, base: String) -> Result<()> {
    let w = lock(&state)?;
    let p = w.permitted(&path)?;
    if files::read(&p)?.revision != base {
        return Err("File changed on disk. Review it first.".into());
    }
    trash::delete(p).map_err(|e| e.to_string())
}
#[tauri::command]
async fn open_web_link(url: String) -> Result<()> {
    let url = tauri::Url::parse(&url).map_err(|e| e.to_string())?;
    if !matches!(url.scheme(), "http" | "https" | "mailto") {
        return Err("Unsupported link type.".into());
    }
    Command::new("/usr/bin/open")
        .arg(url.as_str())
        .status()
        .map_err(|e| e.to_string())?
        .success()
        .then_some(())
        .ok_or_else(|| "macOS could not open the link.".into())
}
#[tauri::command]
async fn show_file(state: State<'_, Shared>, path: PathBuf, external: bool) -> Result<()> {
    let p = lock(&state)?.permitted(&path)?;
    let status = Command::new("/usr/bin/open")
        .arg(if external { "-e" } else { "-R" })
        .arg(p)
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("macOS could not open the file.".into())
    }
}
#[tauri::command]
fn take_opened(state: State<'_, Shared>) -> Result<Vec<PathBuf>> {
    Ok(std::mem::take(&mut lock(&state)?.pending))
}
// Launch Services can deliver document URLs before Tauri runs its setup hook.
#[derive(Default)]
struct FinderInbox(Mutex<Vec<PathBuf>>);

fn deliver_finder_files(app: &AppHandle) {
    let Some(workspace) = app.try_state::<Shared>() else {
        return;
    };
    let inbox = app.state::<FinderInbox>();
    let documents = std::mem::take(&mut *inbox.0.lock().unwrap());
    if documents.is_empty() {
        return;
    }
    let mut w = workspace.lock().unwrap();
    for path in documents {
        match w.grant(path) {
            Ok(granted) => w.pending.push(granted),
            Err(e) => eprintln!("Cannot open Finder document: {e}"),
        }
    }
    drop(w);
    let _ = app.emit("finder-open", ());
}

fn finder_path(url: &tauri::Url) -> Option<PathBuf> {
    if url.scheme() != "file" {
        return None;
    }
    // Finder can supply file-reference URLs (/.file/id=...) whose last component
    // has no extension. Resolve them through Foundation before checking the name.
    let native = NSURL::URLWithString(&NSString::from_str(url.as_str()))?;
    let resolved = native.filePathURL()?.path()?;
    Some(PathBuf::from(resolved.to_string()))
}

pub fn run() {
    let app = tauri::Builder::default()
        .manage(FinderInbox::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(|app| {
            let handle = app.handle().clone();
            let watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
                if let Ok(event) = result {
                    if matches!(event.kind, EventKind::Access(_)) {
                        return;
                    }
                    let directory_change = matches!(
                        event.kind,
                        EventKind::Create(CreateKind::Folder)
                            | EventKind::Remove(RemoveKind::Folder)
                    );
                    let relevant: Vec<_> = event
                        .paths
                        .into_iter()
                        .filter(|path| {
                            files::markdown(path)
                                || directory_change
                                || path
                                    .file_name()
                                    .is_some_and(|n| n == ".gitignore" || n == ".markdownlint.json")
                                || (matches!(event.kind, EventKind::Modify(ModifyKind::Name(_)))
                                    && path.is_dir())
                        })
                        .collect();
                    if !relevant.is_empty() {
                        let _ = handle.emit("disk-change", relevant);
                    }
                }
            })?;
            let data = app.path().app_data_dir()?;
            fs::create_dir_all(&data)?;
            let grants = match fs::read(data.join("workspace.json")) {
                Ok(bytes) => serde_json::from_slice(&bytes)?,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => Grants::default(),
                Err(e) => return Err(e.into()),
            };
            let mut w = Workspace {
                grants,
                data,
                watcher,
                watched: HashSet::new(),
                pending: vec![],
            };
            if let Some(root) = w.grants.root.clone() {
                if root.is_dir() {
                    w.watch(&root, true)?;
                } else {
                    w.grants.root = None;
                }
            }
            app.manage(Mutex::new(w));
            deliver_finder_files(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            notebook,
            choose_folder,
            choose_file,
            read_note,
            read_note_image,
            save_note,
            search_notes,
            versions,
            read_version,
            rename_note,
            trash_note,
            open_web_link,
            show_file,
            take_opened
        ])
        .build(tauri::generate_context!())
        .expect("start mdquiet");
    app.run(|handle, event| {
        if let tauri::RunEvent::Opened { urls } = event {
            let inbox = handle.state::<FinderInbox>();
            inbox
                .0
                .lock()
                .unwrap()
                .extend(urls.iter().filter_map(finder_path));
            deliver_finder_files(handle);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finder_reference_url_resolves_to_the_selected_markdown_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("design note.md");
        fs::write(&path, "# Design").unwrap();
        let file = NSURL::fileURLWithPath(&NSString::from_str(path.to_str().unwrap()));
        let reference = file.fileReferenceURL().unwrap().absoluteString().unwrap();
        let url = tauri::Url::parse(&reference.to_string()).unwrap();
        assert_eq!(
            finder_path(&url).unwrap().canonicalize().unwrap(),
            path.canonicalize().unwrap()
        );
    }
}
