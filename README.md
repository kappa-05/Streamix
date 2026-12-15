# Streamix — app nativa Windows

Ricostruzione nativa di Streamix per Windows, con la stessa identità
grafica e le stesse funzionalità della web app, salvo le divergenze
decise esplicitamente:

- Qt/QML + C++ + libmpv
- player nella stessa finestra, a tutto schermo
- solo ospite, tutto locale: niente account Streamix, niente sincronizzazione
- credenziali IPTV nella cassaforte di Windows (DPAPI)
- installer per-utente, senza permessi amministratore

## Installazione (utente)

1. Doppio click su `Streamix-Setup-<versione>.exe`.
2. L'installer installa solo per l'utente corrente, in
   `%LOCALAPPDATA%\Programs\Streamix`, senza chiedere la password di
   amministratore. Crea l'icona nel menu Start e, se la casella resta
   spuntata, anche sul desktop.
3. Al primo avvio Streamix chiede la playlist IPTV (Xtream o link M3U).
   Le credenziali vengono salvate nella cassaforte di Windows (DPAPI),
   mai in chiaro e mai inviate a un server Streamix.

### Avviso SmartScreen

L'eseguibile non è firmato con un certificato di firma codice (scelta
non ancora presa/acquistata). Windows SmartScreen può quindi mostrare
"Windows ha protetto il tuo PC" / "Autore sconosciuto". Se l'installer
arriva da una fonte fidata: **Ulteriori informazioni → Esegui comunque**.
Non disattivare SmartScreen in modo permanente per questo.

## Aggiornamento

Lancia il nuovo `Streamix-Setup-<versione>.exe` sopra l'installazione
esistente: stessa cartella, icone aggiornate, dati conservati. Se
Streamix è aperta, l'installer chiede di chiuderla.

## Disinstallazione e dati

Disinstalla da **Impostazioni → App → Streamix** oppure dal menu Start.
La disinstallazione rimuove programma e icone, ma **non cancella i dati
utente**, che stanno separati in:

```text
%LOCALAPPDATA%\Streamix\Streamix
```

Lì ci sono playlist salvate (credenziali protette DPAPI), preferiti e
cronologia. Reinstallando Streamix ritrova tutto. Per cancellare anche
i dati, elimina manualmente quella cartella dopo la disinstallazione.
Nota: copiando i dati su un altro PC o un altro utente Windows, le
credenziali protette DPAPI non sono leggibili e vanno reinserite.

## Licenze

Streamix usa Qt, libmpv/FFmpeg, Ionicons e il runtime Microsoft Visual
C++. Note e testi di licenza sono nella cartella `licenses` accanto
all'eseguibile installato, e vengono mostrati anche dall'installer.

## Sviluppo

Strumenti:

- Visual Studio Build Tools con carico di lavoro
  "Sviluppo di applicazioni desktop con C++"
- Qt 6.12.1, kit MSVC 2022 64-bit, in `C:\Qt`
- Qt Creator, CMake e Ninja dall'installer Qt
- Librerie aggiuntive Qt: Image Formats, Shader Tools, SVG
- libmpv: pacchetto `mpv-dev-x86_64-...7z` (build shinchiro) estratto
  in `third_party\mpv`, con `libmpv-2.dll`
- Inno Setup per compilare l'installer:
  https://jrsoftware.org/isdl.php

La versione dell'app sta in un solo posto: `project(Streamix VERSION ...)`
in `CMakeLists.txt`. Da lì arrivano versione applicazione, User-Agent,
metadati dell'eseguibile e nome dell'installer.

### Creare l'installer

1. In Qt Creator compila con configurazione **Release**
   (kit Desktop Qt 6.12.1 MSVC2022 64bit).
2. Da PowerShell, nella cartella del progetto:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\package-windows.ps1 -BuildInstaller
   ```

   Lo script raccoglie in `dist\staging` eseguibile Release, DLL Qt e
   moduli QML (windeployqt), `libmpv-2.dll`, runtime MSVC accanto
   all'exe, README e licenze; poi compila l'installer Inno Setup.
3. L'installer pronto è `dist\installer\Streamix-Setup-<versione>.exe`.

Senza `-BuildInstaller` lo script prepara solo `dist\staging`; in quel
caso l'installer si compila aprendo `installer\Streamix.iss` con Inno
Setup.

## Struttura

- `src/` — codice C++
- `qml/` — interfaccia QML
- `assets/` — logo, icona Windows e font icone
- `installer/` — script Inno Setup
- `scripts/` — packaging Windows (PowerShell)
- `licenses/` — note e testi di licenza dei componenti di terze parti
- `windows/` — risorse Windows (icona e metadati eseguibile)
- `third_party\mpv\` — libmpv scaricata a parte (non nel repository)
- `dist\` — staging e installer generati (non nel repository)
