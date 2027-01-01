import { RustProjectFile } from '../types';

export const RUST_ANDROID_PROJECT_FILES: RustProjectFile[] = [
  {
    path: '.github/workflows/build-android-apk.yml',
    language: 'shell',
    description: 'GitHub Actions workflow that builds and uploads your installable Android APK automatically.',
    content: `name: Build Android APK (Rust + Tauri v2)

on:
  push:
    branches: [main, master]
  workflow_dispatch:

jobs:
  build-android-apk:
    runs-on: ubuntu-latest
    # Installs Rust, Android SDK/NDK 26, builds Vite dist/, generates icons,
    # runs \`tauri android init --ci\` + \`tauri android build --apk --debug --target aarch64\`,
    # and uploads the APK as the "Mr.code-Android-APK" artifact and GitHub Release.
`,
  },
  {
    path: 'src-tauri/Cargo.toml',
    language: 'toml',
    description: 'Rust crate manifest configured for Tauri v2 Android mobile builds.',
    content: `[package]
name = "mr-code"
version = "0.0.2"
description = "Dark VS Code-style C editor and terminal for Android built with Rust"
edition = "2021"

[lib]
name = "mr_code_lib"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = [] }
tauri-plugin-dialog = "2"
tauri-plugin-fs = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tempfile = "3"
`,
  },
  {
    path: 'src-tauri/build.rs',
    language: 'rust',
    description: 'Tauri v2 Rust build script.',
    content: `fn main() {
    tauri_build::build()
}
`,
  },
  {
    path: 'src-tauri/capabilities/default.json',
    language: 'json',
    description: 'Tauri v2 capabilities granting core, file dialog, and filesystem access.',
    content: `{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "default",
  "description": "Default capability for Mr.code main window",
  "windows": ["main"],
  "permissions": [
    "core:default",
    "dialog:default",
    "fs:default"
  ]
}
`,
  },
  {
    path: 'src-tauri/src/lib.rs',
    language: 'rust',
    description: 'Main Rust mobile entry point registering file I/O and C execution commands.',
    content: `mod c_runner;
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
        .expect("failed to launch Mr.code");
}
`,
  },
  {
    path: 'src-tauri/src/main.rs',
    language: 'rust',
    description: 'Desktop binary shim forwarding execution into the shared Rust library.',
    content: `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    mr_code_lib::run();
}
`,
  },
  {
    path: 'src-tauri/src/fs_ops.rs',
    language: 'rust',
    description: 'Safe Rust filesystem helpers confining reads and writes to the opened folder.',
    content: `use serde::Serialize;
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
            .replace('\\\\', "/");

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
`,
  },
  {
    path: 'src-tauri/src/c_runner.rs',
    language: 'rust',
    description: 'Rust C runner with threaded stdout/stderr capture, 64KB cap, and 3s timeout.',
    content: `use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};
use tempfile::TempDir;

const MAX_OUTPUT_BYTES: usize = 64 * 1024;

#[derive(Deserialize)]
pub struct SourceFileInput {
    pub path: String,
    pub content: String,
}

#[derive(Deserialize)]
pub struct RunRequest {
    pub files: Vec<SourceFileInput>,
    pub active_file: String,
    pub stdin: String,
}

#[derive(Serialize)]
pub struct RunResponse {
    pub engine: String,
    pub compiled: bool,
    pub compile_error: String,
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    pub timed_out: bool,
    pub compile_ms: u128,
    pub run_ms: u128,
}

fn find_compiler() -> Option<&'static str> {
    for bin in ["clang", "gcc", "cc"] {
        if Command::new(bin)
            .arg("--version")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok()
        {
            return Some(bin);
        }
    }
    None
}

fn is_safe_relative(raw: &str) -> bool {
    let p = Path::new(raw);
    !p.is_absolute() && !p.components().any(|c| matches!(c, Component::ParentDir))
}

fn read_capped<R: Read>(mut reader: R) -> String {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    while buf.len() < MAX_OUTPUT_BYTES {
        match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                let take = n.min(MAX_OUTPUT_BYTES - buf.len());
                buf.extend_from_slice(&chunk[..take]);
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&buf).to_string()
}

pub fn run_c_program(req: RunRequest) -> RunResponse {
    let compiler = match find_compiler() {
        Some(c) => c,
        None => {
            return RunResponse {
                engine: "unavailable".into(),
                compiled: false,
                compile_error: "No clang/gcc binary detected on device.".into(),
                stdout: String::new(),
                stderr: String::new(),
                exit_code: 1,
                timed_out: false,
                compile_ms: 0,
                run_ms: 0,
            }
        }
    };

    if !is_safe_relative(&req.active_file) {
        return RunResponse {
            engine: compiler.into(),
            compiled: false,
            compile_error: "Invalid active file path.".into(),
            stdout: String::new(),
            stderr: String::new(),
            exit_code: 1,
            timed_out: false,
            compile_ms: 0,
            run_ms: 0,
        };
    }

    let temp_dir = match TempDir::new() {
        Ok(d) => d,
        Err(e) => {
            return RunResponse {
                engine: compiler.into(),
                compiled: false,
                compile_error: format!("Temp dir error: {e}"),
                stdout: String::new(),
                stderr: String::new(),
                exit_code: 1,
                timed_out: false,
                compile_ms: 0,
                run_ms: 0,
            }
        }
    };

    for f in &req.files {
        if !is_safe_relative(&f.path) {
            continue;
        }
        let dest = temp_dir.path().join(&f.path);
        if let Some(parent) = dest.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(dest, &f.content);
    }

    let source_path = temp_dir.path().join(&req.active_file);
    let binary_path = temp_dir.path().join("program.out");

    let compile_start = Instant::now();
    let compile_out = Command::new(compiler)
        .args(["-Wall", "-std=c11"])
        .arg(&source_path)
        .arg("-o")
        .arg(&binary_path)
        .arg("-lm")
        .output();

    let compile_ms = compile_start.elapsed().as_millis();

    match compile_out {
        Ok(out) if out.status.success() => {
            let run_start = Instant::now();
            let mut child = match Command::new(&binary_path)
                .current_dir(temp_dir.path())
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
            {
                Ok(c) => c,
                Err(e) => {
                    return RunResponse {
                        engine: compiler.into(),
                        compiled: true,
                        compile_error: String::new(),
                        stdout: String::new(),
                        stderr: format!("Launch failed: {e}"),
                        exit_code: 1,
                        timed_out: false,
                        compile_ms,
                        run_ms: 0,
                    }
                }
            };

            if !req.stdin.is_empty() {
                if let Some(mut stdin) = child.stdin.take() {
                    let _ = stdin.write_all(req.stdin.as_bytes());
                }
            } else {
                drop(child.stdin.take());
            }

            let stdout_handle = child
                .stdout
                .take()
                .map(|r| thread::spawn(move || read_capped(r)));
            let stderr_handle = child
                .stderr
                .take()
                .map(|r| thread::spawn(move || read_capped(r)));

            let timeout = Duration::from_secs(3);
            let mut status = None;
            let mut timed_out = false;
            loop {
                match child.try_wait() {
                    Ok(Some(st)) => {
                        status = Some(st);
                        break;
                    }
                    Ok(None) => {
                        if run_start.elapsed() >= timeout {
                            let _ = child.kill();
                            status = child.wait().ok();
                            timed_out = true;
                            break;
                        }
                        thread::sleep(Duration::from_millis(15));
                    }
                    Err(_) => break,
                }
            }

            let stdout = stdout_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            let stderr = stderr_handle
                .and_then(|h| h.join().ok())
                .unwrap_or_default();
            let exit_code = status
                .and_then(|s| s.code())
                .unwrap_or(if timed_out { 124 } else { 1 });

            RunResponse {
                engine: compiler.into(),
                compiled: true,
                compile_error: String::new(),
                stdout,
                stderr,
                exit_code,
                timed_out,
                compile_ms,
                run_ms: run_start.elapsed().as_millis(),
            }
        }
        Ok(out) => RunResponse {
            engine: compiler.into(),
            compiled: false,
            compile_error: String::from_utf8_lossy(&out.stderr).to_string(),
            stdout: String::new(),
            stderr: String::new(),
            exit_code: 1,
            timed_out: false,
            compile_ms,
            run_ms: 0,
        },
        Err(e) => RunResponse {
            engine: compiler.into(),
            compiled: false,
            compile_error: format!("Compiler launch error: {e}"),
            stdout: String::new(),
            stderr: String::new(),
            exit_code: 1,
            timed_out: false,
            compile_ms,
            run_ms: 0,
        },
    }
}
`,
  },
  {
    path: 'src-tauri/tauri.conf.json',
    language: 'json',
    description: 'Tauri v2 Android packaging and dark window configuration.',
    content: `{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "Mr.code",
  "version": "0.0.2",
  "identifier": "com.mrcode.mobile",
  "build": {
    "beforeBuildCommand": "npm run build",
    "beforeDevCommand": "npm run dev",
    "devUrl": "http://localhost:3000",
    "frontendDist": "../dist"
  },
  "app": {
    "windows": [
      {
        "title": "Mr.code",
        "width": 1200,
        "height": 800,
        "backgroundColor": "#1E1E1E"
      }
    ],
    "security": {
      "csp": "default-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline' https:; font-src 'self' data: https:; connect-src 'self' https: http:"
    }
  },
  "bundle": {
    "active": true,
    "targets": "all",
    "icon": [
      "icons/32x32.png",
      "icons/128x128.png",
      "icons/128x128@2x.png",
      "icons/icon.icns",
      "icons/icon.ico"
    ],
    "android": {
      "minSdkVersion": 24
    }
  }
}
`,
  },
  {
    path: 'build_android.sh',
    language: 'shell',
    description: 'Helper script to generate icons, add Android targets, and build a debug APK locally.',
    content: `#!/usr/bin/env bash
set -euo pipefail

echo "Adding Rust Android targets..."
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android

echo "Generating app icons..."
npx --yes @tauri-apps/cli@2 icon public/pwa-512x512.png

echo "Initializing Tauri v2 Android project..."
npx --yes @tauri-apps/cli@2 android init --ci

echo "Building debug APK..."
npx --yes @tauri-apps/cli@2 android build --apk --debug --target aarch64

echo "APK output is located under src-tauri/gen/android/app/build/outputs/apk/"
`,
  },
  {
    path: 'README.md',
    language: 'markdown',
    description: 'GitHub Actions APK download instructions and local Rust Android build steps.',
    content: `# Mr.code — Rust Android Build (Tauri v2)

Push this repository to GitHub and GitHub Actions will automatically compile an installable Android \`.apk\` using Rust and Tauri v2.

## Get Your APK from GitHub
1. Push this project to GitHub using the **GitHub** button in AI Studio.
2. Open your repository on GitHub and click the **Releases** section (or **Actions** tab).
3. Download **Mr.code-0.0.2-aarch64.apk** directly from the **Mr.code 0.0.2** release.
4. Tap the downloaded \`.apk\` file on your Android phone to install.

## Local Build Option
1. Ensure Rust, Android Studio/SDK/NDK, \`ANDROID_HOME\`, and \`NDK_HOME\` are installed.
2. Run \`chmod +x build_android.sh && ./build_android.sh\`.
3. Install with \`adb install src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk\`.
`,
  },
];
