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
| Navigazione | ✅/parziale (no routing URL) |
| Login Xtream | ✅ testato live |
| Login M3U | ✅ nel codice, mai testato live |
| Gestione account IPTV | ✅ |
| Persistenza locale | ✅ |
| Cataloghi Live / VOD / Serie | ✅ |
| Ricerca | ✅/parziale (solo prima categoria all'avvio) |
| Preferiti | ✅ |
| Cronologia | ✅ |
| Cache | ✅/parziale (senza cap) |
| Comunicazione backend | ✅/parziale (no retry / health check) |
| Gestione errori | ⚠️ parziale |
| Responsive | ✅ |
| Compatibilità desktop / smartphone / tablet | ✅ |

## Gap confermati e blocchi proposti (in sequenza)

1. **Login chiudibile → guscio vuoto** (viola il requisito obbligatorio: login
   immediato senza account configurato) → Blocco 1.
2. `detail` degli errori backend scartato nella login → Blocco 2.
3. Nessuna suite test frontend/E2E; nessun ErrorBoundary/boot probe → Blocchi 3-4.
4. Ricerca live parziale (solo prima categoria) → Blocco 5.
5. EPG fittizia non etichettata come tale → Blocco 6.
6. Nessun retry / health check verso il backend → Blocco 7.
7. Nessun routing URL → Blocco 8.
8. Login M3U mai testato live + E2E → Blocco 9.
9. Cache senza cap → Blocco 10.
10. `.env.example` frontend con `localhost:8080` → da allineare.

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
