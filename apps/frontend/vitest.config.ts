import { defineConfig } from 'vitest/config';

// Suite test frontend (Fase 2, Blocco 4). I servizi testati sono puri e
// non toccano il DOM: basta l'ambiente node. I test stanno accanto al
// codice che coprono (`src/**/*.test.ts`).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts']
  }
});
