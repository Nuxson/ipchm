use std::ffi::OsString;
use std::net::Ipv4Addr;
use std::os::windows::ffi::OsStringExt;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::thread;
use std::time::{Duration, Instant};

use windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW;

use crate::models::{AdapterInfo, ApplyResult, DnsMode, IpMode, Profile};
use crate::store::validate_profile;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CP_OEMCP: u32 = 1;

fn system32_dir() -> PathBuf {
    let mut buffer = [0u16; 260];
    let length = unsafe { GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    if length > 0 && length < buffer.len() {
        return PathBuf::from(OsString::from_wide(&buffer[..length]));
    }
    PathBuf::from(r"C:\Windows\System32")
}

fn system32_exe(name: &str) -> PathBuf {
    system32_dir().join(name)
}

fn powershell_exe() -> PathBuf {
    system32_dir()
        .join("WindowsPowerShell")
        .join("v1.0")
        .join("powershell.exe")
}

fn powershell_command() -> Command {
    let mut command = Command::new(powershell_exe());
    // Не позволяем PowerShell искать модули (NetAdapter, NetTCPIP и др.)
    // в пользовательских папках, доступных на запись обычному процессу:
    // elevated-helper запускает PowerShell от администратора.
    let system_modules = system32_dir()
        .join("WindowsPowerShell")
        .join("v1.0")
        .join("Modules");
    command.env("PSModulePath", system_modules);
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

const ADAPTERS_SCRIPT: &str = r#"
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$adapters = @(Get-NetAdapter | ForEach-Object {
  $a = $_
  $cfg = Get-NetIPConfiguration -InterfaceIndex $a.ifIndex -ErrorAction SilentlyContinue
  $ipIf = Get-NetIPInterface -InterfaceIndex $a.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
  $ips = @($cfg.IPv4Address | ForEach-Object { [string]$_.IPAddress })
  $prefixes = @($cfg.IPv4Address | ForEach-Object { [int]$_.PrefixLength })
  $gw = @($cfg.IPv4DefaultGateway | ForEach-Object { [string]$_.NextHop })
  $dns = @($cfg.DNSServer | Where-Object { $_.AddressFamily -eq 2 } | ForEach-Object { $_.ServerAddresses } | Where-Object { $_ } | ForEach-Object { [string]$_ } | Select-Object -Unique)
  $reg = Get-ItemProperty -Path ("HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\" + $a.InterfaceGuid) -ErrorAction SilentlyContinue
  $dnsStatic = ($null -ne $reg -and $null -ne $reg.NameServer -and ([string]$reg.NameServer).Trim() -ne '')
  [PSCustomObject]@{
    id = [string]$a.InterfaceGuid
    name = [string]$a.Name
    description = [string]$a.InterfaceDescription
    status = [string]$a.Status
    mac = [string]$a.MacAddress
    ifIndex = [int]$a.ifIndex
    linkSpeed = [string]$a.LinkSpeed
    dhcp = ($null -ne $ipIf -and ([string]$ipIf.Dhcp) -eq 'Enabled')
    ipv4 = $ips
    prefixes = $prefixes
    gateway = $gw
    dns = $dns
    dnsStatic = [bool]$dnsStatic
  }
})
ConvertTo-Json -InputObject $adapters -Depth 5 -Compress
"#;

/// Возвращает сетевые адаптеры Windows через PowerShell (NetAdapter + NetIPConfiguration).
pub fn list_adapters() -> Result<Vec<AdapterInfo>, String> {
    let output = powershell_command()
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            ADAPTERS_SCRIPT,
        ])
        .output()
        .map_err(|e| format!("Не удалось запустить PowerShell: {e}"))?;

    if !output.status.success() {
        let detail = decode_console(&output.stderr);
        let detail = if detail.trim().is_empty() {
            decode_console(&output.stdout)
        } else {
            detail
        };
        return Err(format!(
            "Не удалось получить список сетевых адаптеров: {}",
            if detail.trim().is_empty() {
                "неизвестная ошибка PowerShell"
            } else {
                detail.trim()
            }
        ));
    }

    let raw = String::from_utf8_lossy(&output.stdout);
    let raw = raw.trim().trim_start_matches('\u{feff}');
    if raw.is_empty() {
        return Ok(Vec::new());
    }

    let adapters: Vec<AdapterInfo> = serde_json::from_str(raw)
        .map_err(|e| format!("Не удалось разобрать ответ системы об адаптерах: {e}"))?;
    Ok(adapters)
}

fn decode_console(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.to_string();
    }

    // netsh в консольном режиме обычно пишет в OEM-кодировке (например, CP866).
    #[cfg(windows)]
    {
        use windows_sys::Win32::Globalization::MultiByteToWideChar;
        let len = unsafe {
            MultiByteToWideChar(
                CP_OEMCP,
                0,
                bytes.as_ptr(),
                bytes.len() as i32,
                std::ptr::null_mut(),
                0,
            )
        };
        if len > 0 {
            let mut buf = vec![0u16; len as usize];
            let written = unsafe {
                MultiByteToWideChar(
                    CP_OEMCP,
                    0,
                    bytes.as_ptr(),
                    bytes.len() as i32,
                    buf.as_mut_ptr(),
                    len,
                )
            };
            if written > 0 {
                buf.truncate(written as usize);
                return String::from_utf16_lossy(&buf);
            }
        }
    }

    String::from_utf8_lossy(bytes).to_string()
}

fn run_netsh(args: &[String]) -> Result<(), String> {
    let output = Command::new(system32_exe("netsh.exe"))
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Не удалось запустить netsh: {e}"))?;

    if output.status.success() {
        return Ok(());
    }

    let mut detail = decode_console(&output.stdout);
    let stderr = decode_console(&output.stderr);
    if !stderr.trim().is_empty() {
        if !detail.trim().is_empty() {
            detail.push(' ');
        }
        detail.push_str(&stderr);
    }
    let normalized = detail.split_whitespace().collect::<Vec<_>>().join(" ");
    Err(if normalized.is_empty() {
        format!("netsh завершился с кодом {:?}", output.status.code())
    } else {
        normalized
    })
}

fn name_arg(adapter: &str) -> String {
    format!("name={adapter}")
}

fn set_address_dhcp_cmd(adapter: &str) -> Vec<String> {
    vec![
        "interface".into(),
        "ipv4".into(),
        "set".into(),
        "address".into(),
        name_arg(adapter),
        "source=dhcp".into(),
    ]
}

fn set_address_static_cmd(adapter: &str, ip: &str, mask: &str, gateway: &str) -> Vec<String> {
    let mut cmd = vec![
        "interface".into(),
        "ipv4".into(),
        "set".into(),
        "address".into(),
        name_arg(adapter),
        "source=static".into(),
        format!("address={ip}"),
        format!("mask={mask}"),
    ];
    if gateway.trim().is_empty() {
        cmd.push("gateway=none".into());
    } else {
        cmd.push(format!("gateway={}", gateway.trim()));
        cmd.push("gwmetric=1".into());
    }
    cmd
}

fn add_address_cmd(adapter: &str, ip: &str, mask: &str) -> Vec<String> {
    vec![
        "interface".into(),
        "ipv4".into(),
        "add".into(),
        "address".into(),
        name_arg(adapter),
        format!("address={ip}"),
        format!("mask={mask}"),
    ]
}

fn set_dns_static_cmd(adapter: &str, primary: &str) -> Vec<String> {
    vec![
        "interface".into(),
        "ipv4".into(),
        "set".into(),
        "dnsservers".into(),
        name_arg(adapter),
        "source=static".into(),
        format!("address={}", primary.trim()),
        "register=primary".into(),
        "validate=no".into(),
    ]
}

fn add_dns_cmd(adapter: &str, server: &str, index: u32) -> Vec<String> {
    vec![
        "interface".into(),
        "ipv4".into(),
        "add".into(),
        "dnsservers".into(),
        name_arg(adapter),
        format!("address={}", server.trim()),
        format!("index={index}"),
        "validate=no".into(),
    ]
}

fn set_dns_dhcp_cmd(adapter: &str) -> Vec<String> {
    vec![
        "interface".into(),
        "ipv4".into(),
        "set".into(),
        "dnsservers".into(),
        name_arg(adapter),
        "source=dhcp".into(),
    ]
}

fn prefix_to_mask(prefix: u32) -> String {
    let prefix = prefix.min(32);
    let bits = if prefix == 0 {
        0
    } else {
        u32::MAX << (32 - prefix)
    };
    Ipv4Addr::from(bits).to_string()
}

fn build_apply_commands(adapter: &str, profile: &Profile) -> Vec<Vec<String>> {
    let mut commands = Vec::new();

    match profile.ip_mode {
        IpMode::Dhcp => commands.push(set_address_dhcp_cmd(adapter)),
        IpMode::Static => commands.push(set_address_static_cmd(
            adapter,
            profile.ip_address.trim(),
            profile.subnet_mask.trim(),
            profile.gateway.trim(),
        )),
    }

    match profile.dns_mode {
        DnsMode::Auto => commands.push(set_dns_dhcp_cmd(adapter)),
        DnsMode::Manual => {
            commands.push(set_dns_static_cmd(adapter, &profile.dns_primary));
            if !profile.dns_secondary.trim().is_empty() {
                commands.push(add_dns_cmd(adapter, &profile.dns_secondary, 2));
            }
        }
    }

    commands
}

fn build_rollback_commands(adapter: &AdapterInfo) -> Vec<Vec<String>> {
    let mut commands = Vec::new();

    if adapter.dhcp || adapter.ipv4.is_empty() {
        commands.push(set_address_dhcp_cmd(&adapter.name));
    } else {
        let prefix = adapter.prefixes.first().copied().unwrap_or(24);
        let gateway = adapter.gateway.first().map(String::as_str).unwrap_or("");
        commands.push(set_address_static_cmd(
            &adapter.name,
            &adapter.ipv4[0],
            &prefix_to_mask(prefix),
            gateway,
        ));
        for (index, ip) in adapter.ipv4.iter().enumerate().skip(1) {
            let item_prefix = adapter.prefixes.get(index).copied().unwrap_or(prefix);
            commands.push(add_address_cmd(&adapter.name, ip, &prefix_to_mask(item_prefix)));
        }
    }

    if adapter.dns_static && !adapter.dns.is_empty() {
        commands.push(set_dns_static_cmd(&adapter.name, &adapter.dns[0]));
        for (index, dns) in adapter.dns.iter().enumerate().skip(1) {
            commands.push(add_dns_cmd(&adapter.name, dns, (index + 1) as u32));
        }
    } else {
        commands.push(set_dns_dhcp_cmd(&adapter.name));
    }

    commands
}

fn mask_to_prefix(mask: &str) -> Option<u32> {
    let mask = crate::store::parse_ipv4(mask)?;
    let bits = u32::from(mask);
    let inverted = !bits;
    if (inverted & inverted.wrapping_add(1)) != 0 {
        return None;
    }
    Some(bits.leading_ones())
}

fn parse_ipv4(value: &str) -> Option<Ipv4Addr> {
    crate::store::parse_ipv4(value)
}

fn adapter_mismatches(profile: &Profile, adapter: &AdapterInfo) -> Vec<String> {
    let mut issues = Vec::new();

    match profile.ip_mode {
        IpMode::Dhcp => {
            if !adapter.dhcp {
                issues.push("адаптер не переведён на получение IP по DHCP".to_string());
            } else {
                let has_usable_ipv4 = adapter.ipv4.iter().any(|value| {
                    parse_ipv4(value).is_some_and(|ip| !ip.is_link_local())
                });
                if !has_usable_ipv4 {
                    issues.push("по DHCP не получен IPv4-адрес".to_string());
                }
            }
        }
        IpMode::Static => {
            if adapter.dhcp {
                issues.push("адаптер продолжает использовать DHCP".to_string());
            }

            match parse_ipv4(&profile.ip_address) {
                Some(expected_ip) => {
                    match adapter
                        .ipv4
                        .iter()
                        .position(|value| parse_ipv4(value) == Some(expected_ip))
                    {
                        Some(index) => {
                            if let Some(expected_prefix) = mask_to_prefix(&profile.subnet_mask) {
                                let actual_prefix = adapter.prefixes.get(index).copied();
                                if actual_prefix != Some(expected_prefix) {
                                    issues.push(format!(
                                        "маска подсети не соответствует профилю (ожидается /{expected_prefix})"
                                    ));
                                }
                            }
                        }
                        None => issues.push(format!(
                            "IP-адрес {} не назначен адаптеру",
                            profile.ip_address.trim()
                        )),
                    }
                }
                None => issues.push("в профиле указан некорректный IP-адрес".to_string()),
            }

            let expected_gateway = profile.gateway.trim();
            if expected_gateway.is_empty() {
                if !adapter.gateway.is_empty() {
                    issues.push(format!(
                        "основной шлюз не сброшен ({})",
                        adapter.gateway.join(", ")
                    ));
                }
            } else if let Some(expected_gw) = parse_ipv4(expected_gateway) {
                if !adapter
                    .gateway
                    .iter()
                    .any(|value| parse_ipv4(value) == Some(expected_gw))
                {
                    issues.push(format!("основной шлюз {expected_gateway} не назначен"));
                }
            }
        }
    }

    match profile.dns_mode {
        DnsMode::Auto => {
            if adapter.dns_static {
                issues.push("DNS не переведён в автоматический режим".to_string());
            }
        }
        DnsMode::Manual => {
            if !adapter.dns_static {
                issues.push("DNS-серверы не заданы вручную".to_string());
            }
            let mut expected_dns: Vec<Ipv4Addr> = Vec::new();
            for value in [&profile.dns_primary, &profile.dns_secondary] {
                if let Some(dns) = parse_ipv4(value) {
                    expected_dns.push(dns);
                }
            }
            let actual_dns: Vec<Option<Ipv4Addr>> = adapter
                .dns
                .iter()
                .map(|value| parse_ipv4(value))
                .collect();
            let expected_opt: Vec<Option<Ipv4Addr>> =
                expected_dns.iter().copied().map(Some).collect();
            if !expected_dns.is_empty() && actual_dns != expected_opt {
                let actual = if adapter.dns.is_empty() {
                    "не заданы".to_string()
                } else {
                    adapter.dns.join(", ")
                };
                let expected = expected_dns
                    .iter()
                    .map(ToString::to_string)
                    .collect::<Vec<_>>()
                    .join(", ");
                issues.push(format!(
                    "DNS-серверы не соответствуют профилю (ожидаются {expected}, сейчас {actual})"
                ));
            }
        }
    }

    issues
}

fn is_adapter_connected(adapter: &AdapterInfo) -> bool {
    adapter.status.eq_ignore_ascii_case("up")
}

/// Шлюз, доступность которого покажет, что адаптер подключён к нужной сети,
/// а не просто получил параметры профиля при поднятом линке.
fn verification_gateway(profile: &Profile, adapter: &AdapterInfo) -> Option<Ipv4Addr> {
    match profile.ip_mode {
        IpMode::Static => parse_ipv4(&profile.gateway),
        IpMode::Dhcp => adapter
            .gateway
            .iter()
            .find_map(|value| parse_ipv4(value)),
    }
}

fn verification_source_ip(profile: &Profile, adapter: &AdapterInfo) -> Option<Ipv4Addr> {
    if profile.ip_mode == IpMode::Static {
        if let Some(expected) = parse_ipv4(&profile.ip_address) {
            if adapter
                .ipv4
                .iter()
                .any(|value| parse_ipv4(value) == Some(expected))
            {
                return Some(expected);
            }
        }
    }

    adapter
        .ipv4
        .iter()
        .filter_map(|value| parse_ipv4(value))
        .find(|ip| !ip.is_link_local())
        .or_else(|| adapter.ipv4.iter().find_map(|value| parse_ipv4(value)))
}

fn ping_gateway(source: Ipv4Addr, gateway: Ipv4Addr) -> bool {
    let source = source.to_string();
    let gateway = gateway.to_string();
    let output = Command::new(system32_exe("ping.exe"))
        .args(["-4", "-n", "1", "-w", "1200", "-S", &source, &gateway])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    matches!(output, Ok(output) if output.status.success())
}

/// Некоторые устройства не отвечают на ICMP, но успешно отвечают на ARP.
/// Проверяем состояние соседней записи только после неудачного ping.
fn gateway_resolved_in_arp(adapter: &AdapterInfo, gateway: Ipv4Addr) -> bool {
    if adapter.if_index == 0 {
        return false;
    }

    let script = format!(
        "$state = Get-NetNeighbor -InterfaceIndex {} -AddressFamily IPv4 -IPAddress '{}' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty State; [Console]::Out.Write([string]$state)",
        adapter.if_index, gateway
    );
    let output = powershell_command()
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &script,
        ])
        .output();

    match output {
        Ok(output) if output.status.success() => {
            let state = String::from_utf8_lossy(&output.stdout);
            let state = state.trim();
            state.eq_ignore_ascii_case("Reachable") || state.eq_ignore_ascii_case("Permanent")
        }
        _ => false,
    }
}

fn gateway_reachable(adapter: &AdapterInfo, source: Ipv4Addr, gateway: Ipv4Addr) -> bool {
    ping_gateway(source, gateway) || gateway_resolved_in_arp(adapter, gateway)
}

/// Дожидается, пока Windows применит настройки, и убеждается, что параметры
/// адаптера совпадают с профилем, подключение активно, а шлюз выбранной сети
/// действительно доступен с этого адаптера.
fn verify_applied(
    profile: &Profile,
    adapter_id: &str,
    progress: &dyn Fn(&str, &str),
) -> Result<AdapterInfo, String> {
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut attempt = 0u32;

    loop {
        attempt += 1;
        if attempt == 1 {
            progress(
                "verifying",
                "Проверка применённых параметров и доступности сети…",
            );
        } else {
            progress(
                "verifying",
                &format!("Ожидание применения настроек Windows… проверка {attempt}"),
            );
        }
        let issue = match list_adapters() {
            Ok(adapters) => {
                if let Some(adapter) = adapters
                    .iter()
                    .find(|item| item.id.eq_ignore_ascii_case(adapter_id))
                {
                    let issues = adapter_mismatches(profile, adapter);
                    if !issues.is_empty() {
                        issues.join("; ")
                    } else if !is_adapter_connected(adapter) {
                        let status = if adapter.status.trim().is_empty() {
                            "неизвестно"
                        } else {
                            adapter.status.trim()
                        };
                        format!("адаптер не подключён (состояние: {status})")
                    } else if let Some(gateway) = verification_gateway(profile, adapter) {
                        match verification_source_ip(profile, adapter) {
                            Some(source) => {
                                if gateway_reachable(adapter, source, gateway) {
                                    return Ok(adapter.clone());
                                }
                                format!(
                                    "основной шлюз {gateway} недоступен с адреса {source} (нет отклика) — проверьте, что адаптер подключён к сети этого профиля"
                                )
                            }
                            None => format!(
                                "не удалось определить IPv4-адрес адаптера для проверки шлюза {gateway}"
                            ),
                        }
                    } else {
                        return Ok(adapter.clone());
                    }
                } else {
                    "сетевой адаптер не найден после применения настроек".to_string()
                }
            }
            Err(error) => format!("не удалось проверить параметры адаптера: {error}"),
        };

        if Instant::now() >= deadline {
            return Err(issue);
        }
        thread::sleep(Duration::from_millis(350));
    }
}

fn rollback_adapter(adapter: &AdapterInfo) -> bool {
    let rollback = build_rollback_commands(adapter);
    let mut rollback_ok = true;
    for command in &rollback {
        if run_netsh(command).is_err() {
            rollback_ok = false;
        }
    }
    rollback_ok
}

fn rollback_message(prefix: &str, rollback_ok: bool) -> String {
    if rollback_ok {
        format!("{prefix}. Прежние параметры адаптера восстановлены.")
    } else {
        format!(
            "{prefix}. Не удалось полностью восстановить прежние параметры — проверьте настройки адаптера вручную."
        )
    }
}

fn apply_to_adapter(
    profile: &Profile,
    adapter: &AdapterInfo,
    progress: &dyn Fn(&str, &str),
) -> Result<ApplyResult, String> {
    let commands = build_apply_commands(&adapter.name, profile);
    let total = commands.len();
    let mut failed: Option<String> = None;

    for (index, command) in commands.iter().enumerate() {
        progress(
            "applying",
            &format!(
                "Применение параметров адаптера «{}»: шаг {} из {}…",
                adapter.name,
                index + 1,
                total
            ),
        );
        if let Err(detail) = run_netsh(command) {
            failed = Some(detail);
            break;
        }
    }

    if let Some(detail) = failed {
        // Откатываем изменения, чтобы не оставить адаптер в половинчатом состоянии.
        progress(
            "rollback",
            &format!("Ошибка netsh, откат параметров адаптера «{}»…", adapter.name),
        );
        let rollback_ok = rollback_adapter(adapter);
        let prefix = format!(
            "Не удалось применить настройки к адаптеру «{}»: {}",
            adapter.name, detail
        );
        return Err(rollback_message(&prefix, rollback_ok));
    }

    // Подтверждаем, что Windows действительно применила параметры профиля,
    // и проверяем подключение адаптера. При неудаче возвращаем снимок настроек.
    if let Err(detail) = verify_applied(profile, &adapter.id, progress) {
        progress(
            "rollback",
            &format!(
                "Проверка не пройдена, откат параметров адаптера «{}»…",
                adapter.name
            ),
        );
        let rollback_ok = rollback_adapter(adapter);
        let prefix = format!(
            "Профиль «{}» не подтверждён на адаптере «{}»: {}",
            profile.name, adapter.name, detail
        );
        return Err(rollback_message(&prefix, rollback_ok));
    }

    let message = format!(
        "Профиль «{}» применён к адаптеру «{}» и проверен",
        profile.name, adapter.name
    );
    progress("done", &message);

    Ok(ApplyResult {
        ok: true,
        profile_id: profile.id.clone(),
        profile_name: profile.name.clone(),
        adapter_name: adapter.name.clone(),
        message,
    })
}

/// Применяет профиль от имени текущего процесса. Требует прав администратора.
/// Сообщает о стадиях процесса через `progress(stage, message)`.
pub fn apply_profile_with_progress(
    profile: &Profile,
    progress: &dyn Fn(&str, &str),
) -> Result<ApplyResult, String> {
    validate_profile(profile)?;

    if profile.adapter_id.trim().is_empty() {
        return Err(
            "Для профиля не выбран сетевой адаптер. Откройте IPCHM и выберите адаптер в настройках профиля."
                .to_string(),
        );
    }

    progress("preparing", "Проверка профиля и чтение параметров адаптера…");
    let adapters = list_adapters()
        .map_err(|e| format!("Не удалось получить список сетевых адаптеров: {e}"))?;

    let adapter = adapters
        .iter()
        .find(|a| a.id.eq_ignore_ascii_case(profile.adapter_id.trim()))
        .ok_or_else(|| {
            let name = if profile.adapter_name.trim().is_empty() {
                "выбранный ранее"
            } else {
                profile.adapter_name.trim()
            };
            format!(
                "Сетевой адаптер «{name}» не найден. Возможно, он отключён или удалён — выберите другой адаптер в настройках профиля."
            )
        })?;

    apply_to_adapter(profile, adapter, progress)
}
