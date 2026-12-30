use tauri::{AppHandle, Manager, State};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

use crate::models::{StoreFile, DEFAULT_HOTKEY};
use crate::store;
use crate::AppState;

fn display_hotkey(accelerator: &str) -> String {
    accelerator
        .split('+')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" + ")
}

#[tauri::command]
pub fn set_hotkey(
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

pub(crate) fn register_hotkey_on_startup(
    app: &tauri::App,
    store: &mut StoreFile,
) -> Option<String> {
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
