mod c_runner;
mod fs_ops;

use c_runner::{run_c_program, RunRequest, RunResponse};
use fs_ops::{
    create_entry, delete_entry, list_folder, read_source_file, rename_entry, write_source_file,
    FileEntry,
};

#[tauri::command]
fn open_workspace_folder(root: String) -> Result<Vec<FileEntry>, String> {
    list_folder(&root)
}

#[tauri::command]
fn read_c_file(root: String, relative_path: String) -> Result<String, String> {
    read_source_file(&root, &relative_path)
}

#[tauri::command]
fn save_c_file(root: String, relative_path: String, content: String) -> Result<(), String> {
    write_source_file(&root, &relative_path, &content)
}

#[tauri::command]
fn create_workspace_entry(
    root: String,
    relative_path: String,
    is_folder: bool,
) -> Result<(), String> {
    create_entry(&root, &relative_path, is_folder)
}

#[tauri::command]
fn rename_workspace_entry(
    root: String,
    old_path: String,
    new_path: String,
) -> Result<(), String> {
    rename_entry(&root, &old_path, &new_path)
}

#[tauri::command]
fn delete_workspace_entry(root: String, relative_path: String) -> Result<(), String> {
    delete_entry(&root, &relative_path)
}

#[tauri::command]
fn compile_and_run_c(request: RunRequest) -> Result<RunResponse, String> {
    Ok(run_c_program(request))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            open_workspace_folder,
            read_c_file,
            save_c_file,
            create_workspace_entry,
            rename_workspace_entry,
            delete_workspace_entry,
            compile_and_run_c
        ])
        .run(tauri::generate_context!())
        .expect("failed to launch CCode Studio");
}
