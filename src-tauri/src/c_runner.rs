use serde::{Deserialize, Serialize};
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
