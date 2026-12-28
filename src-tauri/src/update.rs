use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

use crate::models::{UpdateInfo, UpdateProgress};

const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(1800);

fn describe_check_error(error: tauri_plugin_updater::Error) -> String {
    match error {
        tauri_plugin_updater::Error::ReleaseNotFound => {
            "Не удалось проверить обновления: на GitHub пока нет опубликованного манифеста обновлений.".to_string()
        }
        tauri_plugin_updater::Error::Reqwest(_) => {
            "Не удалось проверить обновления: нет связи с GitHub. Проверьте подключение к интернету."
                .to_string()
        }
        other => format!("Не удалось проверить обновления: {other}"),
    }
}

/// Проверяет наличие новой версии в GitHub Releases.
pub async fn check(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
    let updater = app
        .updater_builder()
        .timeout(CHECK_TIMEOUT)
        .build()
        .map_err(describe_check_error)?;
    let update = updater.check().await.map_err(describe_check_error)?;

    Ok(update.map(|release| UpdateInfo {
        version: release.version.clone(),
        current_version: release.current_version.clone(),
        notes: release.body.clone().filter(|text| !text.trim().is_empty()),
        date: release.date.map(|value| value.to_string()),
    }))
}

/// Скачивает и устанавливает доступное обновление. На Windows приложение
/// автоматически закрывается, а установщик перезапускает его после обновления.
pub async fn install(app: &AppHandle) -> Result<(), String> {
    let updater = app
        .updater_builder()
        .timeout(DOWNLOAD_TIMEOUT)
        .build()
        .map_err(describe_check_error)?;
    let update = updater
        .check()
        .await
        .map_err(describe_check_error)?
        .ok_or_else(|| {
            "Новое обновление не найдено. Возможно, установлена актуальная версия.".to_string()
        })?;

    let progress_app = app.clone();
    let mut downloaded = 0u64;
    let _ = app.emit(
        "update-progress",
        UpdateProgress {
            stage: "downloading".to_string(),
            downloaded,
            total: None,
        },
    );

    let bytes = update
        .download(
            move |chunk_length, content_length| {
                downloaded = downloaded.saturating_add(chunk_length as u64);
                let _ = progress_app.emit(
                    "update-progress",
                    UpdateProgress {
                        stage: "downloading".to_string(),
                        downloaded,
                        total: content_length,
                    },
                );
            },
            || {},
        )
        .await
        .map_err(|error| format!("Не удалось скачать обновление: {error}"))?;

    let _ = app.emit(
        "update-progress",
        UpdateProgress {
            stage: "installing".to_string(),
            downloaded,
            total: Some(downloaded),
        },
    );
    // Даём интерфейсу показать статус установки перед завершением процесса.
    thread::sleep(Duration::from_millis(350));

    update
        .install(&bytes)
        .map_err(|error| format!("Не удалось установить обновление: {error}"))?;
    Ok(())
}
