# Registro di lavoro — Fase 2 (Frontend Web e mobile)

Ambito di questo registro: **solo frontend Expo Web**. Il nativo (Android/iOS) è
fuori ambito. Il backend è toccato solo quando serve a login/player Web.

Regola di lavoro: implementazione diretta su `main`, verifica locale, mostrare
le modifiche prima del push; push solo con il via libera di Giuseppe.

## Stato della Fase 2 (analisi gap, 2026-12-08, main f2d9950)

Gran parte della Fase 2 risulta già realizzata. Tabella dall'analisi gap:

| Attività | Stato |
|---|---|
| Expo Web build | ✅ |
| TypeScript | ✅ (tsc pulito, ri-verificato) |
| Navigazione | ✅ (routing hash dal Blocco 8) |
| Login Xtream | ✅ testato live |
| Login M3U | ✅ nel codice, mai testato live |
| Gestione account IPTV | ✅ |
| Persistenza locale | ✅ |
| Cataloghi Live / VOD / Serie | ✅ |
| Ricerca | ✅ (catalogo live completo dal Blocco 5) |
| Guida TV / EPG | ✅ (guida inventata rimossa dal Blocco 6: solo EPG reale, altrimenti "Guida non disponibile") |
| Preferiti | ✅ |
| Cronologia | ✅ |
| Cache | ✅ (cap + eviction dal Blocco 10) |
| Comunicazione backend | ✅ (retry + health check dal Blocco 7) |
| Gestione errori | ⚠️ parziale |
| Responsive | ✅ |
| Compatibilità desktop / smartphone / tablet | ✅ |

## Gap confermati e blocchi proposti (in sequenza)

1. **Login chiudibile → guscio vuoto** (viola il requisito obbligatorio: login
   immediato senza account configurato) → Blocco 1.
2. `detail` degli errori backend scartato nella login → Blocco 2.
3. Nessuna suite test frontend/E2E; nessun ErrorBoundary/boot probe → Blocchi 3-4.
4. Ricerca live parziale (solo prima categoria) → Blocco 5.
5. EPG fittizia → Blocco 6: rimossa del tutto (decisione di Giuseppe, non solo etichettata).
6. Nessun retry / health check verso il backend → Blocco 7.
7. Nessun routing URL → Blocco 8.
8. Login M3U mai testato live + E2E → Blocco 9.
9. Cache senza cap → Blocco 10 ✅ (fatto: cap 200 voci / 3 MB + eviction).
10. `.env.example` frontend con `localhost:8080` → da allineare (aperto, vedi
   "Chiusura della Fase 2").

Decisione aperta (da prendere con Giuseppe, NON implementare senza di lui):
password IPTV salvate in chiaro in AsyncStorage/localStorage
(`storage.ts`, intero `Account` incluso `password` come JSON). Sul Web non
esiste storage sicuro: opzioni = password solo-sessione (richiesta a ogni
avvio) o accettare il rischio documentato.

## Blocco 1 — Login non chiudibile senza account + boot gate

**Data:** 2026-12-08. **Stato:** implementato e verificato, non committato.

**Problema:** il requisito obbligatorio della Fase 2 era violabile. La modale
di login si poteva chiudere (pulsante X e `onRequestClose` sempre attivi) e
restava un guscio vuoto; inoltre il primo render avveniva prima che `initApp`
(async) completasse, quindi c'era un frame di guscio vuoto prima che la
modale comparisse.

**Modifiche:**
- `apps/frontend/src/components/LoginModal.tsx`: nuova prop opzionale
  `canClose` (default `true`); quando è `false` il pulsante X è nascosto e
  `onRequestClose` viene ignorato. Aggiunto `accessibilityLabel="Chiudi"` al
  pulsante X (accessibilità + aggancio per i test). Nessun cambio a branding,
  logo, testi o layout della modale.
- `apps/frontend/App.tsx`: nuovo flag `booted`; il render dell'app è bloccato
  finché `initApp` non completa (in `finally`, anche in caso di errore) e
  nel frattempo viene mostrato solo uno splash con logo Streamix e spinner.
  `LoginModal` riceve `canClose={account !== null}`: senza account non si
  chiude, con account (es. cambio account dalle impostazioni) la X c'è e
  chiude normalmente.
- `handleLogout` già esistente: elimina l'account, azzera lo stato e riapre
  la modale; con `account === null` la modale riappare non chiudibile
  finché non si effettua un nuovo login.

**File modificati:**
- `apps/frontend/App.tsx`
- `apps/frontend/src/components/LoginModal.tsx`

**Test / verifiche:**
- `npx tsc --noEmit`: pulito.
- Expo Web export (`npx expo export --platform web`): OK.
- Verifica headless (Chromium, export servito in locale):
  - senza account → login immediata, X assente, Esc non chiude;
  - con account configurato (localStorage mockato) → X presente e chiude;
  - dopo logout → login riappare, X assente.
  Screenshot di prova in `/tmp/fase2-blocco1/` (fuori dal repo).

**Limiti noti:**
- Con più account salvati, dopo il logout gli altri restano elencati nella
  modale ("Playlist Salvate") e si può rientrare con un tap su "Apri": la
  modale resta comunque non chiudibile finché non si effettua un login.
- Su Android nativo il tasto back passa da `onRequestClose`, ora ignorato
  senza account come su Web; il comportamento nativo non è stato testato su
  dispositivo (fuori ambito di questo blocco).
- Il boot gate attende solo `initApp` (lettura account locali); il
  caricamento dei cataloghi resta asincrono e non blocca il primo render.

## Blocco 2 — Dettaglio errori backend

**Data:** 2026-12-08. **Stato:** implementato e verificato, non committato.

**Problema:** il frontend scartava il campo `detail` degli errori del
backend. `fetchJSON` (`src/services/api.ts`) leggeva solo `error` o
`message`; il backend restituisce invece `{"error": "...", "detail": "..."}`
(es. `{"error": "Destinazione non consentita", "detail": "Destinazione IP
non pubblica"}`) e l'utente vedeva solo il titolo. Stessa classe di bug in
`App.tsx`: l'errore di caricamento cataloghi era sempre il testo generico
fisso ("Impossibile caricare i contenuti…").

**Modifiche:**
- `apps/frontend/src/services/api.ts`: nuova classe `ApiError extends Error`
  con campi `status` e `detail`; `fetchJSON` ora costruisce l'errore dal
  corpo JSON del backend (titolo + dettaglio). Il `message` è
  `"titolo\ndettaglio"` quando il dettaglio è presente, altrimenti resta
  il solo titolo (comportamento invariato senza `detail`). Nuovo helper
  `sanitizeDetail`: maschera eventuali credenziali negli URL e tronca a
  300 caratteri (i valori attuali del backend sono testi fissi e sicuri).
  Anche `loadM3U` ora legge il corpo JSON d'errore del proxy (stesso
  difetto: prima mostrava solo `HTTP <status>`).
- `apps/frontend/App.tsx`: `loadCategoriesAndStreams` mostra il messaggio
  specifico dell'errore (`e.message`, titolo + dettaglio); il testo
  generico resta solo come fallback quando non c'è un messaggio specifico.
- `apps/frontend/src/components/LoginModal.tsx`: l'errorBox rende titolo e
  dettaglio in modo distinto (titolo rosso, dettaglio più piccolo in grigio
  sotto); senza dettaglio mostra solo il titolo come prima. Nessun cambio
  a branding, logo, testi o layout.

**File modificati:**
- `apps/frontend/src/services/api.ts`
- `apps/frontend/App.tsx`
- `apps/frontend/src/components/LoginModal.tsx`

**Test / verifiche:**
- `npx tsc --noEmit`: pulito.
- Expo Web export (`npx expo export --platform web`): OK.
- Verifica headless (Chromium, export servito su :8081, backend reale su
  :8080; script `/tmp/fase2-b2/cdp-test.mjs`, screenshot in `/tmp/fase2-b2/`):
  - login Xtream con host rifiutato dal guard SSRF (403 con detail) →
    errorBox con titolo "Destinazione non consentita" + dettaglio
    "Nome host locale non consentito" come elemento distinto;
  - caricamento cataloghi con account mockato verso host rifiutato →
    stato vuoto con titolo + dettaglio (verificato aprendo il tab
    "Canali Live": la Home non mostra `contentError`);
  - login Xtream con errore backend SENZA detail (500 "Errore Proxy") →
    solo il titolo, una riga, nessun dettaglio;
  - login M3U con URL rifiutato (403 con detail) → titolo + dettaglio.
  Zero errori console.

**Limiti noti:**
- Sulla tab Home il fallimento del caricamento cataloghi resta invisibile:
  `loadHomeCatalog` inghiotte gli errori in silenzio e la Home non mostra
  `contentError` (comportamento preesistente, non toccato da questo blocco).
  Il messaggio specifico ora è visibile aprendo un tab Live/VOD/Serie.
- Il controllo "senza detail" dipende dall'ambiente di test: il backend
  locale in questa VM non può raggiungere upstream pubblici (il DNS della
  VM risolve gli host pubblici in CGNAT e l'egress blocca il resto), quindi
  il 500 senza detail è stato ottenuto via `http://8.8.8.8:53`; il testo
  del titolo in quel caso contiene il messaggio dell'egress della sandbox,
  ma la struttura verificata (titolo solo, nessuna riga di dettaglio) è
  quella del codice.

## Blocco 3 — ErrorBoundary + boot probe

**Data:** 2026-12-09. **Stato:** implementato e verificato, non committato.

**Problema:** il frontend non aveva nessun ErrorBoundary né boot probe: zero
occorrenze di `ErrorBoundary`/`componentDidCatch` in `src/`, `App.tsx`,
`index.ts`. `web/index.html` aveva solo `<noscript>` e `#root` vuoto: se il
bundle o React si rompevano all'avvio, schermata nera muta senza errore.
È il problema visto nella preview del 2026-12-08 (diagnosi di allora:
servono boot probe + ErrorBoundary).

**Cosa cambia:**
- Nuovo `apps/frontend/src/components/ErrorBoundary.tsx`: class component
  con `getDerivedStateFromError`/`componentDidCatch`, fallback con logo,
  titolo "Qualcosa è andato storto", dettaglio dell'errore (nome + messaggio,
  max 6 righe, senza stack) e pulsante "Ricarica" (`window.location.reload()`
  su Web; su nativo azzera lo stato e rimonta i figli). Stile con i colori
  del theme Streamix, nessun redesign.
- `apps/frontend/App.tsx`: `App` ora è interna; il default export è
  `AppWithErrorBoundary`, che avvolge l'intera app (splash di boot incluso).
- Nuovo template `apps/frontend/public/index.html` con boot probe: div
  `#boot-error` nascosto + script inline. Se `#root` resta vuota oltre 10 s,
  mostra "L'app non si è avviata — controlla la connessione e ricarica la
  pagina" con pulsante Ricarica. Un `MutationObserver` nasconde il messaggio
  e cancella il timer appena React si monta (anche se monta dopo i 10 s).
- `apps/frontend/app.json`: `expo.web.lang` impostato a `"it"` (il template
  usa il segnaposto di lingua di Expo).

**Meccanismo Expo (verificato nel codice di Expo 58):** l'export NON usa
`web/index.html` — `createTemplateHtmlFromExpoConfigAsync` legge il template
da `public/index.html` (`getTemplateIndexHtmlAsync`, con fallback al template
interno di `@expo/cli`). `web/index.html` è rimasto invariato. Attenzione:
il template viene elaborato con `String.replace` alla prima occorrenza per
i segnaposto di lingua/titolo e per i tag di chiusura head/body: il commento
in testa a `public/index.html` NON deve contenere quei segnaposto né quei tag
letterali, altrimenti lo script del bundle finirebbe dentro il commento e
l'app non si caricherebbe (capitato durante lo sviluppo, corretto e
ri-verificato con export pulito).

**File modificati:**
- `apps/frontend/src/components/ErrorBoundary.tsx` (nuovo)
- `apps/frontend/App.tsx`
- `apps/frontend/public/index.html` (nuovo)
- `apps/frontend/app.json`

**Test / verifiche:**
- `npx tsc --noEmit`: pulito.
- Expo Web export (`npx expo export --platform web`): OK; `dist/index.html`
  contiene il probe, `lang="it"`, titolo Streamix e lo script del bundle
  prima di `</body>`.
- Verifica headless (Chromium headless-shell 159 via CDP, script
  `/tmp/fase2-b3/cdp-test.mjs`, export servito su :8903, screenshot in
  `/tmp/fase2-b3/`):
  - (A) avvio normale → login visibile, probe nascosto, 0 errori console;
  - (B) errore di rendering forzato (`?__forceError=1`, trigger temporaneo
    in `App.tsx`, rimosso dopo la verifica e confermato assente da sorgenti
    e bundle) → fallback ErrorBoundary visibile con dettaglio e pulsante
    Ricarica; il probe resta nascosto (React si è montato);
  - (C) bundle rimosso (copia di `dist` in `/tmp` senza script del bundle,
    servita su :8904) → dopo 10 s il probe è visibile con messaggio e
    pulsante Ricarica, `#root` vuota.
  Screenshot verificati visivamente (`B-force-error.png`,
  `C-no-bundle.png`).

**Limiti noti:**
- La schermata nera può ancora verificarsi se: il browser non esegue
  JavaScript inline (es. CSP che blocca gli script inline — oggi nessuna
  CSP è configurata); l'HTML stesso non arriva (server giù / DNS); il
  rendering si blocca dopo il mount in un punto fuori da React (es. service
  worker difettoso che serve un `index.html` vecchio in cache — la PWA
  usa `sw.js`, da tenere d'occhio).
- L'ErrorBoundary non intercetta errori fuori dal render React (es. errori
  in event handler non gestiti, promise rifiutate, errori del bundle prima
  che React si monti): per questi ultimi c'è il boot probe, ma un errore
  JavaScript a runtime dopo il mount che non passa dal render resta
  invisibile (solo in console).
- Il probe attende 10 s fissi: su connessioni molto lente l'app potrebbe
  mostrare il messaggio per un attimo e poi montare (l'observer lo nasconde
  appena React si monta).
- Su nativo il pulsante "Ricarica" dell'ErrorBoundary non ricarica la
  pagina ma rimonta i figli: non testato su dispositivo fisico (nativo
  fuori ambito di questo blocco).

## Blocco 4 — Suite test frontend minima

**Data:** 2026-12-09. **Stato:** implementato e verificato, non committato.

**Problema:** il frontend non aveva nessuna suite di test: zero file
`*.test.*`, zero framework (niente jest/vitest/playwright) e nessuno script
`test` in `package.json`. Il criterio di completamento della Fase 2
("navigazione e login testati") era coperto solo da test manuali.

**Cosa cambia:**
- Vitest 5.1.2 aggiunto come devDependency (`npm install --save-dev
  vitest`); nessun'altra dipendenza toccata (le uniche altre voci
  cambiate in `package-lock.json` sono risoluzioni transitive di npm:
  postcss 8.5.33 → 8.5.34, source-map-js 1.2.2 → 1.3.0, yaml hoisted
  alla 2.9.1 richiesta da Vitest).
- Nuovi script in `apps/frontend/package.json`: `npm test` (`vitest run`)
  e `npm run test:watch` (`vitest` in watch mode).
- Nuovo `apps/frontend/vitest.config.ts`: ambiente `node` (i servizi
  testati sono puri, non serve jsdom), test inclusi da `src/**/*.test.ts`.
  Nessun alias di path: `tsconfig.json` non ne definisce e il codice usa
  solo import relativi.
- 4 file di test, 45 test, tutti verdi:
  - `src/services/m3uParser.test.ts` (8): playlist valida con attributi
    e categorie; rilevamento VOD (gruppo/estensione) e serie
    (gruppo/titolo S01E01); attributi mancanti (categoria `Generale`,
    nome di ripiego `Canale N`); righe malformate (URL senza `#EXTINF`,
    `#EXTINF` senza URL); playlist vuota; CRLF; righe vuote e commenti.
  - `src/services/SearchService.test.ts` (13): indice e vocabolario;
    ricerca per nome case-insensitive; prefissi; accenti; intersezione
    dei termini; filtri per tipo via predicate (come fa `SearchScreen`);
    nessun risultato; query vuota; fuzzy su refusi (distanza 1);
    punteggio: titolo esatto > prefisso; limite; ricerca in anno/genere.
  - `src/services/api.test.ts` (12): `fetchJSON` con `fetch` mockato e
    `Platform` di react-native mockata (`OS: 'web'`): risposta ok;
    errore 403 con `detail` (`ApiError` con titolo + dettaglio, `status`
    e `detail` popolati); errore senza `detail`; titolo dal campo
    `message`; corpo non JSON → errore generico `Errore HTTP 500`;
    credenziali in URL nel `detail` mascherate; `detail` lungo troncato
    a 300 caratteri; timeout (fetch che non risponde mai, 50 ms);
    errore di rete propagato. In più `normalizeHost` (schema, rimozione
    di `player_api.php` e slash finali, host vuoto).
  - `src/services/storage.test.ts` (12): AsyncStorage mockato in memoria
    (`vi.hoisted` + `vi.mock`): salvataggio/lettura account (più recente
    per primo, aggiornamento senza duplicati); cancellazione account con
    rimozione di attivo/preferiti/cronologia/cache; preferiti toggle
    on/off e indipendenza per tipo; cronologia (aggiornamento senza
    duplicati, cap a 50 voci, rimozione e svuotamento); cache con TTL
    (categorie 24 h, stream 6 h: fresca letta, scaduta ignorata, anche
    con seed diretto in AsyncStorage); `clearCache`.

**Codice di prodotto:** nessuna modifica. I servizi erano già testabili:
`m3uParser` e `SearchService` sono puri; `fetchJSON` accetta già
`useProxy`/`timeoutMs` come parametri; `storage.ts` dipende solo da
AsyncStorage (mockabile). Nessun refactor necessario.

**Come lanciare i test:**
- `cd apps/frontend && npm test` (una passata, exit code 0 se verdi)
- `cd apps/frontend && npm run test:watch` (rivaluta a ogni salvataggio)

**Test / verifiche:**
- `npm test`: 4 file, **45/45 test verdi** (~1 s).
- `npx tsc --noEmit`: pulito (copre anche i file di test e
  `vitest.config.ts`).
- Expo Web export (`npx expo export --platform web`): OK, `dist/` 6,4 MB.

**Limiti noti:**
- Copertura solo unit sui servizi puri: UI (componenti React Native Web),
  navigazione tra tab, login end-to-end e player non sono coperti — lo
  smoke E2E è previsto nel Blocco 9.
- I test di `fetchJSON` mockano `fetch` e `Platform`: non verificano il
  comportamento reale del proxy/backend (già coperto dai test headless
  dei blocchi 1-3).
- I test di `storage.ts` usano una cache in memoria del modulo che
  persiste tra i test dello stesso file: i test usano account id diversi
  per restare isolati; un futuro test che riusi lo stesso account id
  dovrebbe prima svuotare la cache (es. `clearCache`).

## Blocco 5 — Ricerca live su catalogo completo

**Data:** 2026-12-09. **Stato:** implementato e verificato, non committato.

**Problema:** la ricerca cercava solo nei canali della prima categoria
live. All'avvio `initApp` caricava `liveChannels` con la sola prima
categoria e il catalogo completo arrivava solo aprendo il tab Live o
l'EPG, quindi un canale di un'altra categoria non veniva trovato.

**Soluzione:** il catalogo live completo (`'all'`) viene caricato in
background dopo il boot, senza bloccare il primo render.
- Nuovo servizio `src/services/liveCatalog.ts` (`loadFullLiveCatalog`,
  dipendenze iniettate per i test): prima legge la cache `live`/`'all'`
  (TTL 6 h, come gli altri cataloghi) e la usa se fresca; altrimenti
  scarica tutti i flussi live e li mette in cache sotto `'all'`. Se
  qualcosa fallisce restituisce `null`: la ricerca continua sul
  catalogo parziale (degrado graduale, nessun errore visibile).
- `App.tsx`: nuovo `loadFullLiveCatalogInBackground`, chiamato in
  `initApp` (senza `await`, non blocca il boot gate), in
  `handleLoginSuccess` e dopo `handleRefresh` (che svuota la cache).
  Un marcatore per account (`liveFullCatalogAccountId`) e un id di
  richiesta evitano duplicati: se il tab Live o l'EPG hanno già
  caricato `'all'`, il caricamento in background non riparte; un
  caricamento in corso viene invalidato al cambio di account o
  all'apertura del tab Live. `handleLogout` ora azzera anche
  `liveChannels`/`liveCategories` e invalida il caricamento in corso,
  così la ricerca non può mostrare i canali del vecchio account.
- Branding, testi e layout della ricerca invariati: cambia solo il
  contenuto cercabile. VOD e Serie erano già completi (`loadHomeCatalog`).

**Test / verifiche:**
- `npm test`: 5 file, **52/52 test verdi** (45 preesistenti + 7 nuovi in
  `src/services/liveCatalog.test.ts`: cache hit senza download; cache
  vuota → download + scrittura in cache; cache con lista vuota →
  download; download fallito → `null` senza scrittura; provider senza
  canali → `null`; lettura cache fallita → download comunque tentato;
  scrittura cache fallita → catalogo restituito lo stesso).
- `npx tsc --noEmit`: pulito.
- Expo Web export (`npx expo export --platform web`): OK.
- Verifica headless (Chromium 159 via CDP, export su :8905, fake
  provider Xtream su :8899 con 2 categorie, 6 canali; il catalogo
  completo è ritardato di 2,5 s apposta; script in `/tmp/fase2-b5/`):
  primo render in **271 ms** (non bloccato dal caricamento in
  background); cercando "Zeta" **senza aprire il tab Live** trovati i
  3 canali della 2a categoria ("Zeta Sport Uno", "Zeta Sport Due",
  "Zeta Calcio Live", screenshot `/tmp/fase2-b5/search-zeta.png`);
  il log del fake provider mostra il catalogo completo chiesto
  **esattamente 1 volta** e la prima categoria 1 volta (niente
  duplicati); 0 errori console, 0 eccezioni, 0 richieste fallite.

**Limiti noti:**
- Finché il caricamento in background non completa, la ricerca resta
  parziale (prima categoria): su connessioni lente o provider lenti i
  canali delle altre categorie compaiono con qualche secondo di ritardo.
- Se il provider non risponde, la ricerca resta parziale finché
  l'utente non apre il tab Live (che riprova il caricamento completo).
- Per gli account M3U il catalogo completo è quello già in cache dopo
  `loadM3U`: se la playlist non è mai stata caricata, la ricerca live
  resta vuota finché non si apre il tab Live.

## Blocco 6 — Rimozione della guida inventata

**Data:** 2026-12-09. **Stato:** implementato e verificato, non committato.

**Decisione dell'utente (2026-12-09):** la prima versione di questo blocco
etichettava la guida inventata con un badge "ORARI INDICATIVI" (flag
`isEstimated`, marcatore "STIMATO" sulle card). Giuseppe ha detto che non
gli piace la guida inventata in sé, non solo l'assenza di etichetta.
Il blocco è stato quindi rielaborato: la guida inventata è stata tolta
del tutto, l'etichettatura rimossa con essa.

**Problema:** quando il provider non forniva l'EPG, il frontend inventava
una guida fittizia (`generateDynamicSchedule` in
`src/services/epgService.ts`, titoli come "Speciale Calcio & Gol",
"Top Cinema - Prima Visione") e la mostrava come se fosse reale.

**Soluzione:** niente più programmi inventati, in nessuna vista.
- `EPGService.getChannelEPG` non chiama più `generateDynamicSchedule`
  (funzione rimossa: 0 occorrenze rimaste nel frontend): se il provider
  non fornisce EPG — account M3U, `epg_listings` vuote, errore di rete —
  restituisce uno schedule vuoto (`listings: []`, `current`/`next`
  assenti), messo in cache come prima (TTL 10 min). L'EPG reale del
  provider (`parseXtreamListings`) è invariata.
- Rimosso il lavoro di etichettatura della prima versione: cancellato
  `src/components/EstimatedEpgBadge.tsx`, tolto il flag `isEstimated`
  da `EPGChannelSchedule` (`src/types/index.ts`) e da `epgService.ts`,
  tolti badge e nota dalle tre viste guida e il marcatore "STIMATO"
  dalle card live.
- Le viste guida mostrano uno stato vuoto chiaro quando non c'è EPG
  reale: `EpgGuideView.tsx` (desktop) e `EpgModal.tsx` (modale da card
  live) mostrano "Guida non disponibile per questo canale";
  `MobileEpgView.tsx` (mobile) mostra lo stesso titolo con il
  sottotitolo "Il fornitore non ha pubblicato dati EPG per questo
  canale." (stato vuoto già esistente, titolo allineato).
- Le card live (`StreamCard.tsx`, `MobileLiveItem.tsx`) non mostrano più
  programmi inventati: senza EPG reale tornano al fallback esistente
  (badge LIVE / DIRETTA, nessun titolo di programma).
- `EpgGuideView.tsx`: la riga del programma corrente nella lista canali
  non mostra più il segnaposto "Programma in corso" quando non c'è un
  programma reale; la riga compare solo con EPG reale.

**Fix della race del Blocco 5 (MANTENUTO, indipendente dalla guida):**
aprendo la guida subito dopo il boot, il caricamento della prima
categoria in `loadCategoriesAndStreams` sovrascriveva
`liveChannels` con la sola prima categoria anche se il caricamento
in background aveva già messo il catalogo completo: il controllo
`liveChannels.length === 0` usava il valore stale della closure.
Ora la condizione usa il marcatore ref `liveFullCatalogAccountId`
(che dice se il catalogo completo è già in `liveChannels` per
l'account): la categoria singola non sovrascrive più il catalogo
completo. Comportamento invariato negli altri casi (primo paint con
prima categoria, tab Live che carica 'all', fallback se il
background fallisce). Coperto dalla verifica headless (la guida mostra
il canale della 2a categoria senza aprire prima il tab Live).

**Test / verifiche:**
- `npm test`: 6 file, **58/58 test verdi** (52 preesistenti + 6 nuovi in
  `src/services/epgService.test.ts` con `XtreamAPI.fetchJSON` mockato:
  account M3U → schedule vuoto; Xtream con `epg_listings` vuote →
  schedule vuoto; Xtream con errore di rete → schedule vuoto; Xtream
  con EPG reale → programmi del provider con programma corrente;
  schedule vuoto in cache (secondo accesso identico, nessuna fetch);
  EPG reale in cache (una sola fetch). Rimosse le asserzioni su
  `isEstimated` della prima versione.
- `npx tsc --noEmit`: pulito.
- Expo Web export (`npx expo export --platform web`): OK.
- Verifica headless (Chromium 159 via CDP, export su porta effimera,
  fake provider Xtream con EPG reale solo per lo stream 101): desktop
  **tutte le asserzioni passate** — guida su Rai Uno (EPG reale):
  titolo "TG Reale delle 20" visibile, nessun titolo inventato; guida
  su Zeta Sport Uno (senza EPG): "Guida non disponibile per questo
  canale", zero programmi in lista; modale EPG dalla card live di Zeta:
  stesso stato vuoto; card live di Zeta: nessun titolo di programma,
  solo badge LIVE. Mobile (390x844): **tutte le asserzioni passate**
  (guida con stato vuoto). Screenshot verificati visivamente.
  0 errori console, 0 eccezioni, 0 richieste fallite in entrambi i
  passaggi. Server di test fermati, nessun processo residuo.

**Limiti noti:**
- Se il provider non fornisce EPG, la guida è vuota per scelta: nessun
  programma, nessun orario, nessun "in onda" per quel canale (le card
  mostrano solo LIVE / DIRETTA). È il comportamento voluto da Giuseppe.
- Uno schedule vuoto resta in cache 10 minuti come prima: se l'EPG del
  provider compare dopo (es. errore di rete transitorio), la guida resta
  vuota fino alla scadenza della cache o al cambio di canale.
- Il dettaglio contenuto (`ContentDetailsScreen`) non mostra l'EPG,
  quindi non serve alcuno stato vuoto lì.

## Blocco 7 — Retry + health check backend

**Problema:** `fetchJSON` in `src/services/api.ts` aveva un timeout ma zero
retry su errori di rete/transienti per i cataloghi; l'app non verificava
mai `/api/version` all'avvio, quindi con backend spento il login falliva
con un generico timeout e i cataloghi con un messaggio generico.

**Modifiche:**
- `src/services/api.ts`:
  - `fetchJSON` ora accetta `opts?: { retryOnTransient?: boolean;
    retryDelayMs?: number }` (default: nessun retry, comportamento
    invariato). Con `retryOnTransient: true` fa **1 solo tentativo in
    più** dopo ~1 s (default 1000 ms), **solo** su errori di rete/timeout
    (fetch che fallisce o AbortError). Mai su risposte HTTP ricevute
    (`ApiError`: 4xx/5xx con corpo del backend) e mai su corpo malformato
    (`SyntaxError`): ritentare non aiuterebbe. Il timeout per tentativo
    resta quello attuale (15 s). Se anche il retry fallisce, l'errore
    finale resta quello chiaro di prima (con `detail` come da Blocco 2,
    dove presente). Il singolo tentativo è in `fetchJSONOnce` (privato).
  - Nuovo `XtreamAPI.checkBackendHealth(timeoutMs = 5000): Promise<boolean>`:
    `GET /api/version`, true solo su 2xx entro il timeout. Non ritenta mai.
    Qualsiasi errore (rete, timeout, HTTP non-2xx) = false.
  - Retry attivato per le letture idempotenti dei cataloghi
    (`CATALOG_RETRY`): `getCategories`, `getStreams`, `getVodInfo`,
    `getSeriesInfo` e `EPGService.getChannelEPG` (che usa `fetchJSON` con
    timeout 8 s). Login invariato (ha già il suo fallback http↔https e
    non va ritentato); download M3U invariato (è il percorso di "login"
    degli account M3U, con fetch proprio).
- `App.tsx`: health check dopo il boot gate (non blocca login né primo
  render). Se `/api/version` non risponde, compare un banner ambra in
  cima allo schermo (visibile in entrambe le shell, desktop e mobile):
  "Backend non raggiungibile — Controlla che il server sia avviato, poi
  riprova." con pulsante "Riprova" (ripete il ping; durante il controllo
  mostra "Controllo…"). Se il backend risponde, nessun banner. Il banner
  non blocca login né navigazione.
- `src/services/api.test.ts`: 10 nuovi test (totale 68).

**Test / verifiche:**
- `npm test`: 6 file, **68/68 test verdi** (58 preesistenti + 10 nuovi:
  retry su errore di rete poi successo; retry su timeout poi successo;
  nessun retry su 403/500 con risposta; retry esaurito = esattamente 2
  chiamate; nessun retry senza opt-in; health check ok / 500 / errore di
  rete / timeout senza retry).
- `npx tsc --noEmit`: pulito.
- Expo Web export (`npx expo export --platform web` con
  `EXPO_PUBLIC_API_URL=http://127.0.0.1:8080`): OK.
- Verifica headless (Chromium 159 via CDP, export su :8081 — origine
  consentita dal backend di default — fake provider Xtream su :18897 che
  droppa la prima `get_live_categories`, backend reale avviato dallo
  script tra fase A e B): **tutte le asserzioni passate** —
  (A) backend spento: banner "Backend non raggiungibile" visibile con
  pulsante "Riprova", login comunque mostrabile; (B) backend acceso:
  click "Riprova" → banner sparito; (C) account Xtream con fake provider:
  categorie live caricate nonostante la prima richiesta droppata,
  `get_live_categories` richiesta esattamente 2 volte (log del provider),
  nessun errore di contenuto. 0 errori console, 0 eccezioni. Le due
  `Network.loadingFailed` registrate (`ERR_CONNECTION_REFUSED` in fase A
  e `ERR_EMPTY_RESPONSE` per la richiesta droppata) sono i fallimenti
  simulati dal test stesso, non difetti dell'app. Screenshot verificati
  visivamente (`/tmp/fase2-b7/banner-down.png`,
  `/tmp/fase2-b7/categories-after-retry.png`). Server di test fermati,
  nessun processo residuo.

**Limiti noti:**
- Il retry copre solo i fallimenti di rete/timeout tra frontend e
  destinazione della richiesta. Se il backend proxy risponde con un HTTP
  502/500 perché il provider è giù, il frontend non ritenta (è una
  risposta ricevuta, non un errore di rete): il catalogo fallisce con il
  messaggio d'errore del backend.
- Il banner non si aggiorna da solo: se il backend riparte dopo il boot,
  sparisce solo premendo "Riprova" (o ricaricando la pagina).
- L'health check usa `backendUrl('/api/version')`: in produzione richiede
  che `EXPO_PUBLIC_API_URL` punti al backend reale (vedi gap 10).

## Blocco 8 — Routing URL web (hash)

**Data:** 2026-12-09. **Stato:** implementato e verificato, non committato.

**Problema:** senza routing, tab e contenuti non avevano URL: niente deep
link, niente back/forward del browser, niente refresh che riapre la
sezione corrente. L'alternativa invasiva (expo-router) era stata scartata
per questa fase.

**Modifiche:**
- `src/services/hashRouting.ts` (nuovo): funzioni pure `hashForTab` /
  `parseHash` / `isNavTab` / `DEFAULT_TAB`. Hash canonici `#/live`,
  `#/vod`, `#/series`, `#/favorites`, `#/epg`, `#/search`, `#/settings`,
  `#/` per la home; la ricerca porta la query (`#/search?q=...`).
  `parseHash` è tollerante (`#/vod`, `#vod`, maiuscole, slash finali);
  hash vuoto o sconosciuto → home.
- `apps/frontend/App.tsx`: il tab iniziale viene dall'URL; `handleTabChange`
  aggiorna l'hash con `pushState` (Indietro/Avanti naviga tra i tab);
  la query di ricerca vive nell'URL con `replaceState` (digitare non crea
  voci di cronologia); listener `hashchange` (una sola registrazione, con
  ref per non soffrire di closure stale) che apre il tab dell'URL;
  effetto post-boot che applica il tab dell'URL dopo il boot gate (una
  sola volta); hash sconosciuto normalizzato a `#/` con `replaceState`.
  Boot gate, modale di login e banner backend invariati.
- `src/services/hashRouting.test.ts` (nuovo): 14 test per il mapping
  tab↔hash.

**Test / verifiche:**
- `npm test`: 7 file, **82/82 test verdi** (68 preesistenti + 14 nuovi).
- `npx tsc --noEmit`: pulito.
- Expo Web export (`npx expo export --platform web` con
  `EXPO_PUBLIC_API_URL=http://127.0.0.1:8080`): OK.
- Verifica headless (Chromium 159 via CDP, export su :8081, backend reale
  su :8080, fake provider Xtream su :18898): **35/35 asserzioni passate** —
  (S0) load senza hash: home, hash vuoto, niente push all'avvio;
  (A) click "Film VOD" → `#/vod`, click "Serie TV" → `#/series`;
  (B) Indietro → `#/vod` + contenuto VOD, Avanti → `#/series` + contenuto
  serie; (C) navigazione a `#/vod` e refresh vero (`Page.reload`) → tab
  VOD riaperto; (D) hash sconosciuto `#/pippo` con full load → home,
  hash normalizzato a `#/`; (E) `#/search?q=zeta` → risultati Zeta;
  (F) digitazione "rai" → `#/search?q=rai` (replaceState), Indietro →
  `#/` + home, Avanti → `#/search?q=rai` con query ripristinata.
  0 errori console, 0 eccezioni, 0 richieste fallite. Screenshot
  verificati visivamente (`/tmp/fase2-b8/series-tab.png`,
  `/tmp/fase2-b8/search-rai.png`). Server di test fermati, nessun processo
  residuo.

**Bug trovato e corretto durante la verifica:** arrivando a
`#/search?q=...` via hashchange, `handleTabChange('search')` riscriveva
l'hash in `#/search` e perdeva la query. Ora `handleTabChange` accetta
l'opzione `{ searchQuery }`: con query, l'hash la mantiene e la query
viene ripristinata invece di essere azzerata.

**Limiti noti:**
- Il routing copre solo i tab, non i contenuti: la categoria selezionata,
  il canale in riproduzione, la serie/VOD aperti e la modale EPG non hanno
  URL (servirebbe un routing più profondo, fuori da questo blocco).
- L'hash sconosciuto viene normalizzato a `#/` (replaceState): l'URL
  originale sconosciuto resta nella cronologia come voce precedente, ma
  non viene mai più mostrato come tab.
- Su nativo (`Platform.OS !== 'web'`) il routing è disattivato: niente
  `location.hash`, niente listener.
- Se l'app viene aperta senza account con un hash di tab (es. `#/vod`),
  la modale di login resta prioritaria; dopo il login, `handleLoginSuccess`
  carica i dati del tab iniziale (già letto dall'hash).

---

## Blocco 9 — Verifica live login M3U + smoke E2E (2026-12-09)

**Obiettivo:** verifica end-to-end del login M3U (mai testato live finora;
Giuseppe aveva testato solo Xtream) e smoke E2E dell'app. Blocco di
verifica, non di feature: nessuna modifica al codice di prodotto salvo la
correzione di un bug reale trovato durante i test (vedi sotto).

**Ambiente di test (tutto in `/tmp/fase2-b9/`, niente nel repo):**
- Playlist server Python su `:18899` (serve `/tmp/fase2-b9/media` con
  `Access-Control-Allow-Origin: *` e supporto Range): playlist M3U di prova
  realistica — Live "Sport" (Calcio Live Test → HLS, Tennis Live Test →
  HLS), Live "News" (TG Test 24 → HLS), VOD "Cinema" (Film Test Azione /
  Film Test Commedia → mp4 H.264+AAC), Serie "Serie TV" (Serie Test Dramma
  S01E01/S01E02 → mp4). Media generati localmente con ffmpeg.
- Backend reale su `:8080` (guardia SSRF attiva) e **backend di test su
  `:8082`** — copia di `services/backend/server.py` in `/tmp` con
  `STREAMIX_TEST_ALLOW_PRIVATE=1` che allenta la guardia SSRF **solo per
  gli endpoint `/api/hls/*`** (vedi "Limiti noti": il DNS della VM risolve
  ogni hostname in `198.18.0.0/15`, quindi la guardia bloccherebbe anche
  URL pubblici; `/api/proxy` resta protetto e la fase B — 403 atteso —
  non cambia). La copia non è nel repo: `diff` mostra solo le 10 righe
  aggiunte in `_deny_unsafe_target`.
- Export Expo Web su `:8081` (`EXPO_PUBLIC_API_URL` verso il backend di
  test per il run finale; export verso `:8080` verificato nei run
  precedenti). Driver CDP `/tmp/fase2-b9/cdp-test.mjs` (Chromium headless
  159, niente Playwright: CDP diretto, come nei blocchi precedenti).

**Checklist eseguita (run finale, tutto verde):**
- **(A) Login immediato:** senza account la modale si apre subito, niente
  X di chiusura, niente banner backend. ✅
- **(B) Login M3U con proxy ON:** 403 atteso della guardia SSRF
  (`Destinazione non consentita` / `Destinazione IP non pubblica`) mostrato
  con titolo + dettaglio (Blocco 2). ✅
- **(C) Login M3U con proxy OFF:** login riuscito, saluto
  "Ciao Playlist Test", modale chiusa, account `m3u_...` salvato. ✅
- **(D) Cataloghi:** Live (Calcio, Tennis, TG), VOD (2 film), Serie
  (S01E01, S01E02) caricati e visibili. ✅
- **(E) Ricerca:** `#/search?q=azione` trova il film,
  `#/search?q=calcio` trova il canale. ✅
- **(F) Preferiti:** aggiunta film → stella commutata → tab Preferiti lo
  mostra → rimozione → film sparito e stato "Nessun preferito". ✅ (dopo
  il fix sotto; prima del fix la rimozione falliva — vedi bug).
- **(G0) Live HLS:** Calcio in riproduzione (currentTime ~2,3 s, 640 px,
  non in pausa, nessun errore); chiusura player riuscita. ✅
- **(G) VOD + cronologia:** dettagli film → Riproduci → video in
  riproduzione oltre 12 s via pipeline HLS del backend → chiusura →
  sezione "Continua a guardare" presente in Home con il film. ✅
- **(H) Smoke E2E:** cambio tab → hash `#/vod`; refresh su `#/vod` →
  VOD riaperto, hash conservato. ✅
- **(I) Overflow desktop 1280x800:** nessuno. ✅
- Zero errori console, zero eccezioni, zero richieste fallite in tutti i
  run. **Desktop: 47/47 asserzioni verdi; mobile 390x844: 15/15;
  tablet 1024x768 (UA iPad, shell mobile): 15/15** — login, cataloghi,
  ricerca via `#/search?q=tennis`, tap tab Serie TV → `#/series`, niente
  overflow. Screenshot verificati visivamente
  (`/tmp/fase2-b9/A-login.png`, `B-proxy-403.png`, `C-home-m3u.png`,
  `G0-live-playing.png`, `G-continue-watching.png`, `R-mobile-home.png`,
  `R-tablet-home.png`).

**Modifiche (solo il fix del bug + test):**
- `src/services/mediaType.ts` (nuovo): `inferMediaType(item)` — ricava il
  tipo (`live`/`vod`/`series`) dalla forma dell'oggetto: `series_id` senza
  `stream_id` o `stream_type: 'series'` → serie; `stream_type: 'movie'` o
  `container_extension` (M3U) → VOD; altrimenti il `type` già presente
  (i preferiti salvati lo portano con sé); default `'live'`.
- `src/services/mediaType.test.ts` (nuovo): 8 test (live/VOD/serie M3U e
  Xtream, preferito salvato, oggetto vuoto/nullo).
- `apps/frontend/App.tsx`: `handleToggleFavorite` ora usa
  `inferMediaType(item)` per i tab che non identificano il tipo
  (Preferiti, Home, Ricerca, Impostazioni, Guida TV); nei tab di contenuto
  il tipo resta il tab stesso. Nessun'altra modifica al prodotto.

**Bug trovato e corretto durante la verifica — rimozione preferiti:**
rimuovere un film/serie dal tab Preferiti (o da Home/Ricerca/Guida TV)
**non lo rimuoveva: aggiungeva un duplicato con tipo `'live'`**.
Causa: `handleToggleFavorite` usava `item.type || 'live'` per quei tab,
ma gli stream Xtream/M3U non hanno il campo `type` e la card dei
Preferiti passa il `rawItem`; il `favId` cercato (`<acc>_live_<id>`)
non corrispondeva a quello salvato (`<acc>_vod_<id>`), quindi
`toggleFavorite` aggiungeva invece di rimuovere. Evidenza (localStorage
`iptv_v2_fav_<acc>`): dopo l'aggiunta `["vod:m3u_4:Film Test Azione"]`;
dopo la rimozione dal tab Preferiti
`["live:m3u_4:Film Test Azione","vod:m3u_4:Film Test Azione"]` e il film
restava visibile. Lo stesso errore colpiva l'aggiunta da Ricerca/Home
(film salvato come `'live'`) e il tab Guida TV (tipo `'epg'`, non valido).
Dopo il fix: rimozione → lista vuota e stato "Nessun preferito";
run finale F tutto verde. Il bug riguardava solo il toggle dai tab
"misti": aggiunta/rimozione dentro lo stesso tab di contenuto (VOD,
Live, Serie) funzionava già perché il tipo era il tab.

**Osservazioni (non bug, niente da correggere qui):**
- **Parser M3U, live in `.mp4`:** un canale live con URL `.mp4` viene
  classificato VOD (l'euristica sull'estensione prevale sul
  `group-title`). È il comportamento intenzionale e coperto da test
  (`m3uParser.test.ts`: gruppo "Documentari" + `.mkv` → VOD); i flussi
  live reali sono HLS/TS, non file mp4 statici. La playlist di prova è
  stata corretta di conseguenza (Tennis Live Test ora è HLS, non mp4).
- **Chiusura player:** i controlli si nascondono dopo ~2,8 s
  (`UniversalVideoPlayer`): per chiudere bisogna prima muovere il mouse
  (li ri-mostra) e poi cliccare "Chiudi" nella top bar. "Chiudi player"
  esiste solo a player minimizzato. Comportamento corretto per l'utente
  reale; il driver è stato adeguato (mousemove via CDP + click "Chiudi").
- **Switch "Bypass CORS":** in React Native Web rende
  `<input type="checkbox" role="switch">` senza `aria-checked`: lo stato
  va letto da `.checked`, non da `aria-checked`. Solo il driver.
- **Ricerca mobile:** l'input della schermata di ricerca ha placeholder
  `Cerca un contenuto...` (diverso dal desktop); il run responsive
  verifica la ricerca via URL (`#/search?q=tennis`). Il tap sul tab
  "Serie TV" va fatto via `aria-label`: il testo "Serie TV" compare anche
  come intestazione di sezione nei risultati di ricerca.
- **Scheda dettagli sopra la Home:** dopo la chiusura del player si torna
  alla scheda del film (overlay); navigare a `#/` non la chiude — la
  sezione "Continua a guardare" è stata verificata nel DOM dietro
  l'overlay (lo screenshot `G-continue-watching.png` mostra la scheda
  ancora aperta). Comportamento pre-esistente del routing (Blocco 8),
  fuori da questo blocco.

**Test / verifiche:**
- `npm test`: 8 file, **90/90 test verdi** (82 preesistenti + 8 nuovi).
- `npx tsc --noEmit`: pulito.
- Expo Web export (`npx expo export --platform web`): OK (sia verso
  `:8080` sia verso `:8082` per il run finale).
- Server di test fermati a fine blocco, nessun processo residuo.

**Limiti noti:**
- La riproduzione VOD/Serie è stata verificata **solo con il backend di
  test** (`:8082`, guardia allentata solo per `/api/hls/*`): con il
  backend reale in questa VM la pipeline HLS non può partire perché il
  DNS della VM risolve tutto in `198.18.0.0/15` (non globale) e la guardia
  SSRF rifiuta ogni URL (403 confermato anche per URL pubblici come
  `samplelib.com`). Sulla macchina di Giuseppe il DNS risolve IP pubblici
  reali, quindi la guardia si comporta normalmente (è lo stesso artefatto
  già noto dal 2026-12-08: il `198.18.x` è del DNS della VM, non un
  problema della guardia). La guardia stessa è verificata: 403 su
  `/api/proxy` e su `/api/hls/master.m3u8` con URL locali.
- La riproduzione di un **episodio di serie** non è stata verificata
  end-to-end (solo il catalogo serie): il percorso è lo stesso HLS dei
  VOD, ma resta da provare.
- **Il test con la playlist reale di Giuseppe resta da fare da lui** quando
  vuole (URL e credenziali reali mai usati in questo blocco).

---

## Blocco 10 — Cap cache locale

**Data:** 2026-12-09. **Stato:** implementato e verificato, non committato.

**Problema:** la cache locale dei cataloghi non aveva limiti. Con
cataloghi grandi `localStorage` poteva saturarsi e gli errori di quota
venivano inghiottiti in silenzio (`catch {}` vuoti in `cacheCategories`
e `cacheStreams`): la cache smetteva di funzionare senza che l'app se ne
accorgesse e i cataloghi venivano riscaricati ogni volta.

**Modifiche (solo `src/services/storage.ts`, nessun cambio a branding,
testi o layout — è un cambiamento interno allo storage):**
- Nuovi limiti esportati per i test: `CACHE_MAX_ENTRIES = 200` voci e
  `CACHE_MAX_BYTES = 3 MB` stimati. localStorage su Web è tipicamente
  ~5 MB per origine (e anche AsyncStorage nativo è limitato): 3 MB
  lasciano ~2 MB di margine per account, preferiti e cronologia. Il
  limite in voci copre 1-2 account di provider grandi (decine di
  categorie per tipo + chiavi `'all'`); il limite in byte è quello che
  conta davvero e scatta per primo.
- Il cap riguarda SOLO le chiavi di cache dei cataloghi (`iptv_v2_cat_*`,
  `iptv_v2_str_*`): account, preferiti, cronologia e new-content non
  vengono mai toccati dall'eviction.
- `writeCacheEntry` (nuovo, usato da `cacheCategories`/`cacheStreams`):
  prima di scrivere fa rispettare i limiti (`enforceCacheLimits`), poi
  scrive. Se la scrittura fallisce per quota, libera le voci di cache
  più vecchie (`evictOldestForQuota`, fino a liberare quanto serve alla
  nuova voce) e riprova una sola volta; se fallisce ancora, registra un
  `console.warn` visibile e continua a funzionare senza cache
  persistente (la cache in memoria resta valida per la sessione).
  Errori non di quota → warning in console (prima erano silenziati).
  La scrittura non lancia mai: la cache è un'ottimizzazione, non un
  requisito per l'app.
- `enforceCacheLimits`: rimuove per prime le voci scadute (TTL: 24 h
  categorie, 6 h stream — peso morto, i getter le ignorano già), poi le
  più vecchie (LRU per timestamp) finché non si rientra nei limiti,
  contando la voce in arrivo. Una singola voce più grande del budget
  viene comunque scritta (eviction di tutto il resto): è il catalogo
  appena richiesto e ha la precedenza.
- Anche la cache in memoria (`memoryCache`) ora ha un cap
  (`memoryCacheSet`, max 200 voci, scarta le più vecchie): rileggere da
  AsyncStorage resta possibile, quindi al massimo si perde
  un'ottimizzazione, non dei dati.

**Test / verifiche:**
- `npm test`: 8 file, **95/95 test verdi** (90 preesistenti + 5 nuovi in
  `src/services/storage.test.ts`, sezione "cap cache locale"):
  eviction al superamento del cap di voci (la più vecchia va, le altre
  restano, dati utente intatti, cache leggibile dopo eviction); eviction
  al superamento del cap di byte (totale sotto i 3 MB); voci scadute
  rimosse per prime anche sotto i limiti; quota piena simulata
  (AsyncStorage mockato che lancia `QuotaExceededError`) → eviction +
  riprova riuscita senza warning; quota persistente → warning visibile,
  nessun crash, voce recente leggibile da AsyncStorage e voce nuova
  leggibile dalla cache in memoria.
- `npx tsc --noEmit`: pulito.
- Expo Web export (`npx expo export --platform web`): OK.

**Limiti noti:**
- La stima dei byte è la lunghezza delle stringhe JSON in storage
  (caratteri UTF-16 ≈ byte per i contenuti ASCII dei cataloghi): è una
  stima, non una misura esatta del quota del browser.
- `enforceCacheLimits` legge tutte le voci di cache (`getAllKeys` +
  `multiGet`) a ogni scrittura: le scritture avvengono solo sui
  caricamenti dei cataloghi (ritmo utente), non in un percorso caldo.
- Se una singola voce di cache supera da sola il quota del browser,
  nessuna eviction può farla entrare: la scrittura fallisce, viene
  registrato il warning e l'app continua con la cache in memoria.
- I dati utente (account, preferiti, cronologia) non hanno un cap e non
  sono toccati da questo blocco: la cronologia è già limitata a 50 voci
  (`saveWatchProgress`), i preferiti crescono solo con le azioni
  dell'utente.

---

## Chiusura della Fase 2

**Data:** 2026-12-09. **Stato: COMPLETA** — tutti e 10 i blocchi
implementati e verificati (Blocchi 1-10, vedi sopra).

**Criterio di completamento rispettato** (roadmap): frontend funzionante,
build verificata, navigazione e login testati.
- Build Expo Web verificata a ogni blocco (export OK) e TypeScript pulito
  (`npx tsc --noEmit`) a ogni blocco.
- Login Xtream testato live da Giuseppe (2026-12-08) e login M3U testato
  live in questa fase con playlist di prova (Blocco 9: desktop 47/47,
  telefono 15/15, tablet 15/15 asserzioni headless).
- Suite test frontend: 95 test Vitest verdi in 8 file (`npm test`),
  più verifiche headless per ogni blocco.
- Requisito obbligatorio rispettato: senza account IPTV configurato la
  Web App mostra immediatamente la schermata di login (Blocco 1: modale
  non chiudibile + boot gate).

**Attività della Fase 2, tutte verificate:** build Expo Web, TypeScript,
navigazione (routing hash), login Xtream/M3U, gestione account IPTV,
persistenza locale, cataloghi Live/VOD/Serie, ricerca (catalogo live
completo), guida TV/EPG (solo EPG reale, guida inventata rimossa),
preferiti, cronologia, cache (con cap), comunicazione backend (retry +
health check), gestione errori, responsive, compatibilità
desktop/smartphone/tablet.

**Cosa resta fuori dalla Fase 2 (non è lavoro di questa fase):**
- **Decisione aperta — password in chiaro:** le password IPTV sono
  salvate in chiaro in AsyncStorage/localStorage (intero `Account`
  incluso `password` come JSON). Sul Web non esiste storage sicuro:
  opzioni = password solo-sessione (richiesta a ogni avvio) o accettare
  il rischio documentato. Decisione di Giuseppe, non implementare senza
  di lui.
- **Test con la playlist reale di Giuseppe:** il Blocco 9 ha usato una
  playlist di prova generata; la prova con la sua playlist vera resta
  per lui quando vuole (URL e credenziali reali mai usati).
- **Riproduzione di un episodio di serie end-to-end:** verificato solo
  il catalogo serie (Blocco 9); il percorso è lo stesso HLS dei VOD,
  ma resta da provare.
- **Player nativo (Android/iOS):** fuori ambito di questa chat/fase —
  il player usa `<video>`/MSE solo Web; `expo-av` è installata ma il
  player nativo non è implementato (già noto dall'audit).
- **`.env.example` frontend con `localhost:8080`:** il default
  (`EXPO_PUBLIC_API_URL=http://localhost:8080`, con fallback identico in
  `src/config/runtime.ts`) è ancora quello di sviluppo: una build di
  produzione dimenticata con il default non raggiungerebbe il backend.
  Da allineare (configurazione ambiente, Fase 7).
- **Nota cosmetica pre-esistente:** nella modale EPG la X di chiusura si
  sovrappone al pulsante "Guarda Ora" (segnalata nel Blocco 6, non
  corretta qui).
- **Limite noto dalla Home:** un errore di caricamento cataloghi resta
  invisibile nella tab Home (`loadHomeCatalog` inghiotte gli errori;
  segnalato nel Blocco 2).
