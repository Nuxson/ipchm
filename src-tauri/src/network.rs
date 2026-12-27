use std::net::Ipv4Addr;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::thread;
use std::time::Duration;

use crate::models::{AdapterInfo, ApplyResult, DnsMode, IpMode, Profile};
use crate::store::validate_profile;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CP_OEMCP: u32 = 1;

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
    let output = Command::new("powershell.exe")
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            ADAPTERS_SCRIPT,
        ])
        .creation_flags(CREATE_NO_WINDOW)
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
    let output = Command::new("netsh")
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

fn apply_to_adapter(profile: &Profile, adapter: &AdapterInfo) -> Result<ApplyResult, String> {
    let commands = build_apply_commands(&adapter.name, profile);
    let mut failed: Option<String> = None;

    for command in &commands {
        if let Err(detail) = run_netsh(command) {
            failed = Some(detail);
            break;
        }
    }

    if let Some(detail) = failed {
        // Откатываем изменения, чтобы не оставить адаптер в половинчатом состоянии.
        let rollback = build_rollback_commands(adapter);
        let mut rollback_ok = true;
        for command in &rollback {
            if run_netsh(command).is_err() {
                rollback_ok = false;
            }
        }

        let mut message = format!(
            "Не удалось применить настройки к адаптеру «{}»: {}",
            adapter.name, detail
        );
        if rollback_ok {
            message.push_str(". Прежние параметры адаптера восстановлены.");
        } else {
            message.push_str(
                ". Не удалось полностью восстановить прежние параметры — проверьте настройки адаптера вручную.",
            );
        }
        return Err(message);
    }

    // Даём Windows немного времени, чтобы применить изменения до обновления интерфейса.
    thread::sleep(Duration::from_millis(250));

    Ok(ApplyResult {
        ok: true,
        profile_id: profile.id.clone(),
        profile_name: profile.name.clone(),
        adapter_name: adapter.name.clone(),
        message: format!(
            "Профиль «{}» применён к адаптеру «{}»",
            profile.name, adapter.name
        ),
    })
}

/// Применяет профиль от имени текущего процесса. Требует прав администратора.
pub fn apply_profile(profile: &Profile) -> Result<ApplyResult, String> {
    validate_profile(profile)?;

    if profile.adapter_id.trim().is_empty() {
        return Err(
            "Для профиля не выбран сетевой адаптер. Откройте IPCHM и выберите адаптер в настройках профиля."
                .to_string(),
        );
    }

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

    apply_to_adapter(profile, adapter)
}
