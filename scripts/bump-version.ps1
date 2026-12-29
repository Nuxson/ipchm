#Requires -Version 5.1
<#
.SYNOPSIS
    Поднимает версию IPCHM, обновляет файлы версии и создаёт коммит.

.DESCRIPTION
    По умолчанию увеличивает patch-версию (например, 1.2.3 -> 1.2.4),
    синхронизирует src-tauri/tauri.conf.json, src-tauri/Cargo.toml и Cargo.lock
    (только пакет ipchm), затем коммитит изменения. Можно указать точную версию
    через -Version или выбрать -Bump minor/major.

    С -Push коммит отправляется в origin. С -Tag создаётся тег v<версия>;
    вместе с -Push тег тоже отправляется и запускает сборку релиза в GitHub Actions.

    По умолчанию в коммит попадают файлы версии и уже подготовленные в индексе
    изменения; неподготовленные изменения остаются в рабочей копии. С -All
    скрипт сначала выполняет git add -A и включает в коммит все текущие изменения.

.EXAMPLE
    .\scripts\bump-version.ps1
    Увеличивает patch-версию и коммитит файлы версии (и всё, что уже в индексе)
    с сообщением "Release v<версия>".

.EXAMPLE
    .\scripts\bump-version.ps1 -Version 1.3.0
    Устанавливает указанную версию и коммитит изменения.

.EXAMPLE
    .\scripts\bump-version.ps1 -All -Tag -Push
    Увеличивает patch-версию, включает в коммит все текущие изменения, создаёт
    тег и отправляет ветку с тегом в origin.

.EXAMPLE
    .\scripts\bump-version.ps1 -Bump minor -Tag -Push
    Увеличивает minor-версию, создаёт тег и отправляет коммит с тегом в origin.
#>
param(
    [string]$Version = "",
    [ValidateSet("patch", "minor", "major")]
    [string]$Bump = "patch",
    [string]$Message = "",
    [switch]$All,
    [switch]$Tag,
    [switch]$Push
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Fail([string]$Text) {
    [Console]::Error.WriteLine("Ошибка: $Text")
    exit 1
}

function Read-Utf8([string]$RelativePath) {
    $path = Join-Path $root $RelativePath
    if (-not (Test-Path -LiteralPath $path)) {
        Fail "Не найден файл: $RelativePath"
    }
    return [System.IO.File]::ReadAllText($path)
}

function Write-Utf8([string]$RelativePath, [string]$Content) {
    $path = Join-Path $root $RelativePath
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($path, $Content, $encoding)
}

function Replace-MatchValue([string]$Text, [System.Text.RegularExpressions.Match]$Match, [int]$GroupIndex, [string]$Value) {
    $group = $Match.Groups[$GroupIndex]
    return $Text.Substring(0, $group.Index) + $Value + $Text.Substring($group.Index + $group.Length)
}

function Compare-Version([string]$Left, [string]$Right) {
    $a = @($Left.Split('.') | ForEach-Object { [int]$_ })
    $b = @($Right.Split('.') | ForEach-Object { [int]$_ })
    for ($i = 0; $i -lt 3; $i++) {
        if ($a[$i] -ne $b[$i]) {
            if ($a[$i] -gt $b[$i]) { return 1 }
            return -1
        }
    }
    return 0
}

if (-not (Test-Path -LiteralPath (Join-Path $root ".git"))) {
    & git rev-parse --is-inside-work-tree *> $null
    if ($LASTEXITCODE -ne 0) {
        Fail "Скрипт нужно запускать внутри git-репозитория IPCHM."
    }
}

$confRel = "src-tauri/tauri.conf.json"
$cargoRel = "src-tauri/Cargo.toml"
$lockRel = "Cargo.lock"

$confText = Read-Utf8 $confRel
$cargoText = Read-Utf8 $cargoRel
$lockText = Read-Utf8 $lockRel

$confMatch = [regex]::Match($confText, '(?m)^(\s*"version"\s*:\s*")(\d+\.\d+\.\d+)(")')
if (-not $confMatch.Success) {
    Fail "Не удалось определить текущую версию в $confRel."
}
$currentVersion = $confMatch.Groups[2].Value

$cargoMatch = [regex]::Match($cargoText, '(?m)^(version\s*=\s*")(\d+\.\d+\.\d+)(")')
if (-not $cargoMatch.Success) {
    Fail "Не удалось определить версию пакета в $cargoRel."
}
$cargoVersion = $cargoMatch.Groups[2].Value
if ($cargoVersion -ne $currentVersion) {
    Fail "Версии не совпадают: $confRel = $currentVersion, $cargoRel = $cargoVersion. Сначала синхронизируйте их вручную."
}

$lockPattern = '(?m)^(\[\[package\]\]\r?\nname = "ipchm"\r?\nversion = ")(\d+\.\d+\.\d+)(")'
$lockMatches = [regex]::Matches($lockText, $lockPattern)
if ($lockMatches.Count -ne 1) {
    Fail "В $lockRel не найден ровно один пакет ipchm с версией."
}
$lockMatch = $lockMatches[0]
$lockVersion = $lockMatch.Groups[2].Value
if ($lockVersion -ne $currentVersion) {
    Fail "Версия пакета ipchm в $lockRel ($lockVersion) не совпадает с текущей ($currentVersion). Сначала синхронизируйте файлы версии."
}

if ($Version) {
    $newVersion = $Version.Trim()
    if ($newVersion -notmatch '^\d+\.\d+\.\d+$') {
        Fail "Версия должна быть в формате X.Y.Z, например 1.2.4. Получено: $Version"
    }
} else {
    $parts = @($currentVersion.Split('.') | ForEach-Object { [int]$_ })
    switch ($Bump) {
        "major" { $newVersion = "{0}.0.0" -f ($parts[0] + 1) }
        "minor" { $newVersion = "{0}.{1}.0" -f $parts[0], ($parts[1] + 1) }
        default { $newVersion = "{0}.{1}.{2}" -f $parts[0], $parts[1], ($parts[2] + 1) }
    }
}

if ((Compare-Version $newVersion $currentVersion) -le 0) {
    Fail "Новая версия $newVersion должна быть больше текущей $currentVersion."
}

$tagName = "v$newVersion"
& git rev-parse -q --verify "refs/tags/$tagName" *> $null
if ($LASTEXITCODE -eq 0) {
    Fail "Тег $tagName уже существует. Выберите другую версию."
}

$newConfText = Replace-MatchValue $confText $confMatch 2 $newVersion
$newCargoText = Replace-MatchValue $cargoText $cargoMatch 2 $newVersion
$newLockText = Replace-MatchValue $lockText $lockMatch 2 $newVersion

Write-Utf8 $confRel $newConfText
Write-Utf8 $cargoRel $newCargoText
Write-Utf8 $lockRel $newLockText

if ($All) {
    & git add -A
    if ($LASTEXITCODE -ne 0) {
        Fail "Не удалось подготовить изменения к коммиту (код $LASTEXITCODE)."
    }
}

& git add -- $confRel $cargoRel $lockRel
if ($LASTEXITCODE -ne 0) {
    Fail "Не удалось подготовить файлы версии к коммиту (код $LASTEXITCODE)."
}

$stagedFiles = @(& git diff --cached --name-only)
if ($LASTEXITCODE -ne 0) {
    Fail "Не удалось получить список подготовленных файлов (код $LASTEXITCODE)."
}
if ($stagedFiles.Count -eq 0) {
    Fail "Нет изменений для коммита."
}

Write-Host "Файлы в коммите:"
$stagedFiles | ForEach-Object { Write-Host "  $_" }

$commitMessage = if ($Message.Trim()) { $Message.Trim() } else { "Release v$newVersion" }
& git commit -m $commitMessage
if ($LASTEXITCODE -ne 0) {
    Fail "Не удалось создать коммит (код $LASTEXITCODE)."
}

$commitHash = (& git rev-parse --short HEAD).Trim()
Write-Host "Версия обновлена: $currentVersion -> $newVersion" -ForegroundColor Green
Write-Host "Коммит: $commitHash ($commitMessage)"

if ($Tag) {
    & git tag $tagName
    if ($LASTEXITCODE -ne 0) {
        Fail "Не удалось создать тег $tagName (код $LASTEXITCODE)."
    }
    Write-Host "Создан тег: $tagName"
}

if ($Push) {
    $branch = (& git rev-parse --abbrev-ref HEAD).Trim()
    if (-not $branch -or $branch -eq "HEAD") {
        Fail "Не удалось определить текущую ветку для отправки в origin."
    }
    & git push origin $branch
    if ($LASTEXITCODE -ne 0) {
        Fail "Не удалось отправить ветку $branch в origin (код $LASTEXITCODE)."
    }
    Write-Host "Ветка $branch отправлена в origin."
    if ($Tag) {
        & git push origin $tagName
        if ($LASTEXITCODE -ne 0) {
            Fail "Не удалось отправить тег $tagName в origin (код $LASTEXITCODE)."
        }
        Write-Host "Тег $tagName отправлен в origin — запущена сборка релиза."
    }
}
