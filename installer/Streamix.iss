; Streamix - installer per-utente (Blocco 8c)
;
; Compilazione consigliata, dalla cartella del progetto:
;   powershell -ExecutionPolicy Bypass -File scripts\package-windows.ps1 -BuildInstaller
;
; Lo script PowerShell prepara dist\staging e passa qui versione e
; cartella di staging. In alternativa, con Inno Setup gia' installato:
;   ISCC.exe /DAppVersion=1.0.0 installer\Streamix.iss
;
; Scelte di Giuseppe (Blocco 0): installazione per-utente senza
; permessi amministratore, icone menu Start/desktop, aggiornamento
; manuale lanciando il nuovo installer sopra il precedente, niente
; portable. I dati utente stanno in %LOCALAPPDATA%\Streamix\Streamix
; e NON vengono toccati ne' dall'aggiornamento ne' dalla
; disinstallazione: qui sotto non c'e' nessuna regola che li cancelli.

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef StagingDir
  #define StagingDir "..\dist\staging"
#endif

#define MyAppName "Streamix"
#define MyAppExeName "Streamix.exe"
#define MyAppPublisher "Streamix"

[Setup]
; AppId stabile: e' cosi' che Windows e l'installer riconoscono
; un'installazione precedente e la aggiornano invece di duplicarla.
; Non cambiarlo mai nelle versioni future.
AppId={{c13f86e9-55d1-43ed-a916-a54f1655154b}
AppName={#MyAppName}
AppVersion={#AppVersion}
AppVerName={#MyAppName} {#AppVersion}
AppPublisher={#MyAppPublisher}
VersionInfoVersion={#AppVersion}
VersionInfoProductName={#MyAppName}
VersionInfoDescription=Installer di Streamix
; Per-utente: nessun prompt amministratore, cartella dell'utente.
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
DisableDirPage=auto
; Solo Windows a 64 bit (build MSVC 2022 64-bit).
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist\installer
OutputBaseFilename=Streamix-Setup-{#AppVersion}
SetupIconFile=..\assets\streamix.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
; Se Streamix e' aperta durante un aggiornamento, l'installer chiede
; di chiuderla invece di fallire sui file in uso.
CloseApplications=yes
RestartApplications=no
; Note licenze mostrate durante l'installazione; gli stessi file
; vengono installati nella cartella licenses dell'app.
LicenseFile=..\licenses\THIRD-PARTY-NOTICES.txt

[Languages]
Name: "italian"; MessagesFile: "compiler:Languages\Italian.isl"

[Tasks]
; Icona sul desktop: proposta gia' spuntata, Giuseppe puo' toglierla.
Name: "desktopicon"; Description: "Crea un'icona sul desktop"; GroupDescription: "Icone aggiuntive:"

[Files]
; Tutto cio' che lo script di packaging ha raccolto in dist\staging:
; Streamix.exe, DLL Qt e plugin, moduli QML, libmpv-2.dll, runtime
; MSVC app-local, README e licenze.
Source: "{#StagingDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Avvia Streamix"; Flags: nowait postinstall skipifsilent unchecked

; Nessuna sezione [UninstallDelete] sui dati utente, di proposito:
; disinstallare rimuove programma e icone, ma conserva
; %LOCALAPPDATA%\Streamix\Streamix (playlist salvate protette DPAPI,
; preferiti, cronologia). Reinstallando, Streamix ritrova tutto.
