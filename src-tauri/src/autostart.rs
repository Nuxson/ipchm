use auto_launch::{AutoLaunch, AutoLaunchBuilder, WindowsEnableMode};

use crate::models::APP_NAME;

pub const AUTOSTART_ARG: &str = "--autostart";

fn manager() -> Result<AutoLaunch, String> {
    let exe = std::env::current_exe()
        .map_err(|error| format!("Не удалось определить путь к приложению: {error}"))?;
    let mut builder = AutoLaunchBuilder::new();
    builder
        .set_app_name(APP_NAME)
        .set_app_path(&exe.to_string_lossy())
        .set_windows_enable_mode(WindowsEnableMode::CurrentUser)
        .set_args(&[AUTOSTART_ARG]);
    builder
        .build()
        .map_err(|error| format!("Не удалось подготовить автозапуск: {error}"))
}

pub fn launched_from_autostart() -> bool {
    std::env::args().any(|arg| arg == AUTOSTART_ARG)
}

pub fn is_enabled() -> bool {
    manager()
        .and_then(|manager| {
            manager
                .is_enabled()
                .map_err(|error| format!("Не удалось проверить автозапуск: {error}"))
        })
        .unwrap_or(false)
}

#[tauri::command]
pub fn set_autostart(enabled: bool) -> Result<bool, String> {
    let manager = manager()?;
    if enabled {
        manager
            .enable()
            .map_err(|error| format!("Не удалось включить автозапуск: {error}"))?;
    } else {
        manager
            .disable()
            .map_err(|error| format!("Не удалось отключить автозапуск: {error}"))?;
    }
    manager
        .is_enabled()
        .map_err(|error| format!("Не удалось проверить автозапуск: {error}"))
}
