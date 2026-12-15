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
; Note licenze mostrate durante l'installazione; gli stessi file
; vengono installati nella cartella licenses dell'app.
LicenseFile=..\licenses\THIRD-PARTY-NOTICES.txt

[Languages]
Name: "italian"

[Tasks]
Name: "desktopicon"

[Files]
Source: "{#StagingDir}\*"

[Icons]
Name: "{autoprograms}\{#MyAppName}"
Name: "{autodesktop}\{#MyAppName}"

[Run]
Filename: "{app}\{#MyAppExeName}"

; Nessuna sezione [UninstallDelete] sui dati utente, di proposito:
; disinstallare rimuove programma e icone, ma conserva
; %LOCALAPPDATA%\Streamix\Streamix (playlist salvate protette DPAPI,
; preferiti, cronologia). Reinstallando, Streamix ritrova tutto.
