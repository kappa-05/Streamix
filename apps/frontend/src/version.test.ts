// La versione è una sola, ovunque (Fase 7, Blocco 1).
// Fonte unica: services/backend/VERSION (sta lì perché è l'unico file
// che raggiunge l'immagine Docker). app.json e package.json devono
// coincidere con quel file: questo test lo impone.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

function readVersion(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf-8').trim();
}

describe('versione unica', () => {
  it('VERSION, app.json e package.json dichiarano la stessa versione', () => {
    const versionFile = readVersion('../../../services/backend/VERSION');
    const appJson = JSON.parse(readVersion('../app.json')) as { expo: { version: string } };
    const packageJson = JSON.parse(readVersion('../package.json')) as { version: string };

    expect(versionFile).toMatch(/^\d+\.\d+\.\d+$/);
    expect(appJson.expo.version).toBe(versionFile);
    expect(packageJson.version).toBe(versionFile);
  });
});
