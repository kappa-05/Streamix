# Note di versione — Streamix 1.0.0 (release candidate, non rilasciata)

Versione: **1.0.0**. Fonte unica: `services/backend/VERSION`.
Storia completa in `CHANGELOG.md`. Questa RC è **pronta ma non
rilasciata**: il deploy avviene solo con approvazione esplicita.

## Cosa c'è in questa versione

- **Backend cloud** (Fase 1): proxy IPTV con validazione SSRF, verifica
  TLS attiva, CORS con origini validate, rate limiting, HLS senza
  ritrascodifica inutile, fallback live per codec non riproducibili.
- **Frontend Web e mobile** (Fase 2): login IPTV non chiudibile senza
  account, errori con dettaglio backend, ricerca live su catalogo
  completo, routing con hash, cap della cache locale. La guida TV
  inventata è stata rimossa: senza EPG del provider la guida mostra
  che non è disponibile.
- **Player** (Fase 3): cambio canale senza race, VOD/serie senza
  ritrascodifica inutile, sottotitoli HLS, watchdog anti-stallo con
  retry, tracce audio live TS e Safari, "Torna alla diretta" e
  zapping, mini-player flottante, picture-in-picture.
- **Account e sync cloud** (Fase 4): account Streamix opzionale
  (il player IPTV funziona anche senza account), registrazione con
  conferma email, login/logout con sessione persistente, recupero e
  cambio password, profilo ed eliminazione dati cloud, sincronizzazione
  di preferiti e cronologia tra dispositivi. Credenziali IPTV, URL M3U
  e `rawItem` non vengono mai sincronizzati (vedi
  `docs/SECURITY_FASE4.md`).
- **Collaudo web** (Fase 6): suite E2E Playwright, breakpoint unici
  (telefono <600, tablet 600–899, desktop ≥900). La web app sul mobile
  È l'app: nessun player nativo.

## Verifiche registrate (2026-12-11)

- Test frontend Vitest: 528/528 (29 file).
- Test backend: 65/65.
- TypeScript pulito, Expo Web export OK.
- E2E Playwright: 44/44 (11 scenari × desktop/telefono/tablet
  Chromium + desktop WebKit, motore WebKit — non Safari vero).
- Driver layout tablet: 72/72 su 5 viewport.

## Limiti noti (da leggere prima di usare la RC)

Tutti i dettagli in `docs/LIMITI_NOTI.md`. In breve:

- Nessun player nativo; nessuna Smart TV dedicata; nessun account demo.
- Safari reale, dispositivo Android fisico, playlist reale e click sui
  link email in casella reale non sono stati provati.
- Password IPTV salvate in chiaro sul dispositivo (decisione aperta).
- Edge Function `delete-account` pronta ma non distribuita.
- SMTP predefinito di Supabase con avviso bounce; SMTP personalizzato
  da decidere. Produzione attiva dal 2026-12-11 su hosting gratuito
  (backend Render, frontend Vercel, Supabase Free).

## Aggiornamento

Vedi `docs/INSTALLAZIONE_AGGIORNAMENTO.md`. In breve: `git pull`,
controlla il changelog, reinstalla le dipendenze solo se cambiate,
riavvia backend e frontend, verifica `/healthz` e `/api/version`.
