mod autostart;
mod commands;
mod elevation;
mod hotkey;
mod models;
mod network;
mod store;
mod tray;
mod update;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::Manager;
use tauri_plugin_global_shortcut::ShortcutState;

use models::StoreFile;

pub struct AppState {
    pub(crate) store: Mutex<StoreFile>,
    pub(crate) data_dir: PathBuf,
    pub(crate) hotkey_warning: Mutex<Option<String>>,
}

/// Если приложение запущено как повышенный помощник (`--elevated-apply`), применяет
/// профиль и возвращает код выхода. В обычном режиме возвращает `None`.
pub fn run_elevated_if_requested() -> Option<i32> {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) != Some("--elevated-apply") {
        return None;
    }

    match (args.get(2), args.get(3)) {
        (Some(request), Some(response)) => Some(elevation::run_helper(
            Path::new(request),
            Path::new(response),
            args.get(4).map(Path::new),
        )),
        _ => Some(2),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main_window(app);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        tray::show_spotlight_window(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            commands::get_state,
            commands::get_adapters,
            commands::save_profile,
            commands::delete_profile,
            commands::apply_profile,
            hotkey::set_hotkey,
            commands::check_update,
            commands::install_update,
            commands::hide_to_tray,
            commands::toggle_maximize,
            commands::is_main_maximized,
            commands::open_spotlight,
            commands::hide_spotlight,
            commands::quit_app,
            autostart::set_autostart,
        ])
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let mut store = store::load_store(&data_dir);
            let warning = hotkey::register_hotkey_on_startup(app, &mut store);

            app.manage(AppState {
                store: Mutex::new(store),
                data_dir,
                hotkey_warning: Mutex::new(warning),
            });

            tray::build_tray(app)?;
            if !autostart::launched_from_autostart()
                && let Some(window) = app.get_webview_window("main")
            {
                let _ = window.show();
                let _ = window.set_focus();
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && (window.label() == "main" || window.label() == "spotlight")
            {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("ошибка при запуске приложения IPCHM");
}
