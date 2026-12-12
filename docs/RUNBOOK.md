# Runbook operativo — Streamix 1.0.0 (RC)

Procedure minime per avviare, controllare e ripristinare l'app.
Niente di qui viene eseguito su produzione senza approvazione
esplicita: questo è un documento, non un'automazione.

## Avvio (locale)

```bash
# Backend (porta 8080, o $PORT)
python services/backend/server.py
# Frontend web (sviluppo, porta 8081)
cd apps/frontend && npm run web
# oppure build statica servita dal backend:
cd apps/frontend && npm run build:web
```

## Controlli di salute

| Controllo | Come | Atteso |
| --- | --- | --- |
| Backend in vita | `curl http://localhost:8080/healthz` | `{"service": "streamix-backend", "status": "ok"}` |
| Versione backend | `curl http://localhost:8080/api/version` | `"app": "Streamix", "version": "1.0.0"` |
| Frontend | aprire `http://localhost:8081` (dev) o `:8080` (export) | compare la schermata di login IPTV |
| Log backend | stdout del processo `server.py` | righe di avvio con versione e porta |
| Produzione | https://streamix-lyart.vercel.app e https://streamix-backend-oumt.onrender.com/api/version | schermata di primo avvio; versione 1.0.0 (il backend Free può impiegare qualche decina di secondi a risvegliarsi) |

## Se il backend non risponde

1. Verificare che il processo sia attivo (`ps` / gestione processi).
2. Verificare la porta: il backend ascolta su `PORT` (default 8080).
   Se la porta è occupata, il backend lo segnala all'avvio e non
   si sposta da solo su un'altra porta.
3. Verificare il `.env` del backend: `BACKEND_PUBLIC_URL` deve
   essere l'URL con cui il frontend lo raggiunge.
4. Verificare `ALLOWED_ORIGINS`: se il browser risponde
   `403 "Origin not authorized"`, l'origine del frontend non è
   nella lista. In locale le origini sono quelle di
   `services/backend/.env.example`; in produzione è
   `https://streamix-lyart.vercel.app` (dashboard Render).
5. Riavviare il processo. Il backend è stateless: non c'è niente
   da salvare prima del riavvio (cache in memoria e segmenti HLS
   temporanei si ricostruiscono).

## Se il frontend non si apre

1. Verificare che `EXPO_PUBLIC_API_URL` punti al backend giusto:
   è incorporato nel bundle all'export, quindi cambiarlo richiede
   una nuova build (`npm run build:web`), non un riavvio.
2. Verificare che l'export non sia vecchio: riesportare e
   ricaricare con cache svuotata.
3. Se la pagina resta nera, il probe di avvio in `public/index.html`
   mostra "L'app non si è avviata" con il pulsante Ricarica.

## Se Supabase non risponde

- L'app resta utilizzabile come ospite: il player IPTV non dipende
  dall'account Streamix. Login, registrazione e sincronizzazione
  sono le sole funzioni ferme.
- Verificare la configurazione nel `.env` del frontend
  (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`):
  senza, l'app resta in modalità ospite senza errori.
- Mai mettere la chiave `service_role` / Secret nel frontend:
  resta solo lato server (Edge Function `delete-account`, non
  distribuita).

## Rollback (tornare alla versione precedente)

Il rollback è un'operazione git + redeploy, non un pulsante:

1. Individuare il commit precedente e funzionante
   (`git log --oneline`, i tag di release arrivano con il Blocco 6).
2. Backend: tornare al commit, ricostruire l'immagine Docker e
   riavviare il servizio. Verificare `/healthz` e `/api/version`.
3. Frontend: tornare al commit, riesportare (`npm run build:web`)
   e ripubblicare la cartella `dist`. Verificare che l'app si apra
   e il login funzioni.
4. Dati cloud (Supabase): il rollback del codice non tocca i dati.
   Le righe di preferiti/cronologia restano; se una migrazione di
   schema dovesse mai cambiare le tabelle, il rollback dello schema
   va preparato prima del deploy (al momento lo schema è quello
   della migrazione `0001_fase4_schema.sql` e non è cambiato dalla
   Fase 4).
5. Dopo il rollback: rieseguire i controlli di salute qui sopra e
   annotare l'esito nel registro di lavoro.

## Dove sono i log

- Backend: stdout/stderr del processo `server.py` (in locale, il
  terminale; in produzione, i log del servizio Render
  `streamix-backend`).
- Frontend in produzione: log di build/deploy del progetto
  Vercel `streamix`.
- Frontend: console del browser (errori di rete e di player) e
  DevTools di Expo in sviluppo.
- Test E2E: `apps/frontend/test-results/` e `e2e/results.json`.
