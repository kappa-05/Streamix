// Edge Function: cancellazione completa dell'account Streamix
// (Fase 4, Blocco 7).
//
// STATO: PRONTA MA NON DISTRIBUITA. La distribuzione e la
// configurazione dei secret remoti sono modifiche remote che
// richiedono la decisione di Giuseppe. Finché non è distribuita, il
// client NON la invoca: l'eliminazione lato client (Blocco 7,
// `deleteStreamixAccount` in `streamixAuth.ts`) cancella già tutti i
// dati cloud via RLS e chiude la sessione; resta solo il record
// `auth.users`, cancellabile manualmente dalla dashboard.
//
// Cosa fa: verifica il JWT dell'utente chiamante (header
// Authorization) e poi cancella il record `auth.users` con la Admin
// API. Le righe in `profiles`, `favorites` e `watch_history` vengono
// rimosse in cascata (FK `on delete cascade`, Blocco 3), quindi non
// serve cancellarle qui.
//
// Secret richiesti (da impostare con `supabase secrets set`, MAI in
// repo e MAI nel frontend):
//   SUPABASE_URL                (già nota al progetto)
//   SUPABASE_SERVICE_ROLE_KEY   (chiave Secret del progetto)
// La `service_role` NON esce mai dal server: resta un secret della
// funzione. Il client invoca la funzione con il suo token di
// sessione (`supabase.functions.invoke('delete-account')` invia
// Authorization + apikey in automatico); la funzione usa l'apikey
// della richiesta solo per verificare il JWT, mai per operare.
//
// Deploy (solo dopo l'ok di Giuseppe):
//   supabase functions deploy delete-account
//   supabase secrets set SUPABASE_SERVICE_ROLE_KEY=<secret>
// Dopo il deploy, il client potrà invocarla PRIMA di cancellare i
// dati via RLS (o al posto di quella cancellazione, visto che la
// cascata li rimuove da sé); finché non è distribuita, il pulsante
// "Elimina account" fa solo la parte client e lo dice chiaramente
// nel pannello di conferma.

import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    // Funzione distribuita senza secret: non si può operare.
    return json({ error: "Funzione non configurata" }, 500);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return json({ error: "Non autenticato" }, 401);
  }

  // Verifica del JWT con il client user-facing (apikey della
  // richiesta): `getUser` restituisce l'utente solo se il token è
  // valido e non scaduto. L'errore non rivela dettagli.
  const anonKey = req.headers.get("apikey") ?? "";
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser();
  if (userError || !user) {
    return json({ error: "Non autenticato" }, 401);
  }

  // Cancellazione con la Admin API (service_role, solo lato server).
  // Le righe in profiles/favorites/watch_history vengono rimosse in
  // cascata dalla FK `on delete cascade` (Blocco 3).
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: deleteError } = await adminClient.auth.admin.deleteUser(user.id);
  if (deleteError) {
    return json({ error: "Eliminazione non riuscita" }, 500);
  }
  return json({ ok: true }, 200);
});
