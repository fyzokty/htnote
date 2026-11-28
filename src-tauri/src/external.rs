//! All OS open operations pass here; release builds cannot enable recording.
use crate::error::AppError;
use crate::settings::TerminalLaunch;
use std::path::Path;
use tauri_plugin_opener::OpenerExt;

pub fn validate_url(target: &str) -> Result<(), AppError> {
    let lower = target.to_ascii_lowercase();
    if !(lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("mailto:"))
    {
        return Err(AppError::InvalidName(
            "Unsupported external URL scheme".into(),
        ));
    }
    let url =
        tauri::Url::parse(target).map_err(|error| AppError::InvalidName(error.to_string()))?;
    if !matches!(url.scheme(), "http" | "https" | "mailto") {
        return Err(AppError::InvalidName(
            "Unsupported external URL scheme".into(),
        ));
    }
    Ok(())
}

#[cfg(debug_assertions)]
fn log_override() -> Option<std::path::PathBuf> {
    std::env::var_os("HTNOTE_EXTERNAL_OPEN_LOG")
        .filter(|value| !value.is_empty())
        .map(Into::into)
}

#[cfg(debug_assertions)]
fn with_log(
    log: Option<&Path>,
    kind: &str,
    target: &str,
    command: Option<&str>,
    action: impl FnOnce() -> Result<(), AppError>,
) -> Result<(), AppError> {
    use std::io::Write;
    // Serialize append operations across URL/asset/reveal commands.
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    if let Some(path) = log {
        let _guard = LOCK
            .lock()
            .map_err(|error| AppError::Internal(error.to_string()))?;
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)?;
        let mut row = serde_json::json!({ "kind": kind, "target": target });
        if let Some(command) = command {
            row["command"] = command.into();
        }
        let mut line = serde_json::to_vec(&row)?;
        line.push(b'\n');
        file.write_all(&line)?;
        return Ok(());
    }
    action()
}

fn perform(
    _kind: &str,
    _target: &str,
    _command: Option<&str>,
    action: impl FnOnce() -> Result<(), AppError>,
) -> Result<(), AppError> {
    #[cfg(debug_assertions)]
    {
        with_log(log_override().as_deref(), _kind, _target, _command, action)
    }
    #[cfg(not(debug_assertions))]
    {
        action()
    }
}

pub fn open_url(app: &tauri::AppHandle, target: &str) -> Result<(), AppError> {
    validate_url(target)?;
    perform("url", target, None, || {
        app.opener()
            .open_url(target, None::<&str>)
            .map_err(|error| AppError::Io(std::io::Error::other(error)))
    })
}

pub fn open_path(app: &tauri::AppHandle, path: &Path) -> Result<(), AppError> {
    let display_path = crate::fs_util::display_path(path);
    let target = display_path.to_string_lossy();
    perform("path", &target, None, || {
        app.opener()
            .open_path(target.as_ref(), None::<&str>)
            .map_err(|error| AppError::Io(std::io::Error::other(error)))
    })
}

pub fn reveal_in_dir(path: &Path) -> Result<(), AppError> {
    perform("reveal", &path.to_string_lossy(), None, || {
        tauri_plugin_opener::reveal_item_in_dir(path)
            .map_err(|error| AppError::Io(std::io::Error::other(error)))
    })
}

fn terminal_program(launch: TerminalLaunch) -> Option<&'static str> {
    match launch {
        TerminalLaunch::Shell => None,
        TerminalLaunch::Claude => Some("claude"),
        TerminalLaunch::Codex => Some("codex"),
        TerminalLaunch::Gemini => Some("gemini"),
    }
}

pub fn open_terminal(dir: &Path, launch: TerminalLaunch) -> Result<(), AppError> {
    let program = terminal_program(launch);
    perform("terminal", &dir.to_string_lossy(), Some(program.unwrap_or("shell")), || {
        spawn_terminal(dir, program)
    })
}

#[cfg(not(target_os = "macos"))]
fn find_in_path(program: &str) -> Option<std::path::PathBuf> {
    std::env::var_os("PATH").and_then(|paths| {
        std::env::split_paths(&paths).map(|path| path.join(program)).find(|path| {
            if !path.is_file() { return false; }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                path.metadata().is_ok_and(|metadata| metadata.permissions().mode() & 0o111 != 0)
            }
            #[cfg(not(unix))]
            true
        })
    })
}

#[cfg(windows)]
fn spawn_terminal(dir: &Path, program: Option<&str>) -> Result<(), AppError> {
    use std::os::windows::process::CommandExt;
    let shell = find_in_path("pwsh.exe").unwrap_or_else(|| "powershell.exe".into());
    let mut command = std::process::Command::new(shell);
    command.current_dir(dir).creation_flags(0x00000010).arg("-NoExit");
    if let Some(program) = program {
        command.args(["-Command", program]);
    }
    command.spawn()?;
    Ok(())
}

#[cfg(any(target_os = "macos", test))]
fn quote_posix(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

#[cfg(any(target_os = "macos", test))]
fn terminal_applescript(dir: &str, program: &str) -> String {
    let script = format!("cd {} && {program}", quote_posix(dir));
    let escaped = script.replace('\\', "\\\\").replace('"', "\\\"");
    format!("tell application \"Terminal\"\n do script \"{escaped}\"\n activate\nend tell")
}

#[cfg(target_os = "macos")]
fn spawn_terminal(dir: &Path, program: Option<&str>) -> Result<(), AppError> {
    if let Some(program) = program {
        std::process::Command::new("osascript")
            .args(["-e", &terminal_applescript(&dir.to_string_lossy(), program)])
            .spawn()?;
    } else {
        std::process::Command::new("open").args(["-a", "Terminal"]).arg(dir).spawn()?;
    }
    Ok(())
}

#[cfg(not(any(windows, target_os = "macos")))]
fn spawn_terminal(dir: &Path, program: Option<&str>) -> Result<(), AppError> {
    for name in ["x-terminal-emulator", "gnome-terminal", "konsole", "xfce4-terminal", "xterm"] {
        if let Some(path) = find_in_path(name) {
            let mut command = std::process::Command::new(path);
            command.current_dir(dir);
            if let Some(program) = program {
                command.args([if name == "gnome-terminal" { "--" } else { "-e" }, program]);
            }
            command.spawn()?;
            return Ok(());
        }
    }
    Err(AppError::Io(std::io::Error::new(std::io::ErrorKind::NotFound, "No terminal emulator found in PATH")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_explicit_supported_url_schemes_are_allowed() {
        for target in [
            "http://example.com",
            "https://example.com",
            "HTTPS://example.com",
            "mailto:user@example.com",
        ] {
            validate_url(target).unwrap();
        }
        for target in [
            "javascript:alert(1)",
            "file:///C:/secret",
            "data:text/html,attack",
            "https:example.com",
            "//example.com",
            " https://example.com",
            "https://",
        ] {
            assert!(validate_url(target).is_err(), "{target}");
        }
    }

    #[cfg(debug_assertions)]
    #[test]
    fn log_appends_json_lines_without_calling_os_and_propagates_io_errors() {
        let dir = tempfile::tempdir().unwrap();
        let log = dir.path().join("external.jsonl");
        let target = "C:\\Export\\quoted\"\nfile.html";
        for kind in ["url", "path", "reveal"] {
            with_log(Some(&log), kind, target, None, || panic!("OS operation ran")).unwrap();
        }
        let contents = std::fs::read_to_string(&log).unwrap();
        let rows: Vec<serde_json::Value> = contents
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        assert_eq!(rows.len(), 3);
        for (row, kind) in rows.iter().zip(["url", "path", "reveal"]) {
            assert_eq!(*row, serde_json::json!({ "kind": kind, "target": target }));
        }
        assert!(
            with_log(Some(dir.path()), "url", "https://example.com", None, || panic!(
                "must not fall back to OS"
            ))
            .is_err()
        );
        let called = std::cell::Cell::new(false);
        with_log(None, "url", "https://example.com", None, || {
            called.set(true);
            Ok(())
        })
        .unwrap();
        assert!(called.get());
    }

    #[cfg(debug_assertions)]
    #[test]
    fn terminal_log_records_only_the_fixed_launch_selection_without_opening_os() {
        let dir = tempfile::tempdir().unwrap();
        let log = dir.path().join("terminal.jsonl");
        let target = "C:\\Notes\\quoted\" folder";
        for launch in [TerminalLaunch::Shell, TerminalLaunch::Claude, TerminalLaunch::Codex, TerminalLaunch::Gemini] {
            let command = terminal_program(launch).unwrap_or("shell");
            with_log(Some(&log), "terminal", target, Some(command), || panic!("OS operation ran")).unwrap();
        }
        let contents = std::fs::read_to_string(&log).unwrap();
        let rows: Vec<serde_json::Value> = contents.lines().map(|line| serde_json::from_str(line).unwrap()).collect();
        assert_eq!(rows.len(), 4);
        for (row, command) in rows.iter().zip(["shell", "claude", "codex", "gemini"]) {
            assert_eq!(*row, serde_json::json!({ "kind": "terminal", "target": target, "command": command }));
        }
        assert!(with_log(Some(dir.path()), "terminal", target, Some("shell"), || panic!("OS operation ran")).is_err());
    }

    #[test]
    fn macos_scripts_escape_paths_for_both_shell_and_applescript() {
        for (path, quoted, escaped) in [
            ("/Notes", "'/Notes'", "'/Notes'"),
            ("/My Notes", "'/My Notes'", "'/My Notes'"),
            (r#"/Notes/"quoted""#, r#"'/Notes/"quoted"'"#, r#"'/Notes/\"quoted\"'"#),
            ("/Ada's Notes", "'/Ada'\\''s Notes'", "'/Ada'\\\\''s Notes'"),
            (r#"/Notes/\"quoted\""#, r#"'/Notes/\"quoted\"'"#, r#"'/Notes/\\\"quoted\\\"'"#),
            (r#"/Ada's \"Notes\"\folder"#, r#"'/Ada'\''s \"Notes\"\folder'"#, r#"'/Ada'\\''s \\\"Notes\\\"\\folder'"#),
        ] {
            assert_eq!(quote_posix(path), quoted);
            assert_eq!(terminal_applescript(path, "claude"), format!("tell application \"Terminal\"\n do script \"cd {escaped} && claude\"\n activate\nend tell"));
        }
    }
}
