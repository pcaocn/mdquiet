use ignore::WalkBuilder;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

pub type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub fn markdown(p: &Path) -> bool {
    p.extension().and_then(|s| s.to_str()).is_some_and(|ext| {
        ["md", "markdown"]
            .iter()
            .any(|e| ext.eq_ignore_ascii_case(e))
    })
}
#[derive(Clone, Serialize)]
pub struct Note {
    pub path: PathBuf,
    pub raw: String,
    pub revision: String,
}
pub fn read(path: &Path) -> Result<Note> {
    let bytes = fs::read(path).map_err(err)?;
    let revision = hash(&bytes);
    let raw = String::from_utf8(bytes)
        .map_err(|_| "This file is not UTF-8; open it in an encoding-aware editor.".to_string())?;
    Ok(Note {
        path: path.into(),
        raw,
        revision,
    })
}
pub fn validate(path: &Path, root: Option<&Path>, granted: bool) -> Result<PathBuf> {
    if !markdown(path) || !path.is_absolute() {
        return Err("Choose a Markdown file.".into());
    }
    // Canonicalize the parent for new files too. Reject symlink destinations, including dangling ones.
    if fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
        return Err("Choose the original file instead of a symbolic link.".into());
    }
    let parent = path
        .parent()
        .ok_or("Missing parent")?
        .canonicalize()
        .map_err(err)?;
    let full = parent.join(path.file_name().ok_or("Missing filename")?);
    if !granted && !root.is_some_and(|r| full.starts_with(r)) {
        return Err("File is outside the selected notebook.".into());
    }
    Ok(full)
}
pub fn read_image(root: &Path, note: &Path, relative: &Path) -> Result<Vec<u8>> {
    if !note.starts_with(root) || relative.is_absolute() {
        return Err("Choose an image inside the open notebook.".into());
    }
    let path = note
        .parent()
        .ok_or("Missing parent")?
        .join(relative)
        .canonicalize()
        .map_err(err)?;
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !path.starts_with(root)
        || !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp")
        || !path.is_file()
    {
        return Err("Choose a PNG, JPEG, GIF or WebP inside the open notebook.".into());
    }
    const LIMIT: u64 = 16 * 1024 * 1024;
    let file = fs::File::open(path).map_err(err)?;
    if file.metadata().map_err(err)?.len() > LIMIT {
        return Err("Image exceeds 16 MiB.".into());
    }
    let mut bytes = Vec::new();
    file.take(LIMIT + 1).read_to_end(&mut bytes).map_err(err)?;
    let valid = match ext.as_str() {
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "jpg" | "jpeg" => bytes.starts_with(&[0xff, 0xd8, 0xff]),
        "gif" => bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"),
        "webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(&b"WEBP"[..]),
        _ => false,
    };
    if !valid || bytes.len() as u64 > LIMIT {
        return Err("Unsupported image.".into());
    }
    Ok(bytes)
}
pub fn list(root: &Path, all: bool) -> Vec<String> {
    let mut walk = WalkBuilder::new(root);
    walk.standard_filters(!all)
        .require_git(false)
        .follow_links(false)
        .filter_entry(|e| e.file_name() != ".git");
    let mut paths: Vec<_> = walk
        .build()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_some_and(|t| t.is_file()) && markdown(e.path()))
        .filter_map(|e| {
            e.path()
                .strip_prefix(root)
                .ok()?
                .to_str()
                .map(str::to_owned)
        })
        .collect();
    paths.sort();
    paths
}
pub fn stage(path: &Path, bytes: &[u8]) -> Result<NamedTempFile> {
    let mut f = NamedTempFile::new_in(path.parent().ok_or("Missing parent")?).map_err(err)?;
    if let Ok(meta) = fs::metadata(path) {
        f.as_file()
            .set_permissions(meta.permissions())
            .map_err(err)?;
    }
    f.write_all(bytes).map_err(err)?;
    f.as_file().sync_all().map_err(err)?;
    Ok(f)
}
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Outcome {
    Saved { revision: String },
    Conflict { disk: Option<Note> },
}
pub fn revisions(data: &Path, path: &Path) -> PathBuf {
    data.join("revisions")
        .join(hash(path.as_os_str().as_encoded_bytes()))
}
pub fn history(data: &Path, path: &Path) -> Result<Vec<String>> {
    let dir = revisions(data, path);
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut versions: Vec<_> = fs::read_dir(dir)
        .map_err(err)?
        .filter_map(|e| e.ok())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|s| s.ends_with(".md"))
        .collect();
    versions.sort_by(|a, b| b.cmp(a));
    Ok(versions)
}
fn snapshot(data: &Path, note: &Note) -> Result<()> {
    let dir = revisions(data, &note.path);
    fs::create_dir_all(&dir).map_err(err)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(err)?
        .as_millis();
    let dest = dir.join(format!("{stamp}-{}.md", &note.revision[..12]));
    stage(&dest, note.raw.as_bytes())?
        .persist(&dest)
        .map_err(err)?;
    for old in history(data, &note.path)?.into_iter().skip(30) {
        fs::remove_file(dir.join(old)).map_err(err)?;
    }
    Ok(())
}
pub fn save(data: &Path, path: &Path, base: Option<&str>, raw: &str) -> Result<Outcome> {
    let tmp = stage(path, raw.as_bytes())?;
    if base.is_none() {
        match tmp.persist_noclobber(path) {
            Ok(_) => {}
            Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => {
                return Ok(Outcome::Conflict {
                    disk: Some(read(path)?),
                })
            }
            Err(e) => return Err(err(e)),
        }
    } else {
        let disk = match read(path) {
            Ok(d) => d,
            Err(_) if !path.exists() => return Ok(Outcome::Conflict { disk: None }),
            Err(e) => return Err(e),
        };
        if base != Some(&disk.revision) {
            return Ok(Outcome::Conflict { disk: Some(disk) });
        }
        if raw == disk.raw {
            return Ok(Outcome::Saved {
                revision: disk.revision,
            });
        }
        snapshot(data, &disk)?;
        // Narrow the race with independent editors after history I/O.
        let latest = match read(path) {
            Ok(d) => d,
            Err(_) if !path.exists() => return Ok(Outcome::Conflict { disk: None }),
            Err(e) => return Err(e),
        };
        if latest.revision != disk.revision {
            return Ok(Outcome::Conflict { disk: Some(latest) });
        }
        tmp.persist(path).map_err(err)?;
    }
    Ok(Outcome::Saved {
        revision: hash(raw.as_bytes()),
    })
}
