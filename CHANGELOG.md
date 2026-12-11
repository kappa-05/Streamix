# Changelog — Streamix

Storia delle modifiche, in italiano. La versione è una sola in tutto il
progetto: il file `services/backend/VERSION` è la fonte unica (sta lì
perché è l'unico file che raggiunge l'immagine Docker del backend);
`app.json` e `package.json` del frontend devono coincidere, e un test
(`apps/frontend/src/version.test.ts`) lo impone. Ogni versione segue
semver (`MAJOR.MINOR.PATCH`): la MAJOR cambia solo con rotture
incompatibili, la MINOR con nuove funzioni, la PATCH con correzioni.
I tag git per le release arrivano con il Blocco 6 della Fase 7.

## [1.0.0] — Non rilasciato (release candidate in preparazione)

Prima release candidate. Il numero è `1.0.0` perché l'app non è mai
stata rilasciata prima: non c'è una versione precedente da cui
continuare, e il vecchio `2.7.0` dichiarato da `/api/version` non
corrispondeva a nulla nel resto del progetto (era hardcoded con
funzioni inventate) ed è stato rimosso in questo blocco.

### Fase 1 — Backend cloud (2026-12-08)

- Proxy IPTV con validazione SSRF, verifica TLS attiva di default,
  CORS con origine validata, rate limiting, cache limitata.
- HLS senza ritrascodifica inutile (copia H.264 quando possibile) e
  fallback live per codec non riproducibili.
- Test backend: 58 test.

### Fase 2 — Frontend Web e mobile (2026-12-08 — 2026-12-09)

- Login IPTV non chiudibile senza account, gestione errori con
  dettaglio backend, ErrorBoundary e controllo di avvio.
- Suite test frontend (Vitest), ricerca live su catalogo completo,
  rimozione della guida EPG inventata, retry e controllo salute
  backend, routing con hash, cap della cache locale.
- Test frontend: 95 test.

### Fase 3 — Player (2026-12-09)

- Cambio canale senza race, VOD/serie senza ritrascodifica inutile,
  sottotitoli HLS, watchdog anti-stallo con retry, tracce audio live
  TS e Safari, "Torna alla diretta" e zapping, suite test del player,
  stabilità sessioni lunghe, verifica live serie end-to-end.
- Test frontend: 274 test.

### Fase 4 — Supabase, account e sync cloud (2026-12-09 — 2026-12-10)

- Account Streamix opzionale (il player IPTV resta utilizzabile senza
  account): registrazione con conferma email, login/logout con sessione
  persistente, recupero e cambio password, profilo ed eliminazione
  dati cloud, errori auth in italiano.
- Sincronizzazione preferiti e cronologia tra dispositivi (merge
  last-write-wins, cancellazioni propagate, offline con retry).
- Schema e policy RLS owner-only; credenziali IPTV, URL M3U e
  `rawItem` non vengono mai sincronizzati.
- Test frontend: 523 test.

### Fase 5 — Motore Rust (2026-12-10, analisi soltanto)

- Analisi e benchmark del backend Python: il collo di bottiglia è
  FFmpeg, non Python. Decisione: Rust rinviato, si decide dopo l'uso
  reale. Nessun codice Rust scritto.

### Fase 6 — Collaudo multipiattaforma (2026-12-10 — 2026-12-11)

- Suite E2E Playwright (11 scenari su desktop/telefono/tablet
  Chromium + WebKit), breakpoint unici (telefono <600, tablet
  600–899, desktop ≥900), correzione sovrapposizione X/"Guarda Ora"
  nella guida TV, rimozione codice morto.
- Decisione: la web app sul mobile È l'app; nessun player nativo.
- Test frontend: 527 test. E2E: 44/44.

### Fase 7 — Release (in corso)

- Blocco 1: versionamento reale — una sola versione (`1.0.0`),
  `/api/version` corretto (solo funzioni realmente implementate),
  questo changelog. Test: 528 frontend, 65 backend.

## Non rilasciato / da decidere

- URL di produzione e piano Render; piano Supabase, SMTP
  personalizzato, redirect di produzione, deploy della Edge Function
  `delete-account`.
- Password IPTV salvate in chiaro sul dispositivo: decisione aperta
  (non è un blocco tecnico, va dichiarata nelle note di versione).
- Prove fisiche su iPhone/iPad, test con la playlist reale,
  click sui link email in casella reale.
- Il deploy avviene solo con approvazione esplicita.
