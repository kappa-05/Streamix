-- Streamix — Fase 4, Blocco 3: schema + RLS
-- Applicazione: da eseguire UNA VOLTA nel SQL editor della dashboard
-- Supabase del progetto Streamix (Project Settings → SQL Editor), dopo
-- aver verificato di essere sul progetto giusto.
-- Questa migration NON è idempotente: va eseguita UNA SOLA VOLTA (usa
-- CREATE TABLE, non CREATE TABLE IF NOT EXISTS, per evitare di
-- nascondere uno schema già esistente e diverso).
--
-- CONFINE DI SICUREZZA (vincolante, deciso con Giuseppe):
-- - In queste tabelle vanno SOLO preferiti e cronologia SANITIZZATI,
--   come definiti dal modello del Blocco 2 (`syncModel.ts`):
--   SyncableFavorite / SyncableHistory.
-- - NON vanno MAI qui: credenziali IPTV (host, username, password),
--   URL M3U completi, `rawItem`, `accountId` locale, `streamId` del
--   provider, cache dei cataloghi, dati temporanei di riproduzione.
--   Non esistono colonne per quei dati: non possono finirci per sbaglio.
-- - La chiave `service_role` NON entra mai nel frontend e non serve
--   qui: le policy sotto danno accesso SOLO all'utente autenticato
--   proprietario delle righe (`auth.uid()`).
-- - L'account Streamix è opzionale: l'app funziona identica in guest
--   (Blocco 1) e queste tabelle restano vuote finché l'utente non crea
--   un account e non attiva la sync (Blocco 8).

-- `gen_random_uuid()` è built-in da Postgres 13; l'estensione è
-- inclusa per robustezza su installazioni che non l'hanno abilitata.
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- profiles: un profilo per utente autenticato.
-- id = auth.uid(): la riga appartiene all'utente, e solo a lui.
-- display_name: nome visualizzato (contenuto del profilo definito al
-- Blocco 7; per ora solo questo campo, nullable finché l'utente non lo
-- imposta).
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.profiles is
  'Profili utente Streamix. id = auth.uid(). Nessun dato IPTV, nessuna credenziale.';

-- ---------------------------------------------------------------------------
-- favorites: preferiti sincronizzati, SANITIZZATI.
-- Corrispondenza con SyncableFavorite (Blocco 2, syncModel.ts):
--   key         -> content_key  (chiave contenuto provider-agnostica)
--   type        -> type         ('live' | 'vod' | 'series')
--   title       -> title
--   updatedAt   -> updated_at   (ATTENZIONE: nel modello TS è epoch in
--                  millisecondi; il mapper del Blocco 8 deve convertirlo
--                  in timestamptz. Vedi note di disallineamento in fondo.)
--   categoryId  -> NESSUNA COLONNA: la categoria resta metadata solo
--                  locale e viene scartata in sync (documentato, Blocco 2).
--   series_name / season / episode: colonne opzionali NON popolate dal
--   modello del Blocco 2 (un preferito porta solo titolo e tipo);
--   esistono per un uso futuro (es. preferito di un singolo episodio)
--   e restano NULL finché il modello non verrà esteso.
-- UNIQUE(user_id, content_key): un preferito per contenuto per utente;
-- la sync fa upsert su questa coppia (Blocco 8).
-- ---------------------------------------------------------------------------
create table public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  content_key text not null check (char_length(content_key) > 0),
  type text not null check (type in ('live', 'vod', 'series')),
  title text not null check (char_length(title) > 0),
  series_name text,
  season integer check (season is null or season >= 0),
  episode integer check (episode is null or episode >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, content_key)
);
comment on table public.favorites is
  'Preferiti sincronizzati (solo campi sicuri). MAI: rawItem, credenziali IPTV, URL M3U, accountId locale, streamId provider.';
create index favorites_user_id_idx on public.favorites (user_id);
create index favorites_content_key_idx on public.favorites (content_key);

-- ---------------------------------------------------------------------------
-- watch_history: posizioni di visione sincronizzate, SANITIZZATE.
-- Corrispondenza con SyncableHistory (Blocco 2, syncModel.ts):
--   key         -> content_key
--   type        -> type         ('vod' | 'series')
--   title       -> title
--   seriesName  -> series_name
--   seasonNum   -> season
--   episodeNum  -> episode
--   currentTime -> "current_time" (secondi; numeric accetta gli interi TS).
--   ATTENZIONE: current_time è parola riservata in Postgres: la colonna
--   va sempre virgolettata ("current_time") in ogni SQL grezzo. La prima
--   applicazione (2026-12-10) è fallita proprio qui (ERROR 42601); il
--   nome è stato mantenuto virgolettato per non cambiare la mappatura.
--   duration    -> duration    (secondi; NULL se ignota)
--   percent     -> percent     (0-100)
--   updatedAt   -> updated_at   (epoch ms nel modello TS: il mapper del
--                  Blocco 8 lo converte in timestamptz; è la chiave del
--                  merge last-write-wins, quindi NON deve essere
--                  sovrascritta dal server — per questo NON c'è nessun
--                  trigger su updated_at in questa migration.)
-- UNIQUE(user_id, content_key): una posizione per contenuto per utente.
-- I live non hanno cronologia (il player salva il progresso solo per
-- VOD/serie): non esistono righe di tipo 'live' qui.
-- ---------------------------------------------------------------------------
create table public.watch_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  content_key text not null check (char_length(content_key) > 0),
  type text not null check (type in ('vod', 'series')),
  title text not null check (char_length(title) > 0),
  series_name text,
  season integer check (season is null or season >= 0),
  episode integer check (episode is null or episode >= 0),
  "current_time" numeric not null default 0 check ("current_time" >= 0),
  duration numeric check (duration is null or duration >= 0),
  percent numeric check (percent is null or (percent >= 0 and percent <= 100)),
  updated_at timestamptz not null default now(),
  unique (user_id, content_key)
);
comment on table public.watch_history is
  'Posizioni di visione sincronizzate (solo campi sicuri). updated_at è la chiave del merge last-write-wins del Blocco 8: viene scritta dal client, mai dal server. MAI: rawItem, credenziali IPTV, URL M3U, poster, accountId locale.';
create index watch_history_user_id_idx on public.watch_history (user_id);
create index watch_history_updated_at_idx on public.watch_history (updated_at);

-- ---------------------------------------------------------------------------
-- Permessi a livello di ruolo (difesa in profondità, oltre alla RLS):
-- solo il ruolo `authenticated` può operare sulle tabelle; il ruolo
-- `anon` non riceve NULLA (nessuna lettura anonima, nemmeno di righe
-- altrui). Le policy RLS qui sotto restringono ulteriormente ogni
-- operazione al solo proprietario delle righe.
-- ---------------------------------------------------------------------------
revoke all on public.profiles from anon, authenticated;
revoke all on public.favorites from anon, authenticated;
revoke all on public.watch_history from anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.favorites to authenticated;
grant select, insert, update, delete on public.watch_history to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security: ATTIVA su tutte e tre le tabelle, policy
-- owner-only. Nessuna policy pubblica, nessun accesso anonimo alle righe:
-- senza JWT valido (ruolo anon) le policy non corrispondono mai e
-- PostgREST restituisce 0 righe / 403.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.favorites enable row level security;
alter table public.watch_history enable row level security;

-- profiles: l'utente vede e modifica solo la riga con id = auth.uid().
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);
create policy "profiles_delete_own"
  on public.profiles for delete
  using (auth.uid() = id);

-- favorites: l'utente opera solo sulle righe con user_id = auth.uid().
create policy "favorites_select_own"
  on public.favorites for select
  using (auth.uid() = user_id);
create policy "favorites_insert_own"
  on public.favorites for insert
  with check (auth.uid() = user_id);
create policy "favorites_update_own"
  on public.favorites for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "favorites_delete_own"
  on public.favorites for delete
  using (auth.uid() = user_id);

-- watch_history: come favorites, solo le proprie righe.
create policy "watch_history_select_own"
  on public.watch_history for select
  using (auth.uid() = user_id);
create policy "watch_history_insert_own"
  on public.watch_history for insert
  with check (auth.uid() = user_id);
create policy "watch_history_update_own"
  on public.watch_history for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "watch_history_delete_own"
  on public.watch_history for delete
  using (auth.uid() = user_id);

-- NOTE DI DISALLINEAMENTO col modello del Blocco 2 (da risolvere al Blocco 8)
-- 1. `updatedAt` (epoch ms in TS) vs `updated_at` (timestamptz in SQL):
--    il mapper del Blocco 8 deve convertire ms -> ISO timestamptz in
--    upload e timestamptz -> ms in download. `updated_at` è la chiave
--    del merge last-write-wins: per questo NON c'è trigger lato server.
-- 2. `categoryId` di SyncableFavorite non ha colonna SQL: resta solo
--    locale e viene scartata in sync. Se in futuro servirà, aggiungere
--    una colonna con una nuova migration (non modificare questa).
-- 3. `series_name` / `season` / `episode` in `favorites` non sono
--    popolati dal modello del Blocco 2: restano NULL finché il modello
--    non verrà esteso (il mapper del Blocco 8 non deve inventarli).
-- 4. `current_time` / `duration` / `percent` sono numeric in SQL e
--    interi in TS: mappatura diretta, nessun arrotondamento implicito.
-- 5. `key` del modello TS si chiama `content_key` in SQL: il mapper
--    del Blocco 8 deve rinominare il campo in entrambe le direzioni.
