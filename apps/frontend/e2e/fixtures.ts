// Fixture condivisa: registra errori console, pageerror, richieste
// fallite e chiamate a *.supabase.co per ogni test, e offre l'asserzione
// esplicita di rete pulita. Niente API Chromium-only (niente CDP).
import { test as base, expect, type Page } from '@playwright/test';

export type NetworkLog = {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  supabaseRequests: string[];
};

export async function attachNetworkLog(page: Page): Promise<NetworkLog> {
  const log: NetworkLog = { consoleErrors: [], pageErrors: [], failedRequests: [], supabaseRequests: [] };
  page.on('console', (msg) => {
    if (msg.type() === 'error') log.consoleErrors.push(msg.text().slice(0, 300));
  });
  page.on('pageerror', (err) => log.pageErrors.push(String(err).slice(0, 300)));
  page.on('request', (req) => {
    if (req.url().includes('supabase.co')) log.supabaseRequests.push(`${req.method()} ${req.url()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('favicon')) {
      log.failedRequests.push(`${res.status()} ${res.url()}`);
    }
  });
  return log;
}

/** Rete pulita: zero errori console, zero pageerror, zero richieste fallite.
 *  `allowConsolePatterns`: messaggi console.error noti e tollerati (da
 *  usare solo con commento che spiega perché, mai per nascondere un bug). */
export function expectCleanNetwork(
  log: NetworkLog,
  opts: { allowSupabase?: boolean; allowConsolePatterns?: RegExp[] } = {},
) {
  expect(log.pageErrors, `pageerror: ${log.pageErrors.join(' | ')}`).toEqual([]);
  const consoleErrors = log.consoleErrors.filter(
    (m) => !(opts.allowConsolePatterns || []).some((re) => re.test(m)),
  );
  expect(consoleErrors, `console.error: ${consoleErrors.join(' | ')}`).toEqual([]);
  expect(log.failedRequests, `richieste fallite: ${log.failedRequests.join(' | ')}`).toEqual([]);
  if (!opts.allowSupabase) {
    expect(log.supabaseRequests, `chiamate Supabase inattese: ${log.supabaseRequests.join(' | ')}`).toEqual([]);
  }
}

export const test = base.extend<{ net: NetworkLog }>({
  net: async ({ page }, use) => {
    const log = await attachNetworkLog(page);
    await use(log);
  },
});

export { expect };
