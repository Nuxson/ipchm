mod elevation;
mod models;
mod network;
mod store;
mod update;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use models::{
    AdapterInfo, AppSnapshot, ApplyProgress, ApplyResult, Profile, ProfileInput, StoreFile,
    DEFAULT_HOTKEY,
};

pub struct AppState {
    store: Mutex<StoreFile>,
    data_dir: PathBuf,
    hotkey_warning: Mutex<Option<String>>,
}

fn display_hotkey(accelerator: &str) -> String {
    accelerator
        .split('+')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" + ")
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = window.emit("main-shown", ());
    }
}

fn show_spotlight_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("spotlight") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = window.emit("spotlight-opened", ());
    }
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "tray-show", "Открыть IPCHM", true, None::<&str>)?;
    let spotlight_item = MenuItem::with_id(
        app,
        "tray-spotlight",
        "Быстрый выбор профиля",
        true,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "tray-quit", "Выход", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &spotlight_item, &separator, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("ipchm-tray")
        .tooltip("IPCHM — профили сети")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-show" => show_main_window(app),
            "tray-spotlight" => show_spotlight_window(app),
            "tray-quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[tauri::command]
fn get_state(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    let store = state
        .store
        .lock()
        .map_err(|_| "Внутренняя ошибка хранилища профилей".to_string())?;
    let warning = state
        .hotkey_warning
        .lock()
        .map_err(|_| "Внутренняя ошибка состояния горячей клавиши".to_string())?
        .clone();

    Ok(AppSnapshot {
        profiles: store.profiles.clone(),
        settings: store.settings.clone(),
        elevated: elevation::is_elevated(),
        data_dir: state.data_dir.display().to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        hotkey_warning: warning,
    })
}

#[tauri::command]
async fn get_adapters() -> Result<Vec<AdapterInfo>, String> {
    tauri::async_runtime::spawn_blocking(network::list_adapters)
        .await
        .map_err(|e| format!("Не удалось выполнить запрос списка адаптеров: {e}"))?
}

#[tauri::command]
fn save_profile(state: State<'_, AppState>, profile: ProfileInput) -> Result<Profile, String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Внутренняя ошибка хранилища профилей".to_string())?;
    let mut working = store.clone();
    let saved = store::upsert_profile(&mut working, &state.data_dir, profile)?;
    *store = working;
    Ok(saved)
}

#[tauri::command]
fn delete_profile(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Внутренняя ошибка хранилища профилей".to_string())?;
    let mut working = store.clone();
    let before = working.profiles.len();
    working.profiles.retain(|profile| profile.id != id);
    if working.profiles.len() == before {
        return Err("Профиль не найден. Возможно, он уже был удалён.".to_string());
    }
    store::save_store(&state.data_dir, &working)?;
    *store = working;
    Ok(())
}

fn emit_apply_progress(
    app: &AppHandle,
    profile_id: &str,
    profile_name: &str,
    stage: &str,
    message: &str,
) {
    let _ = app.emit(
        "apply-progress",
        ApplyProgress {
            profile_id: profile_id.to_string(),
            profile_name: profile_name.to_string(),
            stage: stage.to_string(),
            message: message.to_string(),
        },
    );
}

#[tauri::command]
async fn apply_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<ApplyResult, String> {
    let profile = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Внутренняя ошибка хранилища профилей".to_string())?;
        store
            .profiles
            .iter()
            .find(|profile| profile.id == id)
            .cloned()
            .ok_or_else(|| "Профиль не найден. Возможно, он уже был удалён.".to_string())?
    };

    let profile_id = profile.id.clone();
    let profile_name = profile.name.clone();
    let elevated = elevation::is_elevated();

    let progress_app = app.clone();
    let progress_id = profile_id.clone();
    let progress_name = profile_name.clone();
    let progress = move |stage: &str, message: &str| {
        emit_apply_progress(&progress_app, &progress_id, &progress_name, stage, message);
    };

    let outcome = tauri::async_runtime::spawn_blocking(move || {
        if elevated {
            network::apply_profile_with_progress(&profile, &progress)
        } else {
            elevation::apply_with_elevation(&profile, &progress)
        }
    })
    .await;

    match outcome {
        Ok(Ok(result)) => {
            let _ = app.emit("profile-applied", &result);
            Ok(result)
        }
        Ok(Err(error)) => {
            emit_apply_progress(&app, &profile_id, &profile_name, "error", &error);
            Err(error)
        }
        Err(error) => {
            let message = format!("Внутренняя ошибка применения профиля: {error}");
            emit_apply_progress(&app, &profile_id, &profile_name, "error", &message);
            Err(message)
        }
    }
}

#[tauri::command]
fn set_hotkey(
    app: AppHandle,
    state: State<'_, AppState>,
    hotkey: String,
) -> Result<String, String> {
    let new_hotkey = hotkey.trim().to_string();
    if new_hotkey.is_empty() {
        return Err("Сочетание клавиш не может быть пустым".to_string());
    }

    let old_hotkey = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Внутренняя ошибка хранилища профилей".to_string())?;
        store.settings.hotkey.clone()
    };

    let shortcuts = app.global_shortcut();

    if new_hotkey == old_hotkey {
        if !shortcuts.is_registered(new_hotkey.as_str()) {
            shortcuts.register(new_hotkey.as_str()).map_err(|e| {
                format!(
                    "Не удалось назначить сочетание «{}». Возможно, оно уже занято другой программой или содержит неподдерживаемые клавиши. ({e})",
                    display_hotkey(&new_hotkey)
                )
            })?;
        }
        if let Ok(mut warning) = state.hotkey_warning.lock() {
            *warning = None;
        }
        return Ok(new_hotkey);
    }

    // Сначала регистрируем новое сочетание: если оно занято, старое продолжает работать.
    shortcuts.register(new_hotkey.as_str()).map_err(|e| {
        format!(
            "Не удалось назначить сочетание «{}». Возможно, оно уже занято другой программой или содержит неподдерживаемые клавиши. ({e})",
            display_hotkey(&new_hotkey)
        )
    })?;

    if !old_hotkey.is_empty() {
        let _ = shortcuts.unregister(old_hotkey.as_str());
    }

    let persist_result = (|| -> Result<(), String> {
        let mut store = state
            .store
            .lock()
            .map_err(|_| "Внутренняя ошибка хранилища профилей".to_string())?;
        let mut working = store.clone();
        working.settings.hotkey = new_hotkey.clone();
        store::save_store(&state.data_dir, &working)?;
        *store = working;
        Ok(())
    })();

    if let Err(error) = persist_result {
        // Возвращаем прежнюю комбинацию, если не удалось сохранить настройку.
        let _ = shortcuts.unregister(new_hotkey.as_str());
        if !old_hotkey.is_empty() {
            let _ = shortcuts.register(old_hotkey.as_str());
        }
        return Err(error);
    }

    if let Ok(mut warning) = state.hotkey_warning.lock() {
        *warning = None;
    }
    Ok(new_hotkey)
}

#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<models::UpdateInfo>, String> {
    update::check(&app).await
}

#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    update::install(&app).await
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

#[tauri::command]
fn toggle_maximize(app: AppHandle) -> bool {
    if let Some(window) = app.get_webview_window("main") {
        let is_maximized = window.is_maximized().unwrap_or(false);
        if is_maximized {
            let _ = window.unmaximize();
            false
        } else {
            let _ = window.maximize();
            true
        }
    } else {
        false
    }
}

#[tauri::command]
fn is_main_maximized(app: AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|window| window.is_maximized().ok())
        .unwrap_or(false)
}

#[tauri::command]
fn open_spotlight(app: AppHandle) {
    show_spotlight_window(&app);
}

#[tauri::command]
fn hide_spotlight(app: AppHandle) {
    if let Some(window) = app.get_webview_window("spotlight") {
        let _ = window.hide();
    }
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

fn register_hotkey_on_startup(app: &tauri::App, store: &mut StoreFile) -> Option<String> {
    let shortcuts = app.global_shortcut();
    let saved = store.settings.hotkey.clone();

    if let Err(error) = shortcuts.register(saved.as_str()) {
        let fallback = DEFAULT_HOTKEY.to_string();
        if saved != fallback {
            match shortcuts.register(fallback.as_str()) {
                Ok(()) => {
                    store.settings.hotkey = fallback.clone();
                    let data_dir = app
                        .path()
                        .app_data_dir()
                        .map(|dir| store::save_store(&dir, store));
                    let _ = data_dir;
                    return Some(format!(
                        "Не удалось зарегистрировать сочетание «{}» ({error}). Назначено сочетание по умолчанию «{}».",
                        display_hotkey(&saved),
                        display_hotkey(&fallback)
                    ));
                }
                Err(fallback_error) => {
                    return Some(format!(
                        "Не удалось зарегистрировать глобальную горячую клавишу: {fallback_error}. Назначьте другое сочетание в параметрах."
                    ));
                }
            }
        }
        return Some(format!(
            "Не удалось зарегистрировать глобальную горячую клавишу «{}» ({error}). Назначьте другое сочетание в параметрах.",
            display_hotkey(&saved)
        ));
    }

    None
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
            show_main_window(app);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        show_spotlight_window(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            get_state,
            get_adapters,
            save_profile,
            delete_profile,
            apply_profile,
            set_hotkey,
            check_update,
            install_update,
            hide_to_tray,
            toggle_maximize,
            is_main_maximized,
            open_spotlight,
            hide_spotlight,
            quit_app,
        ])
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let mut store = store::load_store(&data_dir);
            let warning = register_hotkey_on_startup(app, &mut store);

            app.manage(AppState {
                store: Mutex::new(store),
                data_dir,
                hotkey_warning: Mutex::new(warning),
            });

            build_tray(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" || window.label() == "spotlight" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("ошибка при запуске приложения IPCHM");
}
