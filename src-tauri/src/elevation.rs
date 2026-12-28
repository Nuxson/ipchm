use std::ffi::{c_void, OsStr};
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, HANDLE};
use windows_sys::Win32::Security::{
    GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
use windows_sys::Win32::UI::Shell::ShellExecuteW;
use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

use crate::models::{ApplyResult, Profile};
use crate::network;
use crate::store::write_json_atomic;

static REQUEST_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Serialize, Deserialize)]
struct ElevatedRequest {
    profile: Profile,
}

#[derive(Debug, Serialize, Deserialize)]
struct ElevatedResponse {
    ok: bool,
    result: Option<ApplyResult>,
    error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct ElevatedProgress {
    stage: String,
    message: String,
}

fn to_wide(value: &OsStr) -> Vec<u16> {
    value.encode_wide().chain(std::iter::once(0)).collect()
}

/// Проверяет, запущен ли процесс с повышенными правами (UAC).
pub fn is_elevated() -> bool {
    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return false;
        }

        let mut elevation = TOKEN_ELEVATION { TokenIsElevated: 0 };
        let mut returned = 0u32;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            &mut elevation as *mut TOKEN_ELEVATION as *mut c_void,
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut returned,
        );
        CloseHandle(token);
        ok != 0 && elevation.TokenIsElevated != 0
    }
}

fn elevated_temp_dir() -> PathBuf {
    match std::env::var_os("LOCALAPPDATA") {
        Some(dir) => PathBuf::from(dir)
            .join("ru.nuxson.ipchm")
            .join("elevated"),
        None => std::env::temp_dir().join("ipchm-elevated"),
    }
}

fn cleanup_files(paths: &[PathBuf]) {
    for path in paths {
        let _ = fs::remove_file(path);
        let mut tmp = path.as_os_str().to_os_string();
        tmp.push(".tmp");
        let _ = fs::remove_file(PathBuf::from(tmp));
    }
}

/// Запускает дочерний экземпляр приложения с правами администратора (UAC) и ждёт результат.
/// Стадии применения передаются через `progress(stage, message)`.
pub fn apply_with_elevation(
    profile: &Profile,
    progress: &dyn Fn(&str, &str),
) -> Result<ApplyResult, String> {
    let exe = std::env::current_exe()
        .map_err(|e| format!("Не удалось определить путь к приложению: {e}"))?;
    let dir = elevated_temp_dir();
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Не удалось подготовить временную папку: {e}"))?;

    let nonce = format!(
        "{:x}-{:x}-{:x}",
        std::process::id(),
        crate::store::now_millis(),
        REQUEST_COUNTER.fetch_add(1, Ordering::Relaxed)
    );
    let request_path = dir.join(format!("request-{nonce}.json"));
    let response_path = dir.join(format!("response-{nonce}.json"));
    let progress_path = dir.join(format!("progress-{nonce}.json"));

    let request = ElevatedRequest {
        profile: profile.clone(),
    };
    write_json_atomic(&request_path, &request)?;

    let params = format!(
        "--elevated-apply \"{}\" \"{}\" \"{}\"",
        request_path.display(),
        response_path.display(),
        progress_path.display()
    );

    progress(
        "uac",
        "Запуск от имени администратора — подтвердите запрос UAC…",
    );

    let verb = to_wide(OsStr::new("runas"));
    let exe_w = to_wide(exe.as_os_str());
    let params_w = to_wide(OsStr::new(&params));

    let shell_result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            exe_w.as_ptr(),
            params_w.as_ptr(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };

    let code = shell_result as isize;
    if code <= 32 {
        let last_error = std::io::Error::from_raw_os_error(unsafe { GetLastError() as i32 });
        cleanup_files(&[request_path, response_path, progress_path]);
        return if code == 5 || last_error.raw_os_error() == Some(5) {
            Err("Windows отклонила запрос прав администратора. Попробуйте ещё раз.".to_string())
        } else if last_error.raw_os_error() == Some(1223) || code == 1223 {
            Err("Запрос прав администратора отменён. Профиль не применён.".to_string())
        } else {
            Err(format!(
                "Не удалось запустить запрос прав администратора (код {code}): {last_error}"
            ))
        };
    }

    // Ожидаем, пока повышенный процесс применит настройки и запишет результат.
    let deadline = Instant::now() + Duration::from_secs(300);
    let mut last_progress: Option<(String, String)> = None;
    let poll_progress = |last: &mut Option<(String, String)>| {
        let Ok(bytes) = fs::read(&progress_path) else {
            return;
        };
        let Ok(item) = serde_json::from_slice::<ElevatedProgress>(&bytes) else {
            return;
        };
        let current = (item.stage, item.message);
        if last.as_ref() != Some(&current) {
            progress(&current.0, &current.1);
            *last = Some(current);
        }
    };

    let response = loop {
        poll_progress(&mut last_progress);
        if response_path.exists() {
            poll_progress(&mut last_progress);
            break fs::read(&response_path)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<ElevatedResponse>(&bytes).ok());
        }
        if Instant::now() >= deadline {
            cleanup_files(&[request_path, response_path, progress_path]);
            return Err(
                "Превышено время ожидания применения профиля. Проверьте настройки адаптера."
                    .to_string(),
            );
        }
        thread::sleep(Duration::from_millis(80));
    };

    cleanup_files(&[request_path, response_path, progress_path]);

    match response {
        Some(resp) if resp.ok => resp
            .result
            .ok_or_else(|| "Повышенный процесс завершился без результата.".to_string()),
        Some(resp) => Err(resp
            .error
            .unwrap_or_else(|| "Не удалось применить профиль.".to_string())),
        None => Err("Не удалось прочитать результат применения профиля.".to_string()),
    }
}

/// Точка входа повышенного экземпляра: применяет профиль, сообщает о стадиях
/// в `progress_path` и записывает ответ в `response_path`.
pub fn run_helper(request_path: &Path, response_path: &Path, progress_path: Option<&Path>) -> i32 {
    let write_progress = |stage: &str, message: &str| {
        if let Some(path) = progress_path {
            let _ = write_json_atomic(
                path,
                &ElevatedProgress {
                    stage: stage.to_string(),
                    message: message.to_string(),
                },
            );
        }
    };

    let response = match fs::read(request_path)
        .map_err(|e| format!("Не удалось прочитать запрос: {e}"))
        .and_then(|bytes| {
            serde_json::from_slice::<ElevatedRequest>(&bytes)
                .map_err(|e| format!("Некорректный запрос: {e}"))
        }) {
        Ok(request) => match network::apply_profile_with_progress(
            &request.profile,
            &|stage, message| write_progress(stage, message),
        ) {
            Ok(result) => ElevatedResponse {
                ok: true,
                result: Some(result),
                error: None,
            },
            Err(error) => ElevatedResponse {
                ok: false,
                result: None,
                error: Some(error),
            },
        },
        Err(error) => ElevatedResponse {
            ok: false,
            result: None,
            error: Some(error),
        },
    };

    let _ = write_json_atomic(response_path, &response);
    if response.ok { 0 } else { 1 }
}
