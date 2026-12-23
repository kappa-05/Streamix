[CmdletBinding()]
param(
    [string]$QtDir = "C:\Qt\6.12.1\msvc2022_64",
    [string]$BuildBinDir = "",
    [switch]$BuildInstaller
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host ""
    Write-Host "ERRORE: $Message" -ForegroundColor Red
    exit 1
}

function Step([string]$Message) {
    Write-Host "==> $Message" -ForegroundColor Cyan
}

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DistDir     = Join-Path $ProjectRoot "dist"
$StagingDir  = Join-Path $DistDir "staging"
$InstallerDir = Join-Path $DistDir "installer"
$LibMpvDll   = Join-Path $ProjectRoot "third_party\mpv\libmpv-2.dll"
$QmlDir      = Join-Path $ProjectRoot "qml"
$LicensesDir = Join-Path $ProjectRoot "licenses"
$ReadmeFile  = Join-Path $ProjectRoot "README.md"
$IssFile     = Join-Path $ProjectRoot "installer\Streamix.iss"

$cmakeText = Get-Content -Raw (Join-Path $ProjectRoot "CMakeLists.txt")
if ($cmakeText -notmatch 'project\(\s*Streamix\s+VERSION\s+([0-9]+\.[0-9]+\.[0-9]+)') {
    Fail "Non riesco a leggere la versione da CMakeLists.txt."
}
$AppVersion = $Matches[1]
Step "Streamix versione $AppVersion"

$WinDeployQt = Join-Path $QtDir "bin\windeployqt.exe"
if (-not (Test-Path $WinDeployQt)) {
    Fail "windeployqt non trovato in '$WinDeployQt'. Controlla che Qt 6.12.1 MSVC 2022 64-bit sia installato in C:\Qt, oppure passa -QtDir <cartella del kit>."
}
if (-not (Test-Path $LibMpvDll)) {
    Fail "libmpv-2.dll non trovata in '$LibMpvDll'. Deve stare in Desktop\StreamixNative\third_party\mpv (pacchetto mpv-dev shinchiro)."
}
foreach ($required in @($QmlDir, $LicensesDir, $ReadmeFile, $IssFile)) {
    if (-not (Test-Path $required)) {
        Fail "Manca '$required'. Hai scaricato tutti i file del Blocco 8c nelle cartelle giuste?"
    }
}

if ($BuildBinDir -eq "") {
    $candidates = @()
    $buildRoot = Join-Path $ProjectRoot "build"
    if (Test-Path $buildRoot) {
        $candidates = Get-ChildItem -Path $buildRoot -Recurse -Filter "Streamix.exe" -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -notmatch '\\dist\\' }
    }
    if (-not $candidates) {
        Fail "Nessun Streamix.exe trovato sotto '$buildRoot'. Prima compila in Qt Creator con la configurazione Release (kit Desktop Qt 6.12.1 MSVC2022 64bit), poi rilancia questo script. In alternativa passa -BuildBinDir <cartella che contiene Streamix.exe>."
    }
    $release = $candidates | Where-Object { $_.FullName -match 'Release' } |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($release) {
        $BuildBinDir = $release.DirectoryName
    } else {
        $newest = $candidates | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        Fail "Ho trovato solo build senza 'Release' nel percorso (la piu' recente: '$($newest.FullName)'). Per l'installer serve la build Release: in Qt Creator cambia la configurazione da Debug a Release e compila, poi rilancia lo script."
    }
}
$ExeSource = Join-Path $BuildBinDir "Streamix.exe"
if (-not (Test-Path $ExeSource)) {
    Fail "Streamix.exe non trovato in '$BuildBinDir'."
}
$exeVersion = (Get-Item $ExeSource).VersionInfo.FileVersion
$exeVersionShort = ""
if ($exeVersion -match '^(\d+\.\d+\.\d+)') {
    $exeVersionShort = $Matches[1]
}
if ($exeVersionShort -ne $AppVersion) {
    Fail "Streamix.exe in '$BuildBinDir' e' la versione '$exeVersion', ma CMakeLists.txt dichiara ${AppVersion}: e' una build vecchia. Ricompila in Release in Qt Creator e rilancia lo script."
}
Step "Build Release: $ExeSource (versione $exeVersionShort)"

# Sicurezza: cancella solo dist\staging dentro il progetto, mai altro.
$resolvedDist = [System.IO.Path]::GetFullPath($DistDir)
$resolvedStaging = [System.IO.Path]::GetFullPath($StagingDir)
if (-not $resolvedStaging.StartsWith($resolvedDist, [System.StringComparison]::OrdinalIgnoreCase)) {
    Fail "Percorso di staging non sicuro: '$resolvedStaging'."
}
if (Test-Path $StagingDir) {
    Remove-Item -Recurse -Force $StagingDir
}
New-Item -ItemType Directory -Force $StagingDir | Out-Null
New-Item -ItemType Directory -Force $InstallerDir | Out-Null

Copy-Item $ExeSource (Join-Path $StagingDir "Streamix.exe")
Copy-Item $LibMpvDll (Join-Path $StagingDir "libmpv-2.dll")
Copy-Item $ReadmeFile (Join-Path $StagingDir "README.md")
Copy-Item -Recurse $LicensesDir (Join-Path $StagingDir "licenses")

Step "Raccolgo DLL Qt e moduli QML con windeployqt..."
& $WinDeployQt --release --no-compiler-runtime --qmldir $QmlDir (Join-Path $StagingDir "Streamix.exe")
if ($LASTEXITCODE -ne 0) {
    Fail "windeployqt e' fallito (codice $LASTEXITCODE). Controlla l'output qui sopra."
}

# Il modulo QML dell'app (URI Streamix) non viene raccolto da
# windeployqt: va copiato dalla cartella di build (accanto a bin\)
# in qml\Streamix, altrimenti l'app installata non trova il tipo
# Main e si chiude subito con codice -1.
$moduleSource = Join-Path (Split-Path -Parent $BuildBinDir) "Streamix"
if (-not (Test-Path (Join-Path $moduleSource "qmldir"))) {
    Fail "Modulo QML Streamix non trovato in '$moduleSource'. Ricompila in Release in Qt Creator e rilancia lo script."
}
Step "Copio il modulo QML Streamix da: $moduleSource"
New-Item -ItemType Directory -Force (Join-Path $StagingDir "qml") | Out-Null
Copy-Item -Recurse $moduleSource (Join-Path $StagingDir "qml\Streamix")

Step "Copio il runtime MSVC accanto all'eseguibile..."
$redistRoots = @(
    "${env:ProgramFiles(x86)}\Microsoft Visual Studio\18\BuildTools\VC\Redist\MSVC",
    "${env:ProgramFiles}\Microsoft Visual Studio\18\BuildTools\VC\Redist\MSVC",
    "${env:ProgramFiles(x86)}\Microsoft Visual Studio\18\Community\VC\Redist\MSVC",
    "${env:ProgramFiles}\Microsoft Visual Studio\18\Community\VC\Redist\MSVC",
    "${env:ProgramFiles}\Microsoft Visual Studio\2026\BuildTools\VC\Redist\MSVC",
    "${env:ProgramFiles}\Microsoft Visual Studio\2022\BuildTools\VC\Redist\MSVC",
    "${env:ProgramFiles}\Microsoft Visual Studio\2026\Community\VC\Redist\MSVC",
    "${env:ProgramFiles}\Microsoft Visual Studio\2022\Community\VC\Redist\MSVC",
    "${env:ProgramFiles(x86)}\Microsoft Visual Studio\2022\BuildTools\VC\Redist\MSVC"
)
$crtDir = $null
foreach ($root in $redistRoots) {
    if (Test-Path $root) {
        $found = Get-ChildItem -Path $root -Directory -ErrorAction SilentlyContinue |
            Sort-Object Name -Descending |
            ForEach-Object { Join-Path $_.FullName "x64" } |
            Where-Object { Test-Path $_ } |
            ForEach-Object { Get-ChildItem -Path $_ -Directory -Filter "Microsoft.VC*.CRT" -ErrorAction SilentlyContinue } |
            Select-Object -First 1
        if ($found) { $crtDir = $found.FullName; break }
    }
}
if (-not $crtDir) {
    Fail "Cartella Redist del runtime MSVC non trovata (cercata sotto Microsoft Visual Studio 2026/2022, VC\Redist\MSVC). Controlla che i Build Tools con il carico C++ siano installati."
}
Step "Runtime MSVC da: $crtDir"
Get-ChildItem -Path $crtDir -Filter "*.dll" | ForEach-Object {
    Copy-Item $_.FullName (Join-Path $StagingDir $_.Name)
}

$mustExist = @(
    "Streamix.exe",
    "libmpv-2.dll",
    "Qt6Core.dll",
    "Qt6Gui.dll",
    "Qt6Qml.dll",
    "Qt6Quick.dll",
    "platforms\qwindows.dll",
    # QtQuick.Dialogs (scelta file XMLTV nelle Impostazioni, 1.4):
    # windeployqt lo raccoglie scansionando gli import in qml\, ma se
    # mancasse l'app installata si romperebbe aprendo le Impostazioni.
    "qml\QtQuick\Dialogs\qmldir",
    "qml\Streamix\qmldir",
    "qml\Streamix\qml\Main.qml",
    "msvcp140.dll",
    "vcruntime140.dll",
    "README.md",
    "licenses\THIRD-PARTY-NOTICES.txt"
)
foreach ($rel in $mustExist) {
    if (-not (Test-Path (Join-Path $StagingDir $rel))) {
        Fail "Nello staging manca '$rel': packaging incompleto, installer non compilato."
    }
}
$stagingSize = (Get-ChildItem -Recurse $StagingDir | Measure-Object Length -Sum).Sum
Step ("Staging pronta: {0} ({1:N1} MB)" -f $StagingDir, ($stagingSize / 1MB))

if (-not $BuildInstaller) {
    Write-Host ""
    Write-Host "Fatto. Per compilare anche l'installer rilancia con -BuildInstaller,"
    Write-Host "oppure apri installer\Streamix.iss con Inno Setup e premi Compila."
    exit 0
}

Step "Compilo l'installer con Inno Setup..."
$isccCandidates = @(
    "${env:ProgramFiles}\Inno Setup 7\ISCC.exe",
    "${env:ProgramFiles}\Inno Setup 6\ISCC.exe",
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "${env:ProgramFiles(x86)}\Inno Setup 7\ISCC.exe"
)
$iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) {
    $cmd = Get-Command ISCC.exe -ErrorAction SilentlyContinue
    if ($cmd) { $iscc = $cmd.Source }
}
if (-not $iscc) {
    Fail "Inno Setup non trovato. Installalo dal sito ufficiale https://jrsoftware.org/isdl.php (versione stabile) e rilancia lo script: lo staging e' gia' pronto."
}
& $iscc "/DAppVersion=$AppVersion" "/DStagingDir=$StagingDir" $IssFile
if ($LASTEXITCODE -ne 0) {
    Fail "Compilazione installer fallita (codice $LASTEXITCODE). Controlla l'output di Inno Setup qui sopra."
}
$installerExe = Join-Path $InstallerDir "Streamix-Setup-$AppVersion.exe"
if (-not (Test-Path $installerExe)) {
    Fail "Installer compilato ma non trovato in '$installerExe'."
}
$installerSize = (Get-Item $installerExe).Length
Write-Host ""
Write-Host ("Installer pronto: {0} ({1:N1} MB)" -f $installerExe, ($installerSize / 1MB)) -ForegroundColor Green
Write-Host "Provalo: doppio click, installazione per-utente senza amministratore."
