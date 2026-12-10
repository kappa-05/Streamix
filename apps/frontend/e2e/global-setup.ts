// Preflight E2E: verifica che i 4 server di prova siano su prima di
// avviare i test. Non avvia nulla: i server si avviano con
// ~/workspace/fase6-b3/start-servers.sh (o restano quelli dei blocchi
// precedenti). Se una porta manca, il messaggio dice quale server serve.
const CHECKS: Array<[string, string]> = [
  ['backend di test (copia fase3-b9, STREAMIX_TEST_ALLOW_PRIVATE=1)', 'http://127.0.0.1:8080/healthz'],
  ['provider Xtream di prova', 'http://127.0.0.1:18899/player_api.php'],
  ['forward proxy (Chromium headless -> internet)', 'http://127.0.0.1:3129/'],
  ['export web del frontend', 'http://127.0.0.1:8899/'],
];

async function check(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    // Il fwd-proxy risponde 501 a GET (gestisce solo CONNECT): è su.
    return res.status < 500 || url.includes(':3129');
  } catch {
    return false;
  }
}

export default async function globalSetup() {
  const missing: string[] = [];
  for (const [name, url] of CHECKS) {
    const ok = await check(url);
    console.log(`[e2e preflight] ${ok ? 'OK  ' : 'MANCANTE'} ${name} (${url})`);
    if (!ok) missing.push(name);
  }
  if (missing.length > 0) {
    throw new Error(
      `Server di prova non raggiungibili: ${missing.join(', ')}. ` +
        `Avviali con ~/workspace/fase6-b3/start-servers.sh prima di 'npm run test:e2e'.`,
    );
  }
}
