# Limiti noti — Streamix 1.0.0 (RC)

Questa pagina elenca onestamente ciò che l'app **non** fa o che non è
stato verificato. Niente di qui è nascosto nelle note di versione.

## Funzioni assenti (per decisione o per stato)

- **Nessun player nativo iOS/Android.** La web app sul mobile È
  l'app (decisione Fase 6). Su telefono e tablet si usa il browser;
  non esiste un lettore basato su `expo-av` (installato ma mai
  importato).
- **Nessuna app per Smart TV.** L'app è pensata per browser desktop
  e mobile.
- **Nessun account demo.** Per usare l'app serve un account IPTV
  proprio (Xtream Codes o playlist M3U).
- **Guida TV solo con dati reali del provider.** Senza EPG del
  provider la guida mostra "Guida non disponibile". Nessun
  palinsesto viene generato o inventato.
- **Serie M3U senza auto-next.** Con M3U ogni episodio è una serie
  a sé, quindi non c'è il passaggio automatico all'episodio
  successivo (decisione aperta).
- **Sottotitoli non disponibili su live TS e Safari nativo** e,
  dopo un cambio di traccia audio, i sottotitoli tornano solo
  riaprendo il contenuto. Non vengono finti.
- **Cache offline limitata alla shell.** Il service worker mette in
  cache pagina, manifest e icone; la riproduzione richiede la rete
  (contenuti multimediali e API non sono in cache).

## Verifiche non ancora eseguite

- **Safari reale mai provato in VM**: i test usano il motore WebKit
  di Playwright, che è un'approssimazione, non Safari vero. Le prove
  su Safari reale spettano a iPhone/iPad di Giuseppe
  (`docs/TESTING_FASE6.md`).
- **Nessun dispositivo Android fisico**: Android è coperto solo da
  viewport Chromium headless; emulatore impraticabile in VM.
- **Playlist reale di Giuseppe mai provata**: login e riproduzione
  sono stati verificati solo con playlist generate localmente.
- **Click sui link email in casella reale mai provato** (conferma
  account e recupero password): richiede una casella reale di
  Giuseppe e i redirect di produzione definiti.
- **Reinvio conferma, duplicato e password debole** non verificati
  live in interfaccia (bloccati dal limitatore email del piano free
  e dalla regola anti-bounce: mai email di test a indirizzi fittizi).

## Decisioni aperte (di Giuseppe)

- **Password IPTV salvate in chiaro** sul dispositivo
  (AsyncStorage/localStorage, intero account come JSON). Sul Web non
  esiste storage sicuro. Opzioni: password solo-sessione (richiesta
  a ogni avvio) oppure accettare e documentare il rischio. La
  sincronizzazione cloud non risolve il problema: l'account IPTV
  resta locale.
- **SMTP personalizzato per le email di produzione** (il servizio
  email predefinito di Supabase ha segnalato un alto tasso di
  email rimbalzate dopo i test; senza SMTP proprio gli invii
  potrebbero essere limitati).
- **Piano Supabase e piano Render** per la produzione.
- **Deploy della Edge Function `delete-account`**: pronta ma non
  distribuita; senza di essa la cancellazione completa del record
  auth richiede la dashboard (l'app cancella comunque tutti i dati
  cloud dell'utente).
- **Sync per-utente e last-write-wins**: implementati come proposte,
  non confermati esplicitamente. I preferiti di provider diversi si
  mescolano in un'unica lista per utente. Le cancellazioni fatte da
  ospite non si propagano; un dispositivo offline per più di 30 giorni
  dopo una cancellazione può rivedere la riga (tombstone 30 giorni).
- **Backend gratuito che si addormenta**: sul piano Free di
  Render il backend si ferma dopo ~15 minuti senza traffico; la
  prima richiesta lo risveglia con un'attesa di qualche decina di
  secondi.

## Limiti tecnici noti

- **Rate limiting in memoria, per processo**: con più istanze del
  backend i limiti non si sommano (documentato, accettabile per la RC).
- **Dati ospite solo sul dispositivo**: preferiti e cronologia di un
  ospite non hanno backup cloud; se i dati del dispositivo vengono
  cancellati, vanno persi.
- **Dipendenze non fissate con pin esatti** (`requests`, `urllib3` con
  range; FFmpeg da apt senza versione fissata): ogni build prende le
  ultime disponibili. Nessun audit automatizzato (`npm audit` /
  `pip audit`) nel repo.
- **Nessuna CI**: i test girano manualmente in VM; ogni verifica va
  rieseguita e registrata prima di una release.
- **Errore in console su live mp4** (libreria mpegts che prova il
  formato e poi ripiega): solo un log, la riproduzione funziona;
  lasciato di proposito perché ogni fix è peggio del bug
  (vedi `docs/WORK_LOG_FASE6.md`).
