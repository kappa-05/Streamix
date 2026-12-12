<p align="center">
  <img src="apps/frontend/assets/icon.png" alt="Icona di Streamix" width="96">
</p>

<h1 align="center">Streamix</h1>

<p align="center">
  Una web app personale per guardare la propria IPTV da browser:
  canali live, film e serie TV, con preferiti, cronologia e
  sincronizzazione opzionale tra dispositivi.
</p>

<p align="center">
  <strong>Versione 1.0.0</strong> ·
  <a href="https://streamix-lyart.vercel.app">Apri Streamix</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="docs/LIMITI_NOTI.md">Limiti noti</a>
</p>

> Streamix è un progetto personale. Non fornisce contenuti, playlist o
> account IPTV: per usarlo serve un proprio abbonamento o una propria
> playlist, con credenziali **Xtream Codes** oppure un link **M3U**.

## Screenshot

Gli screenshot qui sotto usano esclusivamente dati dimostrativi generati
in locale ("Film Test", "Serie Test", "Canale Test") con immagini di
paesaggi a scopo illustrativo: nessuna playlist reale e nessuna
credenziale.

![Home di Streamix su desktop, con hero del titolo in evidenza e navigazione principale](docs/screenshots/home-desktop.png)

*Home su desktop: titolo in evidenza, ricerca e sezioni Live, Film VOD,
Serie TV, Preferiti, Guida TV e Impostazioni.*

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/dettaglio-desktop.png" alt="Scheda di dettaglio di un film su desktop">
      <br><em>Scheda di dettaglio di un titolo, con metadati e azione
      "Aggiungi ai preferiti".</em>
    </td>
    <td width="50%">
      <img src="docs/screenshots/canali-live-desktop.png" alt="Elenco dei canali live su desktop, con categorie">
      <br><em>Canali live con categorie e indicatore LIVE.</em>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/primo-avvio-desktop.png" alt="Schermata di primo avvio che chiede se creare un account Streamix">
      <br><em>Primo avvio: crea un account Streamix, accedi a uno esistente
      oppure continua senza account.</em>
    </td>
    <td width="50%">
      <img src="docs/screenshots/home-mobile.png" alt="Home di Streamix su telefono, con barra di navigazione inferiore" width="260">
      <br><em>Home su telefono: la web app sul mobile è l'app, con barra
      di navigazione inferiore.</em>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/primo-avvio-mobile.png" alt="Schermata di primo avvio di Streamix su telefono" width="260">
  <br><em>Primo avvio su telefono. La nota in basso lo dice chiaramente:
  le credenziali IPTV restano solo su quel dispositivo.</em>
</p>

## Cos'è Streamix

Streamix è un lettore IPTV che gira nel browser, su computer, telefono e
tablet. Si collega al provider IPTV dell'utente, ne mostra il catalogo
(canali live, film, serie) e riproduce i flussi con un player web.
Non esiste un'app nativa separata: la web app, anche sul mobile, **è**
l'app.

Il progetto è composto da tre parti:

- **Frontend** Expo / React Native Web (TypeScript): interfaccia,
  navigazione, player, preferiti e cronologia locali.
- **Backend** Python: proxy verso il provider, pipeline HLS, gestione di
  sottotitoli e tracce audio, compatibilità dei codec con FFmpeg.
- **Account cloud opzionale** su Supabase: sincronizza preferiti e
  cronologia tra i dispositivi dell'utente. Senza account, tutto
  funziona lo stesso e i dati restano sul dispositivo.

## Funzionalità

### Catalogo e navigazione

- Accesso IPTV con **Xtream Codes** (host, username, password) oppure
  **playlist M3U** diretta.
- Sezioni **Canali Live**, **Film VOD** e **Serie TV**, con categorie.
- **Ricerca** su tutto il catalogo, inclusi i canali live.
- **Preferiti** e **"Continua a guardare"**, con ripresa della
  riproduzione da dove ci si era fermati.
- **Guida TV (EPG)** solo con i dati reali del provider: se il provider
  non fornisce una guida, l'app mostra che non è disponibile. Nessun
  palinsesto viene generato o inventato.
- Layout responsive per telefono, tablet e desktop, con tema scuro.
- **PWA**: manifest e service worker permettono di aggiungere l'app alla
  schermata Home dove il browser lo supporta; viene messa in cache solo
  la shell dell'applicazione (pagina, manifest, icone), la riproduzione
  richiede sempre la rete.

### Player

- Riproduzione live e VOD/serie tramite pipeline **HLS**, con fallback
  di transcodifica sul backend quando un codec non è riproducibile
  direttamente dal browser.
- **Sottotitoli** e **tracce audio** selezionabili dove il flusso li
  supporta (con i limiti dichiarati in
  [`docs/LIMITI_NOTI.md`](docs/LIMITI_NOTI.md): per esempio niente
  sottotitoli su live TS e Safari nativo, e non vengono mai finti).
- **Mini-player** flottante per continuare a guardare mentre si naviga.
- **Picture-in-picture** (pulsante nel player o tasto `P`), dove il
  browser lo supporta.
- **"Torna alla diretta"** quando si è in ritardo su un canale live e
  **zapping** tra canali.
- Recupero automatico dagli stalli di riproduzione, con un nuovo
  tentativo automatico in caso di errore transitorio.

### Account Streamix (opzionale)

Il player IPTV funziona **anche senza account Streamix**. Al primo avvio
l'app chiede una sola volta cosa fare — creare un account, accedere a uno
esistente o continuare senza — e poi non lo chiede più.

L'account **non è un servizio**: serve solo a sincronizzare i dati
dell'utente tra i suoi dispositivi. Con l'account:

- **preferiti e cronologia** si sincronizzano tra dispositivi (solo dati
  sanificati, con propagazione delle cancellazioni e funzionamento
  offline con riprova successiva);
- registrazione con **conferma email**, login con sessione persistente,
  **recupero e cambio password**, nome visualizzato modificabile;
- **eliminazione dei dati cloud** dall'app.

Cosa **non** viene mai sincronizzato, in nessun caso:

- credenziali IPTV (username e password Xtream);
- URL completi delle playlist M3U;
- dati grezzi del catalogo (`rawItem`), cache del catalogo, locandine o
  dati temporanei di riproduzione.

Le credenziali IPTV restano solo sul dispositivo in cui sono state
inserite. Dettagli e confini dei dati in
[`docs/SECURITY_FASE4.md`](docs/SECURITY_FASE4.md).

## Come si usa

1. Apri [streamix-lyart.vercel.app](https://streamix-lyart.vercel.app).
2. Al primo avvio scegli se creare un account Streamix, accedere a uno
   esistente o continuare senza account.
3. Inserisci i dati del tuo provider IPTV: **Xtream Codes** (host,
   username, password) oppure link **M3U**.
4. Naviga tra Live, Film e Serie, cerca un titolo, aggiungi preferiti e
   riprendi la visione da "Continua a guardare".
5. Sul telefono puoi aggiungere la pagina alla schermata Home dal
   browser, per aprirla come un'app.

Non esiste un account demo: senza un proprio provider IPTV l'app non ha
contenuti da mostrare.

## Come funziona

```
Browser (telefono / tablet / desktop)
        │
        ├── Frontend Expo Web ────────── Vercel (Hobby, gratuito)
        │   https://streamix-lyart.vercel.app
        │
        ├── Backend Python ───────────── Render Free (Francoforte)
        │   proxy IPTV, HLS, FFmpeg     https://streamix-backend-oumt.onrender.com
        │        │
        │        └── Provider IPTV dell'utente (Xtream / M3U)
        │
        └── Account opzionale ────────── Supabase Free
            preferiti + cronologia
```

- Il **frontend** è un export statico Expo Web servito da Vercel.
- Il **backend** Python fa da intermediario verso il provider: valida le
  URL (protezione SSRF), verifica i certificati TLS, applica CORS con
  origini autorizzate e rate limiting, e prepara i flussi HLS evitando
  la ritrascodifica video quando non serve (copia H.264 quando
  possibile, transcodifica solo per i codec non riproducibili).
- **Supabase** ospita solo account, profili, preferiti e cronologia,
  protetti da Row Level Security: ogni utente vede e modifica
  esclusivamente le proprie righe.

### Hosting gratuito e suoi limiti

La produzione gira interamente su piani gratuiti, e questo ha
conseguenze concrete da conoscere:

- Il backend su **Render Free si addormenta** dopo circa 15 minuti senza
  traffico: la prima richiesta lo risveglia con un'attesa di qualche
  decina di secondi.
- Il piano gratuito ha una **banda mensile limitata** (5 GB): quando il
  video passa dal backend, consuma quella banda.
- Supabase è sul piano **Free** (niente backup automatici, email di
  conferma/recupero con il servizio predefinito e i suoi limiti).

Altri limiti, verifiche non ancora eseguite e decisioni aperte sono
elencati onestamente in [`docs/LIMITI_NOTI.md`](docs/LIMITI_NOTI.md).
Tra questi: le password IPTV sono salvate in chiaro sul dispositivo
(sul Web non esiste uno storage sicuro; è una decisione aperta, non un
dettaglio nascosto) e non esiste un player nativo né un'app per Smart TV.

## Sviluppo locale

Prerequisiti: Python 3.11+, Node.js con npm, FFmpeg installato.

Backend (porta predefinita 8080):

```bash
cp services/backend/.env.example services/backend/.env   # valori locali
pip install -r services/backend/requirements.txt
python services/backend/server.py
```

Controllo salute: `http://localhost:8080/healthz`; versione e funzioni
reali: `http://localhost:8080/api/version`. Il backend serve anche il
frontend esportato (`apps/frontend/dist`) quando è presente.

Frontend web (server di sviluppo, porta 8081):

```bash
cp apps/frontend/.env.example apps/frontend/.env         # valori locali
cd apps/frontend
npm ci
npm run web
```

Build statica: `npm run build:web` (produce `apps/frontend/dist/`).

Test:

```bash
cd apps/frontend && npm test        # suite frontend (Vitest)
python -m unittest discover -s services/backend/tests   # suite backend
```

I file `.env` sono ignorati da git. Non metterci mai credenziali IPTV, la
chiave `service_role` di Supabase o segreti di produzione.

> **Attenzione**: un push su `main` ridistribuisce automaticamente la
> produzione (backend Render e frontend Vercel). Si pusha solo dopo
> verifica locale e approvazione esplicita.

La versione è una sola in tutto il progetto: la fonte è
`services/backend/VERSION` (attualmente **1.0.0**) e il backend la espone
su `/api/version` insieme all'elenco delle sole funzioni realmente
implementate.

## Documentazione

- [`docs/README.md`](docs/README.md) — guida al progetto e struttura.
- [`CHANGELOG.md`](CHANGELOG.md) — storia delle versioni.
- [`docs/RELEASE_NOTES_1.0.0.md`](docs/RELEASE_NOTES_1.0.0.md) — note
  della versione 1.0.0.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — responsabilità dei
  servizi e confini dei dati.
- [`docs/SECURITY_FASE4.md`](docs/SECURITY_FASE4.md) — cosa non va mai
  sul cloud, RLS, chiavi.
- [`docs/SECURITY_RELEASE.md`](docs/SECURITY_RELEASE.md) — audit di
  sicurezza pre-release.
- [`docs/LIMITI_NOTI.md`](docs/LIMITI_NOTI.md) — limiti noti, verifiche
  non eseguite e decisioni aperte.
- [`docs/INSTALLAZIONE_AGGIORNAMENTO.md`](docs/INSTALLAZIONE_AGGIORNAMENTO.md)
  — installazione, aggiornamento e produzione reale.
- [`docs/RUNBOOK.md`](docs/RUNBOOK.md) — come avviare, controllare e
  ripristinare.
- [`docs/BACKUP_ROLLBACK.md`](docs/BACKUP_ROLLBACK.md) — backup e
  rollback.
- [`docs/SUPABASE_PRODUZIONE.md`](docs/SUPABASE_PRODUZIONE.md) —
  preparazione e decisioni Supabase per la produzione.
- [`docs/TESTING_FASE6.md`](docs/TESTING_FASE6.md) — matrice di copertura
  dei test e checklist per iPhone/iPad.
- [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) — piano dei test.
- `docs/WORK_LOG_FASE*.md` — registri di lavoro per fase, con verifiche e
  numeri registrati.

## Stato del progetto

Streamix è un progetto personale, sviluppato per fasi (backend, frontend,
player, account e sincronizzazione, collaudo web, release) e in
produzione su hosting gratuito dal 2026-12-11. Non è un servizio
commerciale e non offre contenuti: è solo il lettore per la propria
IPTV.
