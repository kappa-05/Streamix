# Test E2E Web — Fase 6 Blocco 3

Suite Playwright (TypeScript) che rende ripetibile in un comando
`npm run test:e2e` il collaudo della web app fatto finora con driver CDP
ad hoc (Blocchi 3-10). Niente API Chromium-only: la suite deve girare
anche su WebKit (progetto da aggiungere dopo questo blocco).

## Avvio

```sh
# 1. Server di prova (fuori dal repo; NON usare il backend del repo)
~/workspace/fase6-b3/start-servers.sh
#    backend di test :8080 (copia fase3-b9, STREAMIX_TEST_ALLOW_PRIVATE=1,
#    ALLOWED_ORIGINS per :8899), provider Xtream :18899, fwd-proxy :3129,
#    export web :8899
# 2. Export web con la configurazione Supabase di test (serve solo per
#    coprire la sezione Account in stato guest):
#    crea apps/frontend/.env da ~/workspace/fase4-b3/.env mappando
#    SUPABASE_URL -> EXPO_PUBLIC_SUPABASE_URL e
#    SUPABASE_PUBLISHABLE_KEY -> EXPO_PUBLIC_SUPABASE_ANON_KEY,
#    poi:  npx expo export --platform web
#    e RIMUOVI apps/frontend/.env a fine lavoro.
# 3. Suite
npm run test:e2e          # tutti i progetti Chromium
npm run test:e2e:ui       # con UI Playwright
# 4. Spegnimento
~/workspace/fase6-b3/stop-servers.sh
```

Il `globalSetup` fa il preflight delle 4 porte e si ferma con un
messaggio chiaro se un server manca. Playwright NON avvia server da sé
(niente `webServer` in `playwright.config.ts`): le porte sono fisse e
condivise con i driver dei blocchi precedenti.

## Progetti

| Progetto | Viewport | Note |
| --- | --- | --- |
| `desktop-chromium` | 1280×800 | layout desktop |
| `phone-chromium` | 390×844, UA mobile | layout mobile (la web app sul mobile È l'app) |
| `tablet-chromium` | 1024×768 | layout desktop/tablet |

## Copertura

- `01-boot-guest`: boot gate (modale login IPTV per prima); sezione
  Account guest con modulo login; zero chiamate a `*.supabase.co`,
  nessuno stato sync.
- `02-xtream-catalog-search`: login Xtream (provider di prova
  `test`/`test`); catalogo serie visibile; tab Live e VOD vuoti che si
  caricano senza errori (il provider non dà canali/film: niente
  contenuti inventati); ricerca con e senza risultati.
- `03-playback-series`: episodio di serie, video oltre 5 s, chiusura
  player.
- `04-live-m3u`: login via playlist M3U di prova (gli episodi diventano
  canali live), riproduzione live oltre 5 s, chiusura player.
- `05-favorites`: preferito aggiunto dalla lista, visibile in Preferiti,
  salvato in locale, persistente dopo ricarica + nuovo login.
- `06-account-guest-validation`: solo validazione UI dei form account
  (email non valida / password vuota); apertura/chiusura modale
  registrazione. NESSUN invio a Supabase (regola bounce).
- `07-account-confirmed`: login Streamix reale con utente confermato
  (credenziali da env, spec saltato senza); sezione Account completa;
  preferito guest in cloud (PostgREST); logout pulito con nessuna
  chiamata Supabase dopo il logout.
- `08-first-run-prompt`: domanda di primo avvio sull'account Streamix
  (modifica Giuseppe, 2026-12-11): tre scelte in ordine + nota IPTV;
  "Continua senza account" rivela il login IPTV e la scelta è
  ricordata (niente domanda dopo ricarica); "Ho già un account" apre
  il login Streamix esistente; "Crea account" apre la registrazione.
  L'helper `dismissFirstRunPrompt` in `helpers.ts` chiude la domanda
  prima di ogni login IPTV nelle altre spec (i profili partono puliti).

Ogni test asserisce rete pulita: zero errori console, zero pageerror,
zero richieste fallite (vedi `fixtures.ts`).

## Flussi con utente Streamix confermato — coperti

`07-account-confirmed.spec.ts` (completato 2026-12-11): login Streamix
reale → sezione Account completa (nome, cambio password, stato sync,
elimina account); preferito guest che sale in cloud dopo il login
(verifica PostgREST); logout → guest invariato, nessuna chiamata
Supabase dopo il logout. Credenziali da variabili d'ambiente
(`E2E_STREAMIX_EMAIL`, `E2E_STREAMIX_PASSWORD`, file `.env` FUORI dal
repo, mai committato, mai nei report). L'utente va creato da dashboard
Supabase con Auto Confirm (mai via signup: invierebbe email che
rimbalza) ed eliminato dopo la verifica (count 0). Senza credenziali lo
spec viene saltato, così `npm run test:e2e` resta verde anche senza
utente.
