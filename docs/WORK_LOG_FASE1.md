# Streamix — Registro di lavoro Fase 1, Blocco 1

Branch: `work/fase1-backend-hardening` (da `main` @ `80b75cc`)
Data: 2026-12-08
Stato: **pronto per il collaudo utente — NON pubblicato, nessun commit/push/merge/deploy**

## Obiettivo
Consolidare il backend (Fase 1): chiudere la falla SSRF via redirect del
proxy, validare `track_index` dei sottotitoli, correggere gli header
HTTP `Content-Length` mancanti e limitare la cache API in memoria.
Nessuna modifica al frontend, nessuna modifica architetturale, nessuna
modifica a Render/Supabase.

## File modificati
- `services/backend/server.py` (+216 / -43 circa)
  - `_fetch_requests_validated()`: il proxy ora segue i redirect
    manualmente (max 5) e rivalida ogni destinazione con
    `_validate_external_http_url()` prima di seguirla. Un redirect
    verso un IP privato/loopback viene rifiutato con 403 e non viene
    mai richiesto.
  - `_urllib_open_validated()` + `_NoRedirectHandler`: stessa
    protezione nel fallback urllib (prima seguiva i redirect
    automaticamente senza rivalidazione).
  - `handle_subtitles()`: `track_index` ora deve essere un intero
    0–99, altrimenti 400 con corpo `WEBVTT` vuoto. Prima il valore
    grezzo finiva direttamente in argv FFmpeg (`-map 0:s:<valore>`).
  - `Content-Length` aggiunto a: `/api/version`, `/manifest.json`,
    `/sw.js`, `/api/proxy` senza `url` (400), `/api/transcode` senza
    `url` (400), errori del fallback proxy (502/504/500),
    `/api/subtitles` in tutti i rami di errore, HLS 503 e 404.
  - `_api_cache_put()`: `API_CACHE` limitata a 500 voci con eviction
    della più vecchia. Prima cresceva senza limiti.
- `services/backend/tests/test_http_endpoints.py` (nuovo, 14 test)
  - Avvia il backend reale e due upstream locali in thread; il
    validatore SSRF è patchato nei test per consentire solo il primo
    upstream, così il secondo simula una destinazione privata.
  - Copre: healthz, version/OPTIONS con Content-Length, proxy senza
    url, proxy verso destinazione privata (403), redirect consentito
    (200), redirect verso altro server locale (403 e **mai richiesto**,
    verificato con contatore di hit), redirect validati a livello di
    helper `requests` e `urllib`, sottotitoli con `track_index`
    non valido (400) e valido (200 WEBVTT), cache limitata, HLS
    sessione mancante (503 con Content-Length).
- Backup pre-modifica (fuori dal repo, non tracciato):
  `~/workspace/Streamix-backups/server.py.80b75cc.bak`

## Test eseguiti
- `python3 -m py_compile services/backend/server.py` — OK
- `python3 -m unittest discover -s services/backend/tests -v` —
  **24/24 superati in ~1,4 s** (10 test HLS di concorrenza esistenti
  + 14 nuovi test HTTP). `pytest` non è installato, si usa `unittest`.
- Smoke test live (backend su porta effimera 18081, poi terminato):
  `/healthz` 200, `/api/version` 200 con `Content-Length: 537`,
  `/api/proxy` senza url 400 con `Content-Length: 35`,
  `/api/subtitles?track_index=abc` 400 con `Content-Length: 8`,
  `/api/hls/doesnotexist/index.m3u8` 503 con `Content-Length: 40`.

## Cosa NON è stato fatto (limiti noti, da blocchi successivi)
- CORS `Access-Control-Allow-Origin: *` negli handler dati: non
  toccato in questo blocco (cambiare l'allowlist può rompere la
  riproduzione su iOS/Safari; va valutato con collaudo dedicato).
- Ritrascodifica video HLS sempre attiva: non toccata (serve
  benchmark prima di riattivare `-c:v copy`).
- Rate limiting / limiti globali di sessioni e thread: non ancora
  implementati.
- DNS rebinding (TOCTOU tra validazione e connessione): mitigato
  solo per i redirect; la validazione pre-connessione resta
  best-effort, come prima.
- TLS non verificato (`verify=False`): scelta esistente per server
  IPTV con certificati non validi, non modificata.

## Preview locale — come provare (Windows, cartella dell'utente)
Il branch non è stato pubblicato su GitHub, per la regola del
test-prima-del-push. Per provare si applica la patch allegata:

```bat
cd C:\Users\admin\Desktop\Streamix
git status
git checkout main
git apply streamix-fase1-backend.patch
git diff --stat
```

Avvio backend (da `C:\Users\admin\Desktop\Streamix`):

```bat
cd services\backend
python server.py
```

Il backend ascolta su `http://localhost:8080`.
Verifiche rapide (browser o PowerShell):

- `http://localhost:8080/healthz` → `{"service":"streamix-backend","status":"ok"}`
- `http://localhost:8080/api/version` → JSON versione 2.7.0
- `http://localhost:8080/api/proxy` → 400 `{"error": "Parametro url mancante"}`
- `http://localhost:8080/api/subtitles?url=http%3A%2F%2Fexample.com%2Fv.mp4&track_index=abc` → 400, corpo `WEBVTT`

Poi avviare il frontend come da `README.md` (in un secondo terminale,
da `apps\frontend`: `npm ci` se necessario, poi `npx expo start --web`)
e verificare login Xtream/M3U e riproduzione Live/VOD come prima:
questo blocco non deve cambiare il comportamento visibile, tranne i
casi di errore sopra.

Per tornare indietro: `git checkout -- services/backend/server.py`
e cancellare `services/backend/tests/test_http_endpoints.py`,
oppure `git apply -R streamix-fase1-backend.patch`.

## Prossimo blocco proposto
Fase 1 (backend): rate limiting e limiti globali sessioni/thread, poi
valutazione benchmark per la ritrascodifica HLS. In parallelo, su
decisione utente: EPG onesto (rimuovere i programmi fittizi) e player
nativo (scelta `expo-video` vs `expo-av` da confermare).

---

## Blocco 2 — Fallback live per codec non riproducibili dal browser (2026-12-08)

### Problema
Collaudo utente su Windows (Web, Firefox): alcuni canali live mostravano
"Errore di Riproduzione / Errore durante la lettura del flusso MPEG-TS",
mentre gli stessi canali funzionavano in altre app (VLC). Evidenza dal
browser: console `[MSEController] MediaSource.addSourceBuffer: Can't play type`
+ `mpegts error: MediaError MediaMSEError`; la richiesta proxy scaricava
regolarmente (655 kB) e poi veniva interrotta. Causa: quei canali usano un
codec che il browser non decodifica in MSE (video HEVC/H.265 e/o audio AC3).
Il ripiego verso la transcodifica esisteva già ma scattava solo su MEDIA_INFO
(audio AC3 rilevato) e mai in questo caso, perché l'errore avviene prima
(addSourceBuffer). Inoltre `handle_live_transcode` copiava sempre il video
(`-c:v copy`), quindi non avrebbe comunque risolto un canale HEVC.

### Modifiche
- `apps/frontend/src/components/player/usePlayerCore.ts`
  - Nuovo ref `liveTranscodeFallbackAttemptedRef` (resettato a ogni cambio
    canale e dal pulsante "Riprova").
  - Nell'handler di errore mpegts.js, per i live: prima di mostrare
    l'errore definitivo, un solo tentativo di fallback verso
    `XtreamAPI.getLiveTranscodeUrl(targetUrl)` (transcodifica server).
    Il vecchio tentativo `.ts` → `.m3u8` resta come secondo ripiego.
  - Nel `catch` sincrono di creazione del player mpegts.js: per i live
    passa alla transcodifica invece di cadere nel percorso HTML5 diretto.
  - Il percorso MEDIA_INFO/AC3 esistente imposta ora anche il nuovo flag,
    per non riprovare due volte la stessa transcodifica.
  - Se fallisce anche la transcodifica, il messaggio di errore lo dice
    esplicitamente.
- `services/backend/server.py` — `handle_live_transcode`
  - Prima di avviare FFmpeg, rileva il codec video con
    `HLS_STREAM_MGR.probe_stream`. Se il video è HEVC/VP9/AV1/MPEG-2/VC1
    lo transcodifica in H.264 (`libx264`, preset veryfast, tune zerolatency,
    `format=yuv420p` per il 10-bit); se è H.264 lo copia come prima.
    L'audio resta sempre convertito in AAC. Se il probe fallisce, resta il
    comportamento precedente (copia video), così un intoppo del probe non
    rompe i canali che funzionavano.

### Test
- `python3 -m py_compile services/backend/server.py`: OK.
- `npx tsc --noEmit` (frontend): OK, nessun errore (verifica 2026-12-08).
- Transcodifica live con flussi di test generati via FFmpeg
  (H.264+AAC, HEVC+AAC, H.264+AC3) via `/api/live_transcode`, con verifica
  dei codec in uscita via FFprobe: OK, tutti HTTP 200, uscita sempre
  video H.264 + audio AAC (copia per H.264, transcodifica per HEVC,
  audio AC3→AAC). Nota: i flussi di test erano locali, quindi la guardia
  SSRF è stata rilassata solo per loopback in un launcher di test fuori
  dal repo; la logica di probe/transcodifica testata è il codice del
  branch non modificato.
- Test backend esistenti (24): OK, 24/24 (verifica 2026-12-08).
- Export Expo Web: OK; login renderizzata in Chromium headless.
- Collaudo utente su Windows con i canali che davano errore: OK 2026-12-08
  ~19:11 CET — Giuseppe conferma che il canale che prima non si apriva ora
  funziona con la patch v2 (Blocco 1 + Blocco 2). Richiede FFmpeg installato
  sul computer dell'utente (senza FFmpeg il backend risponde 501
  "FFmpeg non disponibile sul server").
- Approvazione utente: 2026-12-08 ~19:11 CET Giuseppe ha approvato tutto il
  lavoro (Blocco 1 + Blocco 2). Commit/push/merge/deploy restano da
  autorizzare esplicitamente: l'approvazione del collaudo non è
  un'autorizzazione a pubblicare.

### Limiti
- Il fallback aggiunge qualche secondo di avvio sul canale (probe FFmpeg +
  avvio transcodifica) solo per i canali che altrimenti non partirebbero.
- La transcodifica video H.264 via libx264 usa CPU; nessun benchmark fatto.
- Non verificato con un flusso HEVC reale del fornitore (solo con flussi
  di test generati localmente).

---

## Blocco 3 — CORS: origine validata invece di `*` (2026-12-08)

### Problema
Molti handler del backend inviavano direttamente
`Access-Control-Allow-Origin: *` (27 occorrenze: proxy, transcode,
live_transcode, HLS master/media/segmenti, sottotitoli, HEAD, service
worker, errori). Un sito qualsiasi poteva così leggere le risposte del
proxy e dei media. `end_cors_headers` faceva già la cosa giusta
(rimanda l'Origin solo se in `ALLOWED_ORIGINS`), ma gli handler dati
non lo usavano.

### Modifiche
- `services/backend/server.py`
  - Nuovo helper `_send_allow_origin()`: invia
    `Access-Control-Allow-Origin` con l'Origin della richiesta solo se
    è in `ALLOWED_ORIGINS`, altrimenti non invia nulla. Le 27
    occorrenze di `*` negli handler dati sono state sostituite con
    questo helper. Richieste senza header Origin (player nativi, curl)
    continuano a funzionare, senza header ACAO.
  - Override `send_header` indurito (difesa in profondità): un
    eventuale `*` futuro viene rimandato come Origin solo se
    consentito, altrimenti l'header viene omesso del tutto.
  - Nessuna modifica ad `ALLOWED_ORIGINS` né ai controlli esistenti:
    `do_GET`/`do_HEAD`/`do_OPTIONS` già rifiutano con 403 le Origin
    non consentite all'ingresso, e tutti gli handler dati sono
    raggiungibili solo da lì, quindi non servivano controlli aggiuntivi.
- `services/backend/tests/test_http_endpoints.py`
  - 8 nuovi test CORS: Origin consentita rimandata (mai `*`) su
    `/api/version`, `/api/proxy` (400 e successo), OPTIONS, HEAD HLS,
    errore sottotitoli; Origin non consentita → 403 senza header ACAO;
    richiesta senza Origin → funziona e non ha header ACAO.

### Test
- `python3 -m py_compile services/backend/server.py`: OK.
- `python3 -m unittest discover -s services/backend/tests -v`: OK,
  32/32 (24 preesistenti + 8 nuovi CORS).
- Smoke test live con curl su porta effimera: Origin consentita →
  200/400 con ACAO uguale all'Origin; Origin non consentita → 403
  senza ACAO; senza Origin → 200/400 senza ACAO; OPTIONS e HEAD HLS
  coerenti. Nessun `*` come ACAO in nessuna risposta.

### Limiti
- `Access-Control-Allow-Headers: *` in `end_cors_headers` e in alcuni
  handler è rimasto invariato: riguarda gli header ammessi, non
  l'origine, ed è lo standard per richieste senza credenziali.
- La lista `ALLOWED_ORIGINS` resta quella configurata via ambiente
  (default: localhost:8081, localhost:19006, 127.0.0.1:8081): in
  produzione va impostata con l'origine reale del frontend.

## Blocco 4 — Verifica TLS riattivata (2026-12-08)

### Problema
Il backend disabilitava la verifica TLS in ogni richiesta HTTPS in
uscita (`verify=False` in `services/backend/server.py` righe 112 e 134
e contesto SSL non verificato per il fallback urllib): il proxy
accettava qualsiasi certificato, anche falso o scaduto, esponendosi a
man-in-the-middle quando scarica playlist, segmenti e API dai provider
IPTV.

### Modifiche
- `services/backend/server.py`
  - Nuovo flag `INSECURE_TLS`, letto da `STREAMIX_INSECURE_TLS`
    (valori veri: `1`, `true`, `yes`, `on`; default sicuro: verifica
    attiva).
  - Nuovo helper `_build_tls_context(insecure)`: di default
    `ssl.create_default_context()` (verifica + hostname); contesto
    non verificato solo con l'opt-out esplicito. Il contesto è usato
    da `NO_PROXY_OPENER` e `_NO_REDIRECT_OPENER` (fallback urllib).
  - `_fetch_requests_validated` ora passa `verify=_tls_verify()` (True
    di default) invece di `verify=False` in entrambe le chiamate.
  - `urllib3.disable_warnings(InsecureRequestWarning)` ora avviene
    solo quando l'opt-out è attivo; di default il warning resta
    visibile.
  - Warning ben visibile quando l'opt-out è attivo: all'import del
    modulo (stderr, con flush), nel banner di `run_server()` e a ogni
    uso in `_fetch_requests_validated` e `_urllib_open_validated`.
  - `SSL_UNVERIFIED_CTX` rimosso; nessun `verify=False` rimasto nel
    file (l'unico `_create_unverified_context()` è dentro
    `_build_tls_context`, dietro il flag).
- `services/backend/.env.example`: documentata
  `STREAMIX_INSECURE_TLS` (commentata: default sicuro).
- `services/backend/tests/test_http_endpoints.py`
  - 8 nuovi test TLS: parsing del flag, `_tls_verify()` di default,
    `verify=True` passato al client di default e `verify=False` con
    opt-out, contesto verificato di default e non verificato solo con
    opt-out, `SSL_CONTEXT` di default verificato, opener urllib che
    usano il contesto verificato.

### Opt-out
`STREAMIX_INSECURE_TLS=1` disabilita la verifica dei certificati per
le richieste in uscita del proxy. Da usare solo con provider di cui ci
si fida e con certificati rotti/autofirmati; mai in produzione senza
valutazione del rischio. Il default (variabile assente) resta sicuro.

### Test
- `python3 -m py_compile services/backend/server.py`: OK.
- `python3 -m unittest discover -s services/backend/tests -v`: OK,
  40/40 (32 preesistenti + 8 nuovi TLS).
- Smoke test live con curl su porta effimera: `/api/version` → 200,
  `/api/proxy` senza url → 400; nessun warning TLS all'avvio di
  default. Con `STREAMIX_INSECURE_TLS=1`: warning visibile
  all'import e nel banner di avvio, `/api/version` → 200,
  `/api/proxy` senza url → 400.
- Warning per-uso verificato direttamente: una chiamata a
  `_fetch_requests_validated` con opt-out attivo emette il warning.

### Limiti
- FFmpeg/FFprobe (sottoprocessi per transcode e probe) verificano i
  certificati con i loro default e non sono toccati da questo blocco.
- Il contesto TLS degli opener urllib è fissato all'import: cambiare
  `STREAMIX_INSECURE_TLS` richiede il riavvio del backend (come per
  le altre variabili d'ambiente lette all'avvio).

## Blocco 5 — HLS senza ritrascodifica quando non serve (2026-12-08)

### Problema
Nel gestore HLS (`HLSStreamManager._ensure_background_worker` in
`services/backend/server.py`) `need_video_transcode = True` era
hardcoded: ogni flusso HLS veniva sempre ritrascodificato in video
(h264_nvenc o libx264, con scaling forzato a 1920x1080 e bitrate fissi),
anche quando la sorgente era già H.264 e bastava copiare il video.
Spreco di CPU e peggioramento di qualità e latenza. La chiave di
variante (`_get_variant_key`) prevedeva già una modalità `copy`, ma il
worker la ignorava.

### Modifiche
- `services/backend/server.py`
  - Nuovo helper `HLSStreamManager._needs_video_transcode(sess)`: la
    copia è usata SOLO quando il probe ha identificato positivamente
    video H.264 (`h264`/`avc`) in `yuv420p` 8-bit e non è attivo
    `force_h264`. Tutto il resto mantiene il comportamento precedente
    (transcodifica): codec sconosciuto (probe fallito o ffprobe
    assente), codec non-H.264, pixel format 10-bit/4:2:2/4:4:4,
    `is_hevc` attivo, `force_h264` esplicito. Un problema di probe non
    rompe mai flussi che oggi funzionano.
  - `_ensure_background_worker`: `need_video_transcode` ora viene dal
    helper invece di `True`. In modalità copy il comando ffmpeg usa
    `-c:v copy` e salta scaling, `pix_fmt`, preset, bitrate video e
    keyframe forcing; l'audio continua a essere convertito in AAC
    come prima (`-c:a aac -b:a 192k -ac 2 -ar 48000`).
  - `_get_variant_key`: la modalità (`h264`/`copy`) ora usa lo stesso
    helper del worker, così chiave di variante e comando ffmpeg non
    possono divergere; stessa sorgente -> stessa decisione. Le sessioni
    sono effimere (nuovo `sid` a ogni master.m3u8, directory temporanee
    rimosse alla chiusura), quindi non esistono segmenti vecchi da
    invalidare.
  - `get_vod_master_m3u8`: la playlist master dichiara la risoluzione
    della sorgente (da `video_info`) quando il video viene copiato;
    resta `1920x1080` quando viene ritrascodificato (lo scaler porta
    lì) o quando la risoluzione non è nota.
- `services/backend/tests/test_http_endpoints.py`
  - Nuova classe `HlsVideoCopyTests` (7 test): tabella di decisione di
    `_needs_video_transcode` (13 casi); comando ffmpeg catturato con
    `Popen` mockato — sorgente H.264 -> `-c:v copy`, nessuno scaler/
    preset/bitrate video, audio sempre AAC, master con
    `RESOLUTION=640x360`; sorgente HEVC -> `libx264` con scaler
    `1920:1080`; codec sconosciuto, H.264 10-bit e `force_h264` su
    sorgente H.264 -> transcodifica; chiave di variante coerente con
    la decisione del worker.

### Test
- `python3 -m py_compile services/backend/server.py`: OK.
- `python3 -m unittest discover -s services/backend/tests -v`: OK,
  47/47 (40 preesistenti + 7 nuovi HLS).
- Smoke test live con flussi generati reali (H.264 640x360 e HEVC
  640x360, 12 s, AAC, serviti via HTTP locale con supporto Range):
  `/api/version` -> 200; `/api/hls/master.m3u8` senza url -> 404;
  sorgente H.264 -> segmento `seg_0000.m4s` 640x360 h264 (copy,
  riga di comando del worker verificata dal vivo: `-c:v copy`),
  master con `RESOLUTION=640x360`; sorgente HEVC -> segmento
  1920x1080 h264 (riga di comando verificata dal vivo:
  `-c:v libx264`), master con `RESOLUTION=1920x1080`.

### Limiti
- In modalità copy i keyframe sono quelli della sorgente: se una
  sorgente H.264 ha keyframe molto radi (GOP lungo), i segmenti da 6 s
  possono non iniziare tutti su un keyframe. Le sorgenti IPTV hanno in
  genere GOP di 2-4 s; in caso di problemi si può forzare la
  transcodifica con `force_h264=1` / `h264=1` sulla master.m3u8.
- La stringa `codecs="avc1.640028,mp4a.40.2"` della playlist master
  resta un'approssimazione (profilo High level 4.0) anche per video
  copiati con profilo diverso; i player la tollerano, come già oggi.
- Il probe aggiunge fino a ~8 s (timeout ffprobe) alla prima richiesta
  della master.m3u8 quando il flusso è lento, come già prima di
  questo blocco (il probe esisteva già per durata/codec/tracce).

## Blocco 6 — Rate limiting (2026-12-08)

### Problema
Il backend (`http.server` stdlib) non aveva alcun rate limiting: un
singolo client poteva tempestare proxy, HLS, transcode e API senza
limiti (DoS, abuso del proxy aperto, consumo di CPU FFmpeg).

### Modifiche
- `services/backend/server.py`
  - Nuova classe `_RateLimiter`: finestra scorrevole per IP e per
    categoria, solo stdlib (`collections.deque` + `threading.Lock`,
    orologio monotono). Richiesta ammessa se meno di `limit` timestamp
    nella finestra; altrimenti 429 con `Retry-After` (secondi finché
    la richiesta più vecchia esce dalla finestra) e body JSON
    `{"error": "Troppe richieste", "detail": ..., "retry_after": N}`.
  - Categorie: `stream` (proxy + HLS, i più usati in riproduzione),
    `compute` (transcode, live_transcode, media_info, subtitles — i
    più costosi: FFmpeg/probe), `default` (tutto il resto).
    Esenti: preflight OPTIONS, `/`, `/healthz`, `/api/version`.
  - Limiti di default (per IP, per finestra di 60 s): stream 300,
    compute 60, default 600. Generosi di proposito: un singolo utente
    che cambia canale o guarda HLS (un segmento ogni ~6 s) resta
    molto al di sotto; il limite frena solo abusi e burst anomali.
  - IP client: di default l'IP di connessione TCP. `X-Forwarded-For`
    viene considerato SOLO con `STREAMIX_TRUST_PROXY=1`, cioè quando
    il backend è direttamente dietro un reverse proxy fidato (es.
    Render) che riscrive l'header; altrimenti chiunque potrebbe
    falsificare il proprio IP (o far bloccare altri). Il primo
    elemento dell'header viene accettato solo se è un IP valido.
  - Memoria limitata: i bucket inattivi vengono potati a ogni accesso
    e, quando i bucket tracciati superano `STREAMIX_RATE_LIMIT_MAX_CLIENTS`
    (default 10000), vengono eliminati prima quelli scaduti e poi il
    meno recentemente attivo. Ogni bucket contiene al massimo `limit`
    timestamp.
  - Configurazione via ambiente: `STREAMIX_RATE_LIMIT_ENABLED`
    (default 1), `STREAMIX_RATE_LIMIT_WINDOW` (60),
    `STREAMIX_RATE_LIMIT_STREAM` (300), `STREAMIX_RATE_LIMIT_COMPUTE`
    (60), `STREAMIX_RATE_LIMIT_DEFAULT` (600),
    `STREAMIX_RATE_LIMIT_MAX_CLIENTS` (10000), `STREAMIX_TRUST_PROXY`
    (default 0). Valori non numerici o <= 0 tornano al default, così
    un refuso non disattiva il limite né blocca tutto. Il banner di
    avvio stampa limiti e stato (o l'avviso se disattivato).
  - Il controllo avviene in `do_GET`/`do_HEAD` dopo il controllo
    Origin (un 403 per Origin non consentita non consuma budget) e
    prima del routing; le richieste senza Origin (player nativi, curl)
    sono limitate allo stesso modo, per IP.
- `services/backend/.env.example`: tutte le variabili documentate.
- `services/backend/tests/test_http_endpoints.py`
  - Nuova classe `RateLimitTests` (11 test): parsing delle variabili
    (fallback su valori invalidi), risoluzione IP (peer di default,
    XFF solo con trust), tabella delle categorie, burst oltre soglia
    -> 429 con `Retry-After` e body JSON, sotto soglia -> 200/400,
    azzeramento dopo la finestra (finestra di 2 s in test), esenzione
    di `/healthz` e `/api/version`, indipendenza dei bucket per
    categoria, eviction con cap sui client tracciati.
  - `HttpEndpointTests.setUp` ora azzera anche il limiter, così ogni
    test parte con contatori puliti.

### Test
- `python3 -m py_compile services/backend/server.py`: OK.
- `python3 -m unittest discover -s services/backend/tests -v`: OK,
  58/58 (47 preesistenti + 11 nuovi).
- Smoke test live con curl (porta effimera 43901, limiti ridotti
  `STREAMIX_RATE_LIMIT_STREAM=5`, finestra 60 s per osservare il
  limite): burst di 7 GET `/api/proxy` -> 400, 400, 400, 400, 400,
  429, 429; la risposta 429 ha `Retry-After: 60` e body JSON
  `{"error": "Troppe richieste", ..., "retry_after": 60}`;
  `/api/version` e `/healthz` (esenti) -> 200 anche a limite
  esaurito. Banner di avvio: `Rate limiting: stream 5/60s, compute
  60/60s, default 600/60s per IP`. Con limiti di default (porta
  43903): banner `stream 300/60s, compute 60/60s, default 600/60s`,
  `/api/version` -> 200, `/api/proxy` -> 400.

### Limiti
- Il limiter è in-memory per processo: con più istanze del backend
  (scaling orizzontale) ogni istanza ha i propri contatori; non è un
  limite globale distribuito.
- Dietro un proxy/NAT condiviso molti utenti reali condividono lo
  stesso IP visto dal backend: con `STREAMIX_TRUST_PROXY=1` va usato
  solo se il proxy riscrive davvero `X-Forwarded-For` con l'IP del
  client, altrimenti il limite si applica all'IP del proxy per tutti.
- Un attaccante che ruota IP (botnet) non è fermato da un limiter
  per-IP: serve in più un limite globale o un WAF a monte.
