use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::net::Ipv4Addr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use windows_sys::Win32::Security::Cryptography::{
    BCRYPT_USE_SYSTEM_PREFERRED_RNG, BCryptGenRandom,
};

use crate::models::{DnsMode, IpMode, Profile, ProfileInput, STORE_VERSION, StoreFile};

static ID_COUNTER: AtomicU64 = AtomicU64::new(1);
static NONCE_FALLBACK_COUNTER: AtomicU64 = AtomicU64::new(1);

pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn store_path(data_dir: &Path) -> PathBuf {
    data_dir.join("state.json")
}

pub fn random_nonce() -> String {
    let mut bytes = [0u8; 16];
    let status = unsafe {
        BCryptGenRandom(
            std::ptr::null_mut(),
            bytes.as_mut_ptr(),
            bytes.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status >= 0 {
        const HEX: &[u8; 16] = b"0123456789abcdef";
        let mut out = String::with_capacity(bytes.len() * 2);
        for byte in bytes {
            out.push(HEX[(byte >> 4) as usize] as char);
            out.push(HEX[(byte & 0x0f) as usize] as char);
        }
        return out;
    }

    format!(
        "fallback-{:x}-{:x}-{:x}",
        std::process::id(),
        now_millis(),
        NONCE_FALLBACK_COUNTER.fetch_add(1, Ordering::Relaxed)
    )
}

fn temp_json_path(path: &Path) -> PathBuf {
    let suffix = random_nonce();
    match path.file_name().and_then(|name| name.to_str()) {
        Some(name) => path.with_file_name(format!(".{name}.{suffix}.tmp")),
        None => path.with_extension(format!("{suffix}.tmp")),
    }
}

fn write_new_file(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Не даём другому процессу открыть временный файл, пока он пишется:
        // это защищает от подмены на ссылку/hardlink в момент записи.
        options.share_mode(0);
    }
    let mut file = options.open(path)?;
    file.write_all(bytes)?;
    file.flush()
}

fn write_json_atomic_impl<T: serde::Serialize>(
    path: &Path,
    value: &T,
    allow_direct_fallback: bool,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Не удалось создать папку данных: {e}"))?;
    }
    let bytes = serde_json::to_vec_pretty(value)
        .map_err(|e| format!("Не удалось сериализовать данные: {e}"))?;

    let mut last_error = None;
    for _ in 0..8 {
        let tmp = temp_json_path(path);
        match write_new_file(&tmp, &bytes) {
            Ok(()) => match fs::rename(&tmp, path) {
                Ok(()) => return Ok(()),
                Err(error) => {
                    let _ = fs::remove_file(&tmp);
                    last_error = Some(error);
                }
            },
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {
                last_error = Some(error);
            }
            Err(error) => {
                return Err(format!("Не удалось сохранить данные: {error}"));
            }
        }
    }

    if allow_direct_fallback {
        // На Windows переименование поверх существующего файла может быть запрещено
        // антивирусом или другим процессом. Для обычного state.json в папке
        // пользователя допустима прямая запись; для обмена с повышенным процессом
        // используется только безопасный вариант без этой ветки.
        fs::write(path, &bytes).map_err(|e| format!("Не удалось сохранить данные: {e}"))?;
        return Ok(());
    }

    Err(format!(
        "Не удалось сохранить данные: {}",
        last_error
            .map(|error| error.to_string())
            .unwrap_or_else(|| "не удалось создать временный файл".to_string())
    ))
}

pub fn write_json_atomic<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), String> {
    write_json_atomic_impl(path, value, true)
}

/// Атомарная запись без прямого перезаписывания по целевому пути.
/// Используется повышенным helper-процессом: временный файл создаётся эксклюзивно
/// со случайным именем, а результат подменяет целевой путь переименованием.
pub fn write_json_atomic_secure<T: serde::Serialize>(path: &Path, value: &T) -> Result<(), String> {
    write_json_atomic_impl(path, value, false)
}

pub fn load_store(data_dir: &Path) -> StoreFile {
    let path = store_path(data_dir);
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(_) => {
            let store = StoreFile::default();
            let _ = save_store(data_dir, &store);
            return store;
        }
    };

    match serde_json::from_slice::<StoreFile>(&bytes) {
        Ok(mut store) => {
            if store.version == 0 {
                store.version = STORE_VERSION;
            }
            if store.settings.hotkey.trim().is_empty() {
                store.settings.hotkey = crate::models::DEFAULT_HOTKEY.to_string();
            }
            store
        }
        Err(_) => {
            // Повреждённый файл не должен блокировать запуск: сохраняем резервную копию.
            let backup = data_dir.join(format!("state.corrupt-{}.json", now_millis()));
            let _ = fs::rename(&path, backup);
            let store = StoreFile::default();
            let _ = save_store(data_dir, &store);
            store
        }
    }
}

pub fn save_store(data_dir: &Path, store: &StoreFile) -> Result<(), String> {
    write_json_atomic(&store_path(data_dir), store)
}

fn new_id(existing: &[Profile]) -> String {
    loop {
        let candidate = format!(
            "p-{:x}-{:x}",
            now_millis(),
            ID_COUNTER.fetch_add(1, Ordering::Relaxed)
        );
        if !existing.iter().any(|p| p.id == candidate) {
            return candidate;
        }
    }
}

pub fn parse_ipv4(value: &str) -> Option<Ipv4Addr> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.split('.').count() != 4 {
        return None;
    }
    trimmed.parse::<Ipv4Addr>().ok()
}

pub fn validate_subnet_mask(value: &str) -> Result<(), String> {
    let mask = parse_ipv4(value).ok_or_else(|| "Некорректная маска подсети".to_string())?;
    let bits = u32::from(mask);
    if bits == 0 {
        return Err("Маска подсети не может быть 0.0.0.0".to_string());
    }
    let inverted = !bits;
    if (inverted & inverted.wrapping_add(1)) != 0 {
        return Err("Маска подсети должна быть непрерывной, например 255.255.255.0".to_string());
    }
    Ok(())
}

/// Проверяет профиль и возвращает понятное пользователю сообщение об ошибке.
pub fn validate_profile(profile: &Profile) -> Result<(), String> {
    let name = profile.name.trim();
    if name.is_empty() {
        return Err("Введите название профиля".to_string());
    }
    if name.chars().count() > 48 {
        return Err("Название профиля не должно превышать 48 символов".to_string());
    }

    if profile.ip_mode == IpMode::Static {
        let ip = parse_ipv4(&profile.ip_address)
            .ok_or_else(|| "Укажите корректный IP-адрес, например 192.168.1.50".to_string())?;
        if ip.is_unspecified() || ip.is_broadcast() {
            return Err("IP-адрес не может быть 0.0.0.0 или 255.255.255.255".to_string());
        }
        validate_subnet_mask(&profile.subnet_mask)?;

        let gateway = profile.gateway.trim();
        if !gateway.is_empty() {
            let gw = parse_ipv4(gateway).ok_or_else(|| {
                "Укажите корректный основной шлюз или оставьте поле пустым".to_string()
            })?;
            if gw.is_unspecified() || gw.is_broadcast() {
                return Err("Основной шлюз не может быть 0.0.0.0 или 255.255.255.255".to_string());
            }
            if gw == ip {
                return Err("Основной шлюз не может совпадать с IP-адресом".to_string());
            }
        }
    }

    if profile.dns_mode == DnsMode::Manual {
        let primary = parse_ipv4(&profile.dns_primary)
            .ok_or_else(|| "Укажите корректный предпочитаемый DNS-сервер".to_string())?;
        if primary.is_unspecified() || primary.is_broadcast() {
            return Err("Предпочитаемый DNS-сервер указан неверно".to_string());
        }
        let secondary = profile.dns_secondary.trim();
        if !secondary.is_empty() {
            let dns = parse_ipv4(secondary).ok_or_else(|| {
                "Укажите корректный альтернативный DNS-сервер или оставьте поле пустым".to_string()
            })?;
            if dns.is_unspecified() || dns.is_broadcast() {
                return Err("Альтернативный DNS-сервер указан неверно".to_string());
            }
        }
    }

    Ok(())
}

/// Создаёт или обновляет профиль, проверяет уникальность имени и сохраняет хранилище.
pub fn upsert_profile(
    store: &mut StoreFile,
    data_dir: &Path,
    input: ProfileInput,
) -> Result<Profile, String> {
    let now = now_millis();
    let name = input.name.trim().to_string();
    let adapter_id = input.adapter_id.trim().to_string();
    let adapter_name = input.adapter_name.trim().to_string();

    let duplicate = store
        .profiles
        .iter()
        .any(|p| p.name.eq_ignore_ascii_case(&name) && input.id.as_deref() != Some(p.id.as_str()));
    if !name.is_empty() && duplicate {
        return Err("Профиль с таким названием уже существует".to_string());
    }

    let existing_index = match input.id.as_deref() {
        Some(id) if !id.is_empty() => Some(
            store
                .profiles
                .iter()
                .position(|p| p.id == id)
                .ok_or_else(|| "Профиль не найден. Возможно, он уже был удалён.".to_string())?,
        ),
        _ => None,
    };

    let mut profile = Profile {
        id: input
            .id
            .clone()
            .filter(|id| !id.is_empty())
            .unwrap_or_else(|| new_id(&store.profiles)),
        name,
        adapter_id,
        adapter_name,
        ip_mode: input.ip_mode,
        ip_address: input.ip_address.trim().to_string(),
        subnet_mask: input.subnet_mask.trim().to_string(),
        gateway: input.gateway.trim().to_string(),
        dns_mode: input.dns_mode,
        dns_primary: input.dns_primary.trim().to_string(),
        dns_secondary: input.dns_secondary.trim().to_string(),
        created_at: now,
        updated_at: now,
    };

    validate_profile(&profile)?;

    if let Some(index) = existing_index {
        profile.created_at = store.profiles[index].created_at;
        store.profiles[index] = profile.clone();
    } else {
        store.profiles.push(profile.clone());
    }

    save_store(data_dir, store)?;
    Ok(profile)
}
