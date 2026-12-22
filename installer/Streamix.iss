; Installer per-utente di Streamix (Inno Setup): niente
; amministratore, installazione in %LOCALAPPDATA%\Programs\Streamix.
; AVVISO: i dati utente stanno in %LOCALAPPDATA%\Streamix\Streamix
; e NON vengono toccati ne' dall'aggiornamento ne' dalla
; disinstallazione: qui sotto non c'e' nessuna regola che li cancelli.
; AVVISO licenze: LicenseFile mostra le note di terze parti
; (licenses\THIRD-PARTY-NOTICES.txt) durante l'installazione.

#ifndef AppVersion
  #define AppVersion "1.4.0"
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
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
DisableDirPage=auto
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
CloseApplications=yes
RestartApplications=no
LicenseFile=..\licenses\THIRD-PARTY-NOTICES.txt

[Languages]
Name: "italian"; MessagesFile: "compiler:Languages\Italian.isl"

[Tasks]
Name: "desktopicon"; Description: "Crea un'icona sul desktop"; GroupDescription: "Icone aggiuntive:"

[Files]
Source: "{#StagingDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Avvia Streamix"; Flags: nowait postinstall skipifsilent unchecked
Filename: "{app}\{#MyAppExeName}"; Flags: nowait skipifnotsilent

; Nessuna sezione [UninstallDelete] sui dati utente, di proposito:
; disinstallare rimuove programma e icone, ma conserva
; %LOCALAPPDATA%\Streamix\Streamix (playlist salvate protette DPAPI,
; preferiti, cronologia). Reinstallando, Streamix ritrova tutto.
