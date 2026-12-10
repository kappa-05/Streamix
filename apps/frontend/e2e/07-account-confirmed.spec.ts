// 07 — Account Streamix con utente CONFERMATO: login reale, sezione
// Account completa, preferito guest che sale in cloud, logout pulito.
// Credenziali da variabili d'ambiente (file .env FUORI dal repo, mai
// committato, mai nei report):
//   E2E_STREAMIX_EMAIL, E2E_STREAMIX_PASSWORD
// L'utente va creato da dashboard Supabase con Auto Confirm (mai via
// signup: invierebbe email che rimbalza — regola bounce) ed eliminato
// dopo la verifica (count 0). Senza credenziali lo spec viene saltato,
// così `npm run test:e2e` resta verde anche senza utente.
// Flusso già provato col driver CDP ~/workspace/fase4-b10/cdp-b10.mjs.
import { test, expect } from './fixtures';
import { expectCleanNetwork } from './fixtures';
import { expectBootGate, loginXtream, gotoTab, getLocalFavorites } from './helpers';

const EMAIL = process.env.E2E_STREAMIX_EMAIL || '';
const PASSWORD = process.env.E2E_STREAMIX_PASSWORD || '';
const PROJECT_REF = 'pzfvqrydlfthquqqbbts';
const SUPABASE_URL = `https://${PROJECT_REF}.supabase.co`;

test.describe('account confermato', () => {
  test.skip(!EMAIL || !PASSWORD, 'serve un utente confermato da dashboard (E2E_STREAMIX_EMAIL/PASSWORD)');

  test('login, sezione Account completa, preferito in cloud, logout pulito', async ({ page, net }) => {
    // La chiave Publishable (pubblica per disegno, già nel bundle) serve
    // solo per la verifica PostgREST del preferito in cloud: la si legge
    // dall'header apikey di una richiesta Supabase reale, mai da file.
    const apikeys: string[] = [];
    page.on('request', (req) => {
      const key = req.headers()['apikey'];
      if (key && !apikeys.includes(key)) apikeys.push(key);
    });

    await expectBootGate(page);
    await loginXtream(page);

    // Preferito aggiunto da guest: deve salire in cloud dopo il login.
    await gotoTab(page, 'series', 'Serie Test');
    await page.getByLabel('Aggiungi ai preferiti').first().click();
    await page.waitForTimeout(1500);

    // Login Streamix reale.
    await gotoTab(page, 'settings', 'PERSONALIZZAZIONE');
    await page.getByPlaceholder('es. nome@example.com').fill(EMAIL);
    await page.getByPlaceholder('La tua password').fill(PASSWORD);
    await page.getByText('Accedi', { exact: true }).click();
    await expect(page.getByText(`Account confermato · ${EMAIL}`)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Modifica nome visualizzato')).toBeVisible();
    await expect(page.getByText('Cambia password')).toBeVisible();
    await expect(page.getByText('Elimina account')).toBeVisible();
    await expect(page.getByText('Sincronizzazione').first()).toBeVisible();

    // Il preferito guest è in cloud (PostgREST, con il token di sessione).
    const session = await page.evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
          try {
            const s = JSON.parse(localStorage.getItem(k) || '{}');
            return { accessToken: s.access_token as string, userId: s.user?.id as string };
          } catch {
            return null;
          }
        }
      }
      return null;
    });
    expect(session?.accessToken, 'token di sessione Streamix in localStorage').toBeTruthy();
    expect(apikeys.length, 'chiave Publishable letta da una richiesta Supabase').toBeGreaterThan(0);
    const rows = await expect.poll(
        async () => {
          const res = await fetch(
            `${SUPABASE_URL}/rest/v1/favorites?select=title,content_key&user_id=eq.${session!.userId}`,
            { headers: { apikey: apikeys[0], Authorization: `Bearer ${session!.accessToken}` } },
          );
          if (!res.ok) return [];
          return (await res.json()) as Array<{ title: string; content_key: string }>;
        },
        { timeout: 30_000 },
      )
      .toContainEqual(expect.objectContaining({ title: expect.stringContaining('Serie Test') }));

    // Logout: guest invariato, dati locali intatti, nessuna sync dopo.
    // (Il logout stesso fa 2 chiamate OPTIONS + POST /auth/v1/logout:
    // la baseline va presa DOPO il logout completato — stessa lezione
    // del Blocco 8 Fase 4 e del driver Blocco 10.)
    await page.getByText("Esci dall'account Streamix").click();
    await expect(page.getByText('Non hai un account? Crea account')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(3000);
    const reqsAfterLogout = net.supabaseRequests.length;
    await page.waitForTimeout(3000);
    const favsAfterLogout = await getLocalFavorites(page);
    expect(favsAfterLogout.some((f) => f.title === 'Serie Test'), `preferiti locali dopo logout: ${JSON.stringify(favsAfterLogout)}`).toBe(true);
    expect(
      net.supabaseRequests.length,
      `chiamate Supabase dopo il logout: ${net.supabaseRequests.slice(reqsAfterLogout).join(' | ')}`,
    ).toBe(reqsAfterLogout);
    void rows;
    expectCleanNetwork(net, { allowSupabase: true });
  });
});
