use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Serialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_folder: bool,
}

fn resolve_confined(root: &str, relative: &str) -> Result<PathBuf, String> {
    let base = fs::canonicalize(root).map_err(|e| format!("Invalid root folder: {e}"))?;
    let rel_path = Path::new(relative);

    if rel_path.is_absolute() {
        return Err("Absolute paths are not allowed.".into());
    }

    for comp in rel_path.components() {
        if matches!(comp, Component::ParentDir) {
            return Err("Parent directory traversal is not allowed.".into());
        }
    }

    let joined = base.join(rel_path);
    if !joined.starts_with(&base) {
        return Err("Resolved path escapes workspace folder.".into());
    }

    Ok(joined)
}

pub fn list_folder(root: &str) -> Result<Vec<FileEntry>, String> {
    let base = fs::canonicalize(root).map_err(|e| format!("Cannot open folder: {e}"))?;
    let mut entries = Vec::new();
    collect_recursive(&base, &base, &mut entries)?;
    entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(entries)
}

fn collect_recursive(base: &Path, current: &Path, out: &mut Vec<FileEntry>) -> Result<(), String> {
    let read_dir = fs::read_dir(current).map_err(|e| format!("Read directory failed: {e}"))?;
    for item in read_dir {
        let entry = item.map_err(|e| e.to_string())?;
        let path = entry.path();
        let meta = entry.metadata().map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();

        if name.starts_with('.') {
            continue;
        }

        let rel = path
            .strip_prefix(base)
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .replace('\\', "/");

        if meta.is_dir() {
            out.push(FileEntry {
                name,
                path: rel,
                is_folder: true,
            });
            collect_recursive(base, &path, out)?;
        } else {
            out.push(FileEntry {
                name,
                path: rel,
                is_folder: false,
            });
        }
    }
    Ok(())
}

pub fn read_source_file(root: &str, relative: &str) -> Result<String, String> {
    let target = resolve_confined(root, relative)?;
    fs::read_to_string(target).map_err(|e| format!("Failed to read file: {e}"))
}

pub fn write_source_file(root: &str, relative: &str, content: &str) -> Result<(), String> {
    let target = resolve_confined(root, relative)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create folder: {e}"))?;
    }
    fs::write(target, content).map_err(|e| format!("Failed to save file: {e}"))
}

pub fn create_entry(root: &str, relative: &str, is_folder: bool) -> Result<(), String> {
    let target = resolve_confined(root, relative)?;
    if is_folder {
        fs::create_dir_all(target).map_err(|e| format!("Create folder failed: {e}"))
    } else {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(target, "").map_err(|e| format!("Create file failed: {e}"))
    }
}

pub fn rename_entry(root: &str, old_rel: &str, new_rel: &str) -> Result<(), String> {
    let from = resolve_confined(root, old_rel)?;
    let to = resolve_confined(root, new_rel)?;
    fs::rename(from, to).map_err(|e| format!("Rename failed: {e}"))
}

pub fn delete_entry(root: &str, relative: &str) -> Result<(), String> {
    let target = resolve_confined(root, relative)?;
    if target.is_dir() {
        fs::remove_dir_all(target).map_err(|e| format!("Delete folder failed: {e}"))
    } else {
        fs::remove_file(target).map_err(|e| format!("Delete file failed: {e}"))
    }
}
