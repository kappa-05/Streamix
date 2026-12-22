<div align="center">

<img src="assets/logo.png" width="120" alt="Logo Streamix">

# Streamix

**Il tuo lettore IPTV nativo per Windows — veloce, locale, senza account.**

[![Release](https://img.shields.io/github/v/release/kappa-05/Streamix?label=release&color=2ea44f)](https://github.com/kappa-05/Streamix/releases)
[![Download](https://img.shields.io/github/downloads/kappa-05/Streamix/total?label=download&color=blue)](https://github.com/kappa-05/Streamix/releases)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011%2064--bit-0078D6?logo=windows&logoColor=white)
![Qt](https://img.shields.io/badge/Qt%206-C%2B%2B%20%2F%20QML-41CD52?logo=qt&logoColor=white)
![Player](https://img.shields.io/badge/player-libmpv-8A2BE2)

### ⬇️ [Scarica Streamix per Windows](https://github.com/kappa-05/Streamix/releases/download/v1.4.0/Streamix-Setup-1.4.0.exe)

Installer per-utente, senza permessi amministratore ·
[Tutte le release](https://github.com/kappa-05/Streamix/releases)

</div>

> [!WARNING]
> **Avviso SmartScreen:** l'installer non è firmato con un certificato di
> firma codice, quindi Windows può mostrare "Windows ha protetto il tuo PC" /
> "Autore sconosciuto". Se hai scaricato Streamix da questa pagina:
> **Ulteriori informazioni → Esegui comunque**. Non disattivare SmartScreen
> in modo permanente.

> [!IMPORTANT]
> **Streamix è solo un lettore multimediale.** Non fornisce, non ospita e
> non distribuisce canali, film, serie o playlist. Per usarlo serve una
> playlist IPTV propria (credenziali Xtream Codes o link M3U) del tuo
> fornitore. Lo sviluppatore viene esonerato da qualunque responsabilità
> sull'utilizzo di Streamix.

---

## 📸 Screenshot

<div align="center">

<img src="docs/screenshots/home.png" alt="Home di Streamix" width="900">

*Home: in evidenza, Continua a guardare e Novità*

<table>
  <tr>
    <td align="center">
      <img src="docs/screenshots/canali-live.png" alt="Canali live" width="440"><br>
      <em>Canali live con categorie e anteprima EPG</em>
    </td>
    <td align="center">
      <img src="docs/screenshots/dettaglio-film.png" alt="Dettaglio film" width="440"><br>
      <em>Dettaglio film con ripresa della visione</em>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/player.png" alt="Player a tutto schermo" width="440"><br>
      <em>Player a tutto schermo nella stessa finestra</em>
    </td>
    <td align="center">
      <img src="docs/screenshots/guida-tv.png" alt="Guida TV" width="440"><br>
      <em>Guida TV con programmazione reale</em>
    </td>
  </tr>
</table>

</div>

*Gli screenshot mostrano dati dimostrativi, non una playlist reale.*

## ✨ Funzionalità

| | |
|---|---|
| 📺 **Canali live, film e serie** | Cataloghi completi con categorie, locandine, valutazioni e dettagli con trama, cast e stagioni/episodi. |
| 🔑 **Xtream Codes e M3U** | Accedi con credenziali Xtream o link M3U diretto; più playlist salvate e cambio rapido. |
| 🗓️ **Guida TV (EPG) e XMLTV** | Programmazione reale del provider con "ora in onda", avanzamento e anteprima sui canali. In **Impostazioni → Guida TV** puoi aggiungere sorgenti XMLTV tue (link o file `.xml`/`.xml.gz`, più sorgenti, aggiornamento giornaliero e manuale, correzione orario in minuti): danno la guida anche alle playlist M3U e riempiono i vuoti del provider, oppure diventano la prima scelta se accendi **Preferisci XMLTV**. Se mancano dati veri, Streamix lo dice: niente palinsesti inventati. |
| 🎬 **Player libmpv** | Riproduzione a tutto schermo nella stessa finestra, controlli in sovrimpressione, decodifica hardware, live TS/HLS, HEVC, AC3/EAC3. Durante la riproduzione Windows non manda il PC in standby né spegne lo schermo; in pausa o a player chiuso lo standby torna normale. |
| 🔀 **Zapping live** | Canale precedente/successivo con pulsanti o **PagSu/PagGiù**, circolare dentro la categoria. |
| 🪟 **Mini-player** | Riduci il video in un angolo della finestra (**P**) e continua a sfogliare i cataloghi senza interrompere lo stream. |
| 🎧 **Audio e sottotitoli** | Tracce audio e sottotitoli incorporati selezionabili dal player; tasto **C** per ciclare i sottotitoli. In **Impostazioni → Riproduzione** puoi scegliere sottotitoli accesi all'avvio e lingua preferita. |
| 📶 **Riconnessione tenace** | Se uno stream live o un film/serie si interrompe, Streamix riprova da sola fino a 5 volte con attese crescenti, mostrando il tentativo in corso con **Annulla/Chiudi**; i film riprendono dalla posizione raggiunta. |
| ⏯️ **Ripresa e Continua a guardare** | Film ed episodi riprendono da dove li avevi lasciati, con riga dedicata in Home e in cima a Film/Serie. Auto-next a fine episodio. |
| ⭐ **Preferiti** | Stella su canali, film e serie, con sezione dedicata e ricerca. |
| 🔍 **Ricerca istantanea** | Ricerca su tutto il catalogo con filtri TV/Film/Serie, tollerante ad accenti ed errori di battitura. |
| 🏠 **Home personale** | In evidenza e righe a scelta in **Impostazioni → Home**: Continua a guardare, preferiti live ora in onda con programma EPG reale, canali visti di recente, Novità degli ultimi 30 giorni, Film e Serie. |
| 🚀 **Avvio su misura** | In **Impostazioni → Avvio**: sezione iniziale (Home, ultima usata o una delle otto sezioni) e finestra all'avvio (ultima dimensione/posizione, massimizzata o schermo intero). **F11** alterna lo schermo intero ovunque, **Esc** ne esce. |
| 🔄 **Aggiornamento in app** | All'avvio Streamix controlla se su GitHub c'è una versione più recente e la propone con un banner: **Aggiorna ora** scarica l'installer, ne verifica l'integrità e aggiorna sopra l'installazione esistente, conservando playlist, preferiti e cronologia. Mai senza la tua conferma; controllo manuale in **Impostazioni → Aggiornamenti**. |
| 🔎 **Zoom griglia** | Card più grandi o più piccole in Home, Live, Film, Serie, Preferiti e Cerca: **Ctrl+rotella** o slider in **Impostazioni → Aspetto**; la scelta resta salvata. |
| 🖱️ **Anteprima al passaggio del mouse** | Sostando su film/serie compaiono trama, anno, genere e voto reali dal catalogo, con **▶ riproduci** (film dalla posizione lasciata, serie dall'ultimo episodio/punto lasciato o dal primo episodio se mai vista), **★ preferiti** e **⋮ dettagli**. Dalla 1.2.1 l'anteprima resta stabile finché il cursore è sulla card o sui pulsanti. |
| 🎨 **Temi e colori accento** | Tema **Scuro, Chiaro o Sistema** e accenti Bianco/Blu/Verde/Viola/Arancio/Rosso in **Impostazioni → Aspetto**, salvati sul PC. |
| 📡 **Formato stream live** | In **Impostazioni → Riproduzione**: **Automatico** (parte in MPEG-TS e riprova in HLS se il canale non parte), **MPEG-TS (.ts)** o **HLS (.m3u8)**, salvato per playlist Xtream. |
| 🎞️ **Metadati TMDB facoltativi** | Con la tua chiave TMDB gratuita (**Impostazioni → Metadati**, spento di default) i dettagli film/serie vengono completati con trama, cast, regia, voto TMDB e locandine quando il provider non li fornisce; i dati del provider restano principali e un badge segnala i metadati TMDB. |
| 🩺 **Diagnostica player** | Risoluzione, codec, bitrate, buffer e frame persi reali da libmpv, con report copiabile senza URL né credenziali. |

I titoli lunghi delle card vanno a capo su due righe invece di essere
tagliati, e l'interfaccia ha angoli quasi dritti con un bordino attorno
alle locandine di film e serie. Cambi di sezione e apertura dei dettagli
sono morbidi, durante il caricamento dei cataloghi compaiono scheletri
animati invece di schermate vuote, e il logo Streamix è anche nella barra
titolo della finestra Windows.

E ancora: velocità di riproduzione, formato video (Adatta/Riempi/Allunga),
"Torna alla diretta" se resti indietro sul live, riconnessione automatica fino a 5 tentativi e
recupero anti-stallo, guida scorciatoie integrata (**?**).

## 🔒 Privacy e sicurezza

- **Tutto locale, niente account.** Streamix non ha registrazione, login
  Streamix o sincronizzazione: preferiti, cronologia e impostazioni restano
  sul tuo PC.
- **Credenziali nella cassaforte di Windows.** Password Xtream e URL M3U
  sono protetti con **DPAPI**, legati al tuo utente Windows: mai in chiaro
  su disco, mai inviati a un server Streamix, mai sincronizzati.
- **Connessione diretta al provider.** L'app parla direttamente con il tuo
  fornitore IPTV, senza proxy né backend intermedi.
- **Metadati TMDB solo su tua scelta.** Di default sono spenti. Se li
  attivi con la tua chiave personale, solo aprendo un dettaglio film/serie
  titolo e anno vengono inviati a TMDB per cercare la corrispondenza; la
  chiave resta sul tuo PC, protetta nella cassaforte di Windows, e i
  metadati scaricati sono in cache locale (svuotabile dalle Impostazioni).
  Questo prodotto usa le API di TMDB ma non è approvato né certificato da
  TMDB.
- Copiando i dati su un altro PC o un altro utente Windows, le credenziali
  protette non sono leggibili e vanno reinserite: è voluto.
- **Link XMLTV protetti.** Se aggiungi una sorgente XMLTV con un link
  che contiene credenziali, il link resta nascosto in interfaccia (vedi
  solo nome e host) e salvato protetto nella cassaforte di Windows
  (DPAPI), come le credenziali IPTV. I programmi scaricati restano in
  cache sul tuo PC.

## ⌨️ Scorciatoie principali

| Tasto | Azione |
|---|---|
| `Spazio` / `K` | Play / pausa |
| `←` `→` / `J` `L` | Indietro / avanti di 10 secondi |
| `PagSu` / `PagGiù` | Canale successivo / precedente (live) |
| `D` | Torna alla diretta (live) |
| `↑` `↓` / rotella | Volume |
| `M` | Muto |
| `F` / doppio click / `F11` | Schermo intero (`F11` ovunque) |
| `P` | Mini-player |
| `C` | Cicla i sottotitoli |
| `A` | Formato video |
| `0`–`9` | Salta alla percentuale del film/episodio |
| `?` / `H` | Guida scorciatoie |
| `Esc` | Esci da schermo intero / chiudi modale, mini-player o player |

## 💾 Installazione, aggiornamento, disinstallazione

**Requisiti:** Windows 10 o 11 a 64 bit. Nessun permesso amministratore.

1. Scarica `Streamix-Setup-1.4.0.exe` dalla
   [release](https://github.com/kappa-05/Streamix/releases/tag/v1.4.0) e
   avvialo.
2. L'installer installa solo per l'utente corrente in
   `%LOCALAPPDATA%\Programs\Streamix`, crea l'icona nel menu Start e, se la
   casella resta spuntata, anche sul desktop.
3. Al primo avvio inserisci la tua playlist IPTV (Xtream o M3U). Ai riavvii
   successivi Streamix entra direttamente.

**Aggiornamento:** dalla 1.1 Streamix si aggiorna da sola su tua conferma:
se su GitHub c'è una versione più recente compare un banner, **Aggiorna
ora** scarica l'installer, ne verifica dimensione e impronta SHA-256 e lo
installa sopra la versione precedente, poi riapre l'app. In alternativa
puoi sempre scaricare il nuovo installer e lanciarlo sopra l'installazione
esistente: stessa cartella, icone aggiornate, dati conservati. Se Streamix
è aperta, l'installer chiede di chiuderla. Finché l'installer non è
firmato, durante l'aggiornamento può comparire l'avviso SmartScreen.

**Disinstallazione:** da **Impostazioni → App → Streamix** oppure dal menu
Start. Vengono rimossi programma e icone, ma **non i dati utente**, che
stanno separati in:

```text
%LOCALAPPDATA%\Streamix\Streamix
```

Lì ci sono playlist salvate (credenziali protette DPAPI), preferiti e
cronologia: reinstallando Streamix ritrova tutto. Per cancellare anche i
dati, elimina manualmente quella cartella dopo la disinstallazione.

## 🛠️ Compilazione da sorgente

Strumenti:

- Visual Studio Build Tools con carico di lavoro
  "Sviluppo di applicazioni desktop con C++"
- **Qt 6.12.1**, kit **MSVC 2022 64-bit**, in `C:\Qt`
  (librerie aggiuntive: Image Formats, Shader Tools, SVG)
- Qt Creator, CMake e Ninja dall'installer Qt
- **libmpv**: pacchetto `mpv-dev-x86_64-...7z` (build
  [shinchiro](https://github.com/shinchiro/mpv-winbuild-cmake)) estratto in
  `third_party\mpv`, con `libmpv-2.dll` — non è nel repository
- [Inno Setup](https://jrsoftware.org/isdl.php) per compilare l'installer

Apri `CMakeLists.txt` in Qt Creator (kit *Desktop Qt 6.12.1 MSVC2022
64bit*) e compila. La versione dell'app sta in un solo posto:
`project(Streamix VERSION ...)` in `CMakeLists.txt`; da lì arrivano
versione applicazione, User-Agent, metadati dell'eseguibile e nome
dell'installer.

### Creare l'installer

1. In Qt Creator compila con configurazione **Release**.
2. Da PowerShell, nella cartella del progetto:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\package-windows.ps1 -BuildInstaller
   ```

   Lo script raccoglie in `dist\staging` eseguibile Release, DLL Qt e
   moduli QML (windeployqt), `libmpv-2.dll`, runtime MSVC accanto all'exe,
   README e licenze; poi compila l'installer Inno Setup.
3. L'installer pronto è `dist\installer\Streamix-Setup-<versione>.exe`.

Senza `-BuildInstaller` lo script prepara solo `dist\staging`; in quel caso
l'installer si compila aprendo `installer\Streamix.iss` con Inno Setup.

### Struttura del repository

```text
src/          codice C++
qml/          interfaccia QML
assets/       logo, icona Windows e font icone
installer/    script Inno Setup
scripts/      packaging Windows (PowerShell)
licenses/     note e testi di licenza dei componenti di terze parti
windows/      risorse Windows (icona e metadati eseguibile)
third_party/  libmpv scaricata a parte (non nel repository)
```

## 📜 Licenze

Streamix è costruita con componenti open source, ciascuno con la propria
licenza; note complete e testi sono nella cartella [`licenses/`](licenses/)
e vengono mostrati anche dall'installer.

- **Qt 6.12.1** — LGPL-3.0, distribuita come DLL separate sostituibili.
  Sorgenti: <https://download.qt.io/official_releases/qt/6.12/6.12.1/single/>
- **libmpv / mpv e FFmpeg** — GPL-3.0 (build shinchiro con componenti GPL).
  Il codice sorgente corrispondente è nell'archivio
  `Streamix-1.4.0-third-party-sources.zip` allegato alla
  [release v1.4.0](https://github.com/kappa-05/Streamix/releases/tag/v1.4.0)
  (stessa libmpv delle versioni precedenti, archivio allegato anche a
  quelle release),
  con mpv e FFmpeg ai commit esatti, x264/x265, ricetta di build e testi di
  licenza.
- **Ionicons** — MIT, © Ionic.
- **Runtime Microsoft Visual C++** — componente Microsoft ridistribuibile,
  copiato accanto all'eseguibile ("local deployment").

Streamix non è affiliata a Qt, mpv, FFmpeg, Ionic o Microsoft.

---

<div align="center">

**Streamix** · lettore IPTV nativo per Windows · Qt/QML + C++ + libmpv

*Solo lettore multimediale: non fornisce, ospita o distribuisce canali o playlist.*

</div>
