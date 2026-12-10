# Testing Fase 6 — come si collauda Streamix

Data: 2026-12-10. Stato: **lavoro in VM completato; restano le prove
fisiche su iPhone e iPad (Giuseppe)**.

## Decisione di fondo (Giuseppe, 2026-12-10)

La web app sul mobile **È** l'app: non si costruisce un player nativo
né un'altra app. La Fase 6 è collaudo della web app, non costruzione.
Il player resta Web (HTML `<video>`, HLS.js, MPEG-TS, HLS nativo
Safari); su iOS/Android nativi l'app non riproduce per costruzione
(il player è un elemento DOM senza guardia di piattaforma) e non è
oggetto di questa fase.

## Come si eseguono i test (in VM)

```sh
cd apps/frontend
npm test            # Vitest: suite unit frontend (527 test)
npx tsc --noEmit    # TypeScript pulito
npx expo export --platform web   # export web (dist/, gitignored)

# Test E2E Playwright (serve l'infrastruttura di prova attiva):
~/workspace/fase6-b3/start-servers.sh   # backend :8080, provider :18899, proxy :3129, export :8899
npm run test:e2e      # 30 test Chromium (desktop 1280, telefono 390, tablet 1024)
npm run test:e2e -- --project=desktop-webkit   # 10 test motore WebKit (NON Safari vero)
~/workspace/fase6-b3/stop-servers.sh
```

Dettagli E2E in `apps/frontend/e2e/README.md`. I server di prova
usano la copia di test del backend (`~/workspace/fase3-b9/backend/`,
con `STREAMIX_TEST_ALLOW_PRIVATE=1`) e il provider Xtream di prova
(`~/workspace/fase3-b9/xtream-server.cjs`); il backend del repo non
viene toccato. **Mai inviare email di test a indirizzi fittizi**
(regola bounce Supabase 2026-12-10): i flussi account reali restano
PENDING finché non c'è un utente confermato creato da dashboard.

## Regola dei breakpoint (Fase 6, Blocco 6)

Una sola regola, in `src/theme/breakpoints.ts` (testata in
`breakpoints.test.ts`): telefono `< 600`, tablet `600–899`,
desktop `>= 900`. Nessuna soglia numerica scritta direttamente nei
componenti. Fa eccezione la scala di densità delle griglie in
`SearchScreen` (650/1000/1400: quante colonne di poster, non quale
layout). Prima della Fase 6 le soglie erano 600/768/900 sparse in
15 file: un iPad da 768/834 cadeva nel layout telefono ma con i
componenti interni in stile desktop.

## Matrice di copertura (verificato, non affermato)

| Piattaforma / area | Mezzo | Esito |
|---|---|---|
| Web desktop: boot, login, cataloghi, ricerca, preferiti, impostazioni, guest (0 chiamate Supabase) | E2E Chromium 1280 | 10/10 |
| Web desktop: riproduzione live/VOD/serie, player | E2E Chromium 1280 + WebKit | 10/10 WebKit |
| Web telefono 390: stessi flussi | E2E Chromium 390 (UA mobile) | 10/10 |
| Web tablet 1024: stessi flussi | E2E Chromium 1024 | 10/10 |
| Layout 390/768/834/1024/1280: niente overflow, niente elementi sporgenti, tab Live/VOD/Preferiti | Driver CDP `~/workspace/fase6-b6/cdp-b6.mjs` | 72/72 |
| Modale EPG: "Guarda Ora" libero dalla X a 390/768/834/1024/1280 (gap 24 px, sovrapposizione 0) | Driver CDP + misura geometrica + screenshot | 5/5 |
| Dettagli serie: apertura + freccia "Torna indietro" visibile | Driver CDP | 5/5 |
| Player a 768 (tablet portrait): video oltre 3 s, chiusura | Driver CDP | 2/2 |
| Suite unit frontend / backend / TypeScript / export | Vitest / unittest / tsc / expo export | 527/527, 58/58, pulito, OK |
| Safari reale (iOS/macOS), HLS nativo Safari | — | **PENDING fisico** |
| iPhone fisico (Safari Web) | — | **PENDING (checklist sotto)** |
| iPad fisico (Safari Web) | — | **PENDING (checklist sotto)** |
| Android fisico / emulatore | — | **NON coperto** (nessun dispositivo; emulatore impraticabile in VM: niente KVM, RAM satura) |
| Tasto back Android, Chrome Android reale | — | **NON coperto** |
| Account Streamix reale (login/logout/sync) in E2E | — | **PENDING** (serve utente confermato da dashboard; flusso già provato col driver CDP ai Blocchi 4–10 Fase 4) |

Il motore WebKit di Playwright è un'approssimazione del motore
Safari e **non va presentato come "test Safari"**: dopo
`playwright install-deps webkit` gira in VM (10/10), ma Safari vero
resta solo sul dispositivo di Giuseppe.

## Cosa è stato trovato (e cosa no)

- **Bug reale minore** (segnalato, non corretto in Fase 6): il player
  live prova mpegts.js su sorgente mp4 e logga un `console.error`
  (`[TransmuxingController] > Non MPEG-TS/FLV, Unsupported media
  type!`), poi ripiega e riproduce. Con un live TS reale (caso di
  produzione) non succede. La suite E2E lo tollera solo nello spec
  04, con allowlist documentata.
- **Fix applicati in Fase 6**: regola breakpoint unica (15 file);
  sovrapposizione X/"Guarda Ora" nella modale EPG (margine destro
  56 px sull'header; stessa guardia nel titolo dei dettagli serie);
  `accessibilityLabel` mancanti sui pulsanti EPG/preferiti di
  `MobileLiveItem` (parità con `StreamCard` su desktop: senza
  etichetta il pulsante non era raggiungibile dai test né dagli
  screen reader).
- **Dead code trovato**: `SeriesDetailsModal` non è usato da nessuna
  parte nel codice (i dettagli serie si aprono come schermata
  `ContentDetailsScreen`, con freccia indietro). Non rimosso in
  Fase 6: la rimozione va decisa con Giuseppe.
- **Teoria scartata con evidenza**: durante le verifiche si era
  ipotizzato che la barra delle tab coprisse i pulsanti delle schede
  live a 390 px; le probe hanno dimostrato che il rettangolo misurato
  era quello della tab "Guida TV" in basso, non del pulsante (che
  non aveva etichetta ed era invisibile al selettore). Nessun fix
  di padding applicato: non c'era il bug.
- **Limiti dei provider di prova**: via Xtream il provider di prova
  non serve canali live (tab Live vuota, onestamente); i canali live
  esistono solo via M3U (`playlist-live.m3u`). La tab VOD è vuota
  (niente film): niente inventato.

## Checklist fisiche per Giuseppe (PENDING)

### iPhone (Safari, web app)

1. Apri la web app in Safari, fai login IPTV (provider di prova;
   playlist reale solo se vuoi).
2. Canale live: parte? Audio? "Torna alla diretta" dopo pausa?
3. Film/serie: parte? Sottotitoli? Ripresa della visione?
4. Preferiti: aggiungi, ricarica, restano?
5. Impostazioni → Account Streamix: login, logout (se hai un
   account di prova).
6. Ruota il telefono durante la visione; blocca/sblocca lo schermo.
7. "Aggiungi a Home" da Safari: si installa? Si apre a tutto schermo?

### iPad (Safari, web app)

1. Stessi punti 1–6 di sopra, in portrait (768/834) e landscape (1024).
2. Il layout è quello tablet (non telefono stirato né desktop
   compresso)? Le schede e i testi sono interi?
3. Modale EPG: "Guarda Ora" e X non si sovrappongono?
4. Split-screen / multi-finestra (se la usi): l'app resta usabile?

Segna ogni voce con esito e note; nessuna voce va marcata "pass"
senza esecuzione. I difetti trovati vanno triageati: i fix sono
blocchi di Fase 6 solo se piccoli, altrimenti restano per la fase
successiva o per blocchi dedicati decisi con Giuseppe.
