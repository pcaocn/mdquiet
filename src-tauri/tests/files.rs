use mdquiet::files::*;
use std::fs;
#[test]
fn one_word_and_conflicting_external_writer() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("note.md");
    let orig = "\u{feff}# Title\r\nold word  \nlast";
    fs::write(&path, orig).unwrap();
    let before = read(&path).unwrap();
    let edit = orig.replace("old", "new");
    assert!(matches!(
        save(dir.path(), &path, Some(&before.revision), &edit).unwrap(),
        Outcome::Saved { .. }
    ));
    assert_eq!(fs::read(&path).unwrap(), edit.as_bytes());
    let saved = read(&path).unwrap();
    fs::write(&path, "external").unwrap();
    assert!(
        matches!(save(dir.path(),&path,Some(&saved.revision),"local").unwrap(),Outcome::Conflict{disk:Some(n)} if n.raw=="external")
    );
    assert_eq!(fs::read_to_string(&path).unwrap(), "external");
    assert_eq!(history(dir.path(), &path).unwrap().len(), 1);
}
#[test]
fn missing_files_collisions_and_encoding() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("a.md");
    assert!(matches!(
        save(dir.path(), &p, None, "one").unwrap(),
        Outcome::Saved { .. }
    ));
    assert!(matches!(
        save(dir.path(), &p, None, "two").unwrap(),
        Outcome::Conflict { .. }
    ));
    fs::remove_file(&p).unwrap();
    assert!(matches!(
        save(dir.path(), &p, Some("gone"), "data").unwrap(),
        Outcome::Conflict { disk: None }
    ));
    fs::write(&p, [255, 255]).unwrap();
    assert!(read(&p).is_err());
}
#[test]
fn notebook_boundaries_and_ignored_paths() {
    let dir = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(".gitignore"), "junk/\n").unwrap();
    fs::create_dir(dir.path().join("junk")).unwrap();
    fs::write(dir.path().join("junk/x.md"), "hi").unwrap();
    fs::write(dir.path().join("keep.md"), "hi").unwrap();
    assert_eq!(list(dir.path(), false), ["keep.md"]);
    assert_eq!(list(dir.path(), true).len(), 2);
    let target = other.path().join("x.md");
    assert!(validate(&target, Some(dir.path()), false).is_err());
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(other.path(), dir.path().join("jump")).unwrap();
        assert!(validate(&dir.path().join("jump/x.md"), Some(dir.path()), false).is_err());
    }
}

#[test]
fn images_resolve_relative_to_the_note_within_its_notebook() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let notes = root.join("notes");
    fs::create_dir(&notes).unwrap();
    let note = notes.join("design.md");
    fs::write(&note, "").unwrap();
    let png = b"\x89PNG\r\n\x1a\n";
    fs::write(root.join("plot.png"), png).unwrap();
    assert_eq!(
        read_image(&root, &note, "../plot.png".as_ref()).unwrap(),
        png
    );
    fs::write(root.join("bad.png"), b"not an image").unwrap();
    assert!(read_image(&root, &note, "../bad.png".as_ref()).is_err());
    assert!(read_image(&root, &note, &root.join("plot.png")).is_err());
    let other = tempfile::tempdir().unwrap();
    let outside = other.path().join("plot.png");
    fs::write(&outside, png).unwrap();
    let outside_note = outside.with_extension("md");
    assert!(read_image(&root, &outside_note, "plot.png".as_ref()).is_err());
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(outside, notes.join("alias.png")).unwrap();
        assert!(read_image(&root, &note, "alias.png".as_ref()).is_err());
    }
}
