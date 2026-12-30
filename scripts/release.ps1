#Requires -Version 5.1
<#
.SYNOPSIS
    Собирает подписанный релиз IPCHM и публикует его на GitHub вместе с latest.json.

.DESCRIPTION
    Версия берётся из src-tauri/tauri.conf.json. Для подписи обновлений нужен
    приватный ключ Tauri в переменной TAURI_SIGNING_PRIVATE_KEY (или локальный
    файл %USERPROFILE%\.tauri\ipchm-updater.key). Скрипт собирает установщик
    и обновлённые артефакты (createUpdaterArtifacts), формирует latest.json
    для tauri-plugin-updater и создаёт/обновляет GitHub Release.

.PARAMETER Repo
    Репозиторий GitHub в формате owner/name. По умолчанию Nuxson/ipchm.

.PARAMETER NotesFile
    Файл с текстом примечаний к релизу (Markdown). Если не задан, используется
    .github/release-notes/v<версия>.md при наличии.

.PARAMETER GenerateNotes
    Если файл примечаний не найден, попросить GitHub сгенерировать примечания
    из истории коммитов.

.PARAMETER SkipBuild
    Не запускать сборку Tauri, использовать уже готовые артефакты в target/release.

.PARAMETER BuildOnly
    Только собрать установщик и портативный exe без ключа подписи и без публикации.

.PARAMETER Sign
    Подписать уже собранный установщик в target/release перед публикацией (вместе с -SkipBuild).

.EXAMPLE
    .\scripts\release.ps1 -NotesFile .github\release-notes\v1.2.0.md
#>
param(
    [string]$Repo = "Nuxson/ipchm",
    [string]$NotesFile = "",
    [switch]$GenerateNotes,
    [switch]$SkipBuild,
    [switch]$BuildOnly,
    [switch]$Sign
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Fail([string]$Message) {
    Write-Error $Message
    exit 1
}

$confPath = Join-Path $root "src-tauri/tauri.conf.json"
$conf = Get-Content $confPath -Raw -Encoding UTF8 | ConvertFrom-Json
$version = [string]$conf.version
if (-not $version) { Fail "Не удалось определить версию из $confPath" }
$tag = "v$version"

$cargoToml = Get-Content (Join-Path $root "src-tauri/Cargo.toml") -Raw -Encoding UTF8
if ($cargoToml -notmatch '(?m)^version\s*=\s*"([^"]+)"') {
    Fail "Не удалось определить версию из src-tauri/Cargo.toml"
}
$cargoVersion = $Matches[1]
if ($cargoVersion -ne $version) {
    Fail "Версии не совпадают: tauri.conf.json = $version, Cargo.toml = $cargoVersion"
}

$nsisDir = Join-Path $root "target/release/bundle/nsis"
$setupName = "IPCHM_${version}_x64-setup.exe"
$setupPath = Join-Path $nsisDir $setupName
$sigPath = "$setupPath.sig"
$portablePath = Join-Path $root "target/release/ipchm.exe"

$needsSigning = (-not $BuildOnly) -and ((-not $SkipBuild) -or $Sign)
$signingKeyPath = $null
if ($needsSigning) {
    if (-not $env:TAURI_SIGNING_PRIVATE_KEY -and -not $env:TAURI_SIGNING_PRIVATE_KEY_PATH) {
        $defaultKey = Join-Path $env:USERPROFILE ".tauri\ipchm-updater.key"
        if (Test-Path $defaultKey) {
            $signingKeyPath = $defaultKey
        } else {
            Fail "Не задан TAURI_SIGNING_PRIVATE_KEY и не найден ключ $defaultKey"
        }
    } elseif ($env:TAURI_SIGNING_PRIVATE_KEY -and (Test-Path -LiteralPath $env:TAURI_SIGNING_PRIVATE_KEY)) {
        $signingKeyPath = $env:TAURI_SIGNING_PRIVATE_KEY
    }
}

$tauriCli = Join-Path $root "node_modules\.bin\tauri.cmd"
if (-not $SkipBuild) {
    $savedKey = $env:TAURI_SIGNING_PRIVATE_KEY
    $savedKeyPath = $env:TAURI_SIGNING_PRIVATE_KEY_PATH
    $savedKeyPassword = $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD
    $buildOverridePath = Join-Path ([System.IO.Path]::GetTempPath()) ("ipchm-tauri-build-" + [Guid]::NewGuid().ToString("N") + ".json")
    [System.IO.File]::WriteAllText($buildOverridePath, '{"bundle":{"createUpdaterArtifacts":false}}', [System.Text.UTF8Encoding]::new($false))

    # Сборка и npm ci не должны видеть ключ подписи: build.rs, proc-macro и
    # зависимости не должны иметь возможности его прочитать.
    Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY, Env:TAURI_SIGNING_PRIVATE_KEY_PATH, Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
    $installExitCode = 1
    $buildExitCode = 1
    try {
        Write-Host "Установка зафиксированной версии Tauri CLI..." -ForegroundColor Cyan
        & npm.cmd ci --ignore-scripts --no-audit --no-fund
        $installExitCode = $LASTEXITCODE
        if ($installExitCode -eq 0) {
            if (-not (Test-Path -LiteralPath $tauriCli)) {
                Fail "Не найден Tauri CLI после установки зависимостей: $tauriCli"
            }
            Write-Host "Сборка IPCHM $version без доступа к ключу подписи..." -ForegroundColor Cyan
            & $tauriCli build --config $buildOverridePath
            $buildExitCode = $LASTEXITCODE
        }
    } finally {
        if ($savedKey) { $env:TAURI_SIGNING_PRIVATE_KEY = $savedKey }
        if ($savedKeyPath) { $env:TAURI_SIGNING_PRIVATE_KEY_PATH = $savedKeyPath }
        if ($savedKeyPassword) { $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $savedKeyPassword }
        Remove-Item $buildOverridePath -Force -ErrorAction SilentlyContinue
    }
    if ($installExitCode -ne 0) { Fail "Не удалось установить зависимости Tauri CLI (код $installExitCode)" }
    if ($buildExitCode -ne 0) { Fail "Сборка завершилась с ошибкой (код $buildExitCode)" }

    if (-not (Test-Path -LiteralPath $setupPath)) { Fail "Не найден установщик после сборки: $setupPath" }
}

if ($BuildOnly) {
    foreach ($path in @($setupPath, $portablePath)) {
        if (-not (Test-Path $path)) { Fail "Не найден артефакт сборки: $path" }
    }
    Write-Host "Сборка $tag завершена без подписи и публикации." -ForegroundColor Green
    exit 0
}

if ($needsSigning) {
    if (-not (Test-Path -LiteralPath $setupPath)) { Fail "Не найден установщик для подписи: $setupPath" }
    Remove-Item $sigPath -Force -ErrorAction SilentlyContinue

    Write-Host "Подпись установщика ключом обновлений..." -ForegroundColor Cyan
    $signArgs = @("signer", "sign", "--app-version", $version)
    if ($signingKeyPath) {
        Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue
        $signArgs += @("--private-key-path", $signingKeyPath)
    } elseif (-not $env:TAURI_SIGNING_PRIVATE_KEY -and $env:TAURI_SIGNING_PRIVATE_KEY_PATH) {
        $signArgs += @("--private-key-path", $env:TAURI_SIGNING_PRIVATE_KEY_PATH)
    }
    $signArgs += $setupPath
    & $tauriCli @signArgs
    if ($LASTEXITCODE -ne 0) { Fail "Не удалось подписать установщик (код $LASTEXITCODE)" }

    # Дальше ключ не нужен: не передаём его дочерним gh и другим процессам.
    Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY, Env:TAURI_SIGNING_PRIVATE_KEY_PATH, Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
}

foreach ($path in @($setupPath, $sigPath, $portablePath)) {
    if (-not (Test-Path $path)) { Fail "Не найден артефакт сборки: $path" }
}

$signature = (Get-Content $sigPath -Raw -Encoding UTF8).Trim()
if (-not $signature) { Fail "Файл подписи пуст: $sigPath" }

$notes = ""
$resolvedNotesFile = ""
if ($NotesFile) {
    if (-not (Test-Path $NotesFile)) { Fail "Не найден файл примечаний: $NotesFile" }
    $resolvedNotesFile = (Resolve-Path $NotesFile).Path
} else {
    $defaultNotes = Join-Path $root ".github/release-notes/$tag.md"
    if (Test-Path $defaultNotes) {
        $resolvedNotesFile = $defaultNotes
    }
}
if ($resolvedNotesFile) {
    $notes = Get-Content $resolvedNotesFile -Raw -Encoding UTF8
}
if (-not $notes.Trim()) {
    $notes = "IPCHM $tag"
}

$manifestPath = Join-Path $nsisDir "latest.json"
$manifestUrl = "https://github.com/$Repo/releases/download/$tag/$setupName"

function Write-LatestManifest([string]$Text) {
    $manifest = [ordered]@{
        version   = $version
        notes     = $Text
        pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        platforms = [ordered]@{
            "windows-x86_64" = [ordered]@{
                signature = $signature
                url       = $manifestUrl
            }
        }
    }
    $json = $manifest | ConvertTo-Json -Depth 6
    [System.IO.File]::WriteAllText($manifestPath, $json, [System.Text.UTF8Encoding]::new($false))
}

function Invoke-Gh {
    & gh @args
    if ($LASTEXITCODE -ne 0) { Fail "Команда gh завершилась с ошибкой (код $LASTEXITCODE): gh $($args -join ' ')" }
}

$releaseExists = $true
$previousErrorAction = $ErrorActionPreference
$ErrorActionPreference = "Continue"
& gh release view $tag --repo $Repo *> $null
$viewExitCode = $LASTEXITCODE
$ErrorActionPreference = $previousErrorAction
if ($viewExitCode -ne 0) { $releaseExists = $false }

if (-not $releaseExists) {
    if ($GenerateNotes -and -not $resolvedNotesFile) {
        Write-LatestManifest $notes
        Invoke-Gh release create $tag $setupPath $sigPath $portablePath $manifestPath `
            --repo $Repo --title "IPCHM $tag" --generate-notes --latest
        $body = (& gh release view $tag --repo $Repo --json body -q .body)
        if ($LASTEXITCODE -ne 0) { Fail "Не удалось получить примечания созданного релиза" }
        $body = ([string]$body).Trim()
        if ($body) {
            Write-LatestManifest $body
            Invoke-Gh release upload $tag $manifestPath --repo $Repo --clobber
        }
    } else {
        Write-LatestManifest $notes
        $notesPath = Join-Path $nsisDir "release-notes.md"
        [System.IO.File]::WriteAllText($notesPath, $notes, [System.Text.UTF8Encoding]::new($false))
        Invoke-Gh release create $tag $setupPath $sigPath $portablePath $manifestPath `
            --repo $Repo --title "IPCHM $tag" --notes-file $notesPath --latest
    }
} else {
    if ($GenerateNotes -and -not $resolvedNotesFile) {
        $body = (& gh release view $tag --repo $Repo --json body -q .body)
        if ($LASTEXITCODE -ne 0) { Fail "Не удалось получить примечания релиза $tag" }
        $body = ([string]$body).Trim()
        if ($body) { $notes = $body }
    }
    Write-LatestManifest $notes
    Invoke-Gh release upload $tag $setupPath $sigPath $portablePath $manifestPath --repo $Repo --clobber
    Invoke-Gh release edit $tag --repo $Repo --latest
}

Write-Host "Релиз $tag опубликован." -ForegroundColor Green
Write-Host "Установщик:  $manifestUrl"
Write-Host "Манифест:    https://github.com/$Repo/releases/latest/download/latest.json"
