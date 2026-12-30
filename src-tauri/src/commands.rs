use tauri::{AppHandle, Emitter, Manager, State};

use crate::models::{
    AdapterInfo, AppSnapshot, ApplyProgress, ApplyResult, Profile, ProfileInput, UpdateInfo,
};
use crate::tray::show_spotlight_window;
use crate::{AppState, autostart, elevation, network, store, update};

#[tauri::command]
pub fn get_state(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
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
        autostart: autostart::is_enabled(),
        data_dir: state.data_dir.display().to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        hotkey_warning: warning,
    })
}

#[tauri::command]
pub async fn get_adapters() -> Result<Vec<AdapterInfo>, String> {
    tauri::async_runtime::spawn_blocking(network::list_adapters)
        .await
        .map_err(|e| format!("Не удалось выполнить запрос списка адаптеров: {e}"))?
}

#[tauri::command]
pub fn save_profile(state: State<'_, AppState>, profile: ProfileInput) -> Result<Profile, String> {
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
pub fn delete_profile(state: State<'_, AppState>, id: String) -> Result<(), String> {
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
pub async fn apply_profile(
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
pub async fn check_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    update::check(&app).await
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    update::install(&app).await
}

#[tauri::command]
pub fn hide_to_tray(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

#[tauri::command]
pub fn toggle_maximize(app: AppHandle) -> bool {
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
pub fn is_main_maximized(app: AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|window| window.is_maximized().ok())
        .unwrap_or(false)
}

#[tauri::command]
pub fn open_spotlight(app: AppHandle) {
    show_spotlight_window(&app);
}

#[tauri::command]
pub fn hide_spotlight(app: AppHandle) {
    if let Some(window) = app.get_webview_window("spotlight") {
        let _ = window.hide();
    }
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}
