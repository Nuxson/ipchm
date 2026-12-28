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

.EXAMPLE
    .\scripts\release.ps1 -NotesFile .github\release-notes\v1.2.0.md
#>
param(
    [string]$Repo = "Nuxson/ipchm",
    [string]$NotesFile = "",
    [switch]$GenerateNotes,
    [switch]$SkipBuild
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

if (-not $env:TAURI_SIGNING_PRIVATE_KEY) {
    $defaultKey = Join-Path $env:USERPROFILE ".tauri\ipchm-updater.key"
    if (Test-Path $defaultKey) {
        $env:TAURI_SIGNING_PRIVATE_KEY = $defaultKey
    } else {
        Fail "Не задан TAURI_SIGNING_PRIVATE_KEY и не найден ключ $defaultKey"
    }
}

if (-not $SkipBuild) {
    Write-Host "Сборка IPCHM $version с подписью обновлений..." -ForegroundColor Cyan
    & cmd /c "npx --yes @tauri-apps/cli@^2 build"
    if ($LASTEXITCODE -ne 0) { Fail "Сборка завершилась с ошибкой (код $LASTEXITCODE)" }
}

$nsisDir = Join-Path $root "target/release/bundle/nsis"
$setupName = "IPCHM_${version}_x64-setup.exe"
$setupPath = Join-Path $nsisDir $setupName
$sigPath = "$setupPath.sig"
$portablePath = Join-Path $root "target/release/ipchm.exe"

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
