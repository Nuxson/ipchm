use std::ffi::{c_void, OsStr, OsString};
use std::fs;
use std::io::Read;
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, HANDLE};
use windows_sys::Win32::Security::{
    GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
};
use windows_sys::Win32::System::Com::CoTaskMemFree;
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
use windows_sys::Win32::UI::Shell::{
    FOLDERID_LocalAppData, SHGetKnownFolderPath, ShellExecuteW,
};
use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

use crate::models::{ApplyResult, Profile};
use crate::network;
use crate::store::{random_nonce, write_json_atomic_secure};

const MAX_REQUEST_BYTES: u64 = 64 * 1024;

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

fn elevated_temp_dir() -> Result<PathBuf, String> {
    let mut raw: *mut u16 = std::ptr::null_mut();
    let hr = unsafe {
        SHGetKnownFolderPath(
            &FOLDERID_LocalAppData,
            0,
            std::ptr::null_mut(),
            &mut raw,
        )
    };
    if hr < 0 || raw.is_null() {
        return Err("Не удалось определить папку локальных данных пользователя.".to_string());
    }
    let mut len = 0usize;
    unsafe {
        while *raw.add(len) != 0 {
            len += 1;
        }
    }
    let wide = unsafe { std::slice::from_raw_parts(raw, len) };
    let base = PathBuf::from(OsString::from_wide(wide));
    unsafe { CoTaskMemFree(raw as *const c_void) };
    Ok(base.join("ru.nuxson.ipchm").join("elevated"))
}

const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;

fn is_reparse_point(path: &Path) -> bool {
    match fs::symlink_metadata(path) {
        Ok(meta) => meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0,
        Err(_) => false,
    }
}

fn prepare_elevated_dir() -> Result<PathBuf, String> {
    let dir = elevated_temp_dir()?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Не удалось подготовить временную папку: {e}"))?;

    // Папка обмена с повышенным процессом должна принадлежать приложению,
    // а не быть junction/symlink на чужой каталог.
    if is_reparse_point(&dir) {
        return Err("Временная папка обмена с повышенным процессом недоступна.".to_string());
    }
    if !fs::symlink_metadata(&dir).map(|m| m.is_dir()).unwrap_or(false) {
        return Err("Временная папка обмена с повышенным процессом недоступна.".to_string());
    }
    if let Some(parent) = dir.parent() {
        if is_reparse_point(parent) {
            return Err("Временная папка обмена с повышенным процессом недоступна.".to_string());
        }
    }
    Ok(dir)
}

fn same_dir(left: &Path, right: &Path) -> bool {
    left.to_string_lossy()
        .eq_ignore_ascii_case(&right.to_string_lossy())
}

fn file_name_str(path: &Path) -> Result<&str, String> {
    path.file_name()
        .and_then(OsStr::to_str)
        .ok_or_else(|| "Некорректное имя временного файла.".to_string())
}

fn canonical_in_elevated_dir(path: &Path, dir_canon: &Path) -> Result<(PathBuf, String), String> {
    let name = file_name_str(path)?.to_string();
    let parent = path
        .parent()
        .ok_or_else(|| "Некорректный путь временного файла.".to_string())?;
    let parent_canon = fs::canonicalize(parent)
        .map_err(|_| "Временная папка обмена с повышенным процессом не найдена.".to_string())?;
    if !same_dir(&parent_canon, dir_canon) {
        return Err("Путь находится вне папки обмена с повышенным процессом.".to_string());
    }
    let full = dir_canon.join(&name);
    if is_reparse_point(&full) {
        return Err("Временный файл является ссылкой.".to_string());
    }
    Ok((full, name))
}

fn validate_helper_paths(
    request_path: &Path,
    response_path: &Path,
    progress_path: Option<&Path>,
) -> Result<(PathBuf, PathBuf, Option<PathBuf>), String> {
    let dir = elevated_temp_dir()?;
    if is_reparse_point(&dir) {
        return Err("Временная папка обмена с повышенным процессом недоступна.".to_string());
    }
    if let Some(parent) = dir.parent() {
        if is_reparse_point(parent) {
            return Err("Временная папка обмена с повышенным процессом недоступна.".to_string());
        }
    }
    let dir_canon = fs::canonicalize(&dir)
        .map_err(|_| "Временная папка обмена с повышенным процессом не найдена.".to_string())?;

    let (request, request_name) = canonical_in_elevated_dir(request_path, &dir_canon)?;
    let nonce = request_name
        .strip_prefix("request-")
        .and_then(|value| value.strip_suffix(".json"))
        .ok_or_else(|| "Некорректное имя файла запроса.".to_string())?;
    if nonce.is_empty()
        || nonce.len() > 96
        || !nonce
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() || byte == b'-')
    {
        return Err("Некорректный идентификатор запроса.".to_string());
    }

    let (response, response_name) = canonical_in_elevated_dir(response_path, &dir_canon)?;
    if response_name != format!("response-{nonce}.json") {
        return Err("Некорректное имя файла ответа.".to_string());
    }

    let progress = match progress_path {
        Some(path) => {
            let (progress, progress_name) = canonical_in_elevated_dir(path, &dir_canon)?;
            if progress_name != format!("progress-{nonce}.json") {
                return Err("Некорректное имя файла прогресса.".to_string());
            }
            Some(progress)
        }
        None => None,
    };

    Ok((request, response, progress))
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
    let dir = prepare_elevated_dir()?;

    let nonce = random_nonce();
    let request_path = dir.join(format!("request-{nonce}.json"));
    let response_path = dir.join(format!("response-{nonce}.json"));
    let progress_path = dir.join(format!("progress-{nonce}.json"));

    let request = ElevatedRequest {
        profile: profile.clone(),
    };
    write_json_atomic_secure(&request_path, &request)?;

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
    let (request_path, response_path, progress_path) =
        match validate_helper_paths(request_path, response_path, progress_path) {
            Ok(paths) => paths,
            Err(_) => return 2,
        };
    let write_progress = |stage: &str, message: &str| {
        if let Some(path) = progress_path.as_deref() {
            let _ = write_json_atomic_secure(
                path,
                &ElevatedProgress {
                    stage: stage.to_string(),
                    message: message.to_string(),
                },
            );
        }
    };

    let read_request = || -> Result<Vec<u8>, String> {
        let meta = fs::symlink_metadata(&request_path)
            .map_err(|e| format!("Не удалось прочитать запрос: {e}"))?;
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err("Файл запроса является ссылкой.".to_string());
        }
        if !meta.is_file() || meta.len() > MAX_REQUEST_BYTES {
            return Err("Файл запроса имеет недопустимый размер или тип.".to_string());
        }
        let file = fs::File::open(&request_path)
            .map_err(|e| format!("Не удалось прочитать запрос: {e}"))?;
        let mut bytes = Vec::new();
        file.take(MAX_REQUEST_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| format!("Не удалось прочитать запрос: {e}"))?;
        if bytes.len() as u64 > MAX_REQUEST_BYTES {
            return Err("Файл запроса имеет недопустимый размер.".to_string());
        }
        Ok(bytes)
    };

    let response = match read_request().and_then(|bytes| {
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

    let _ = write_json_atomic_secure(&response_path, &response);
    if response.ok { 0 } else { 1 }
}
