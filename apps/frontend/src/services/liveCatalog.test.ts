import { describe, expect, it, vi, type Mock } from 'vitest';
import { loadFullLiveCatalog } from './liveCatalog';
import type { Account } from '../types';

const makeAccount = (id = 'acc-1'): Account => ({
  id,
  name: 'Account test',
  accountType: 'xtream',
  host: 'http://example.com',
  username: 'user',
  password: 'secret',
  useProxy: true,
  createdAt: Date.now()
});

const makeChannel = (stream_id: number, name: string, category_id: string) => ({
  stream_id,
  name,
  category_id,
  stream_type: 'live_tv'
});

type MockDeps = {
  getCachedStreams: Mock;
  getStreams: Mock;
  cacheStreams: Mock;
};

const makeDeps = (overrides: Partial<MockDeps> = {}): MockDeps => ({
  getCachedStreams: vi.fn(async () => null),
  getStreams: vi.fn(async () => []),
  cacheStreams: vi.fn(async () => undefined),
  ...overrides
});

describe('loadFullLiveCatalog', () => {
  it('usa la cache quando il catalogo completo è già in cache, senza scaricarlo', async () => {
    const cached = [
      makeChannel(1, 'Rai 1', 'cat-a'),
      makeChannel(2, 'Canale Zeta Sport', 'cat-b')
    ];
    const deps = makeDeps({
      getCachedStreams: vi.fn(async () => cached)
    });

    const result = await loadFullLiveCatalog(makeAccount(), deps);

    expect(result).toEqual(cached);
    expect(deps.getCachedStreams).toHaveBeenCalledWith('acc-1', 'live', 'all');
    expect(deps.getStreams).not.toHaveBeenCalled();
    expect(deps.cacheStreams).not.toHaveBeenCalled();
  });

  it('scarica e mette in cache il catalogo completo quando la cache è vuota', async () => {
    const all = [
      makeChannel(1, 'Rai 1', 'cat-a'),
      makeChannel(2, 'Canale Zeta Sport', 'cat-b'),
      makeChannel(3, 'Cinema Uno', 'cat-c')
    ];
    const deps = makeDeps({
      getCachedStreams: vi.fn(async () => null),
      getStreams: vi.fn(async () => all)
    });

    const result = await loadFullLiveCatalog(makeAccount(), deps);

    expect(result).toEqual(all);
    expect(deps.getStreams).toHaveBeenCalledTimes(1);
    expect(deps.cacheStreams).toHaveBeenCalledWith('acc-1', 'live', 'all', all);
  });

  it('scarica il catalogo quando la cache contiene una lista vuota', async () => {
    const all = [makeChannel(1, 'Rai 1', 'cat-a')];
    const deps = makeDeps({
      getCachedStreams: vi.fn(async () => []),
      getStreams: vi.fn(async () => all)
    });

    const result = await loadFullLiveCatalog(makeAccount(), deps);

    expect(result).toEqual(all);
    expect(deps.getStreams).toHaveBeenCalledTimes(1);
  });

  it('restituisce null e non scrive in cache se il download fallisce', async () => {
    const deps = makeDeps({
      getCachedStreams: vi.fn(async () => null),
      getStreams: vi.fn(async () => {
        throw new Error('Rete non disponibile');
      })
    });

    const result = await loadFullLiveCatalog(makeAccount(), deps);

    expect(result).toBeNull();
    expect(deps.cacheStreams).not.toHaveBeenCalled();
  });

  it('restituisce null e non scrive in cache se il provider non ha canali live', async () => {
    const deps = makeDeps({
      getCachedStreams: vi.fn(async () => null),
      getStreams: vi.fn(async () => [])
    });

    const result = await loadFullLiveCatalog(makeAccount(), deps);

    expect(result).toBeNull();
    expect(deps.cacheStreams).not.toHaveBeenCalled();
  });

  it('prova comunque a scaricare se la lettura della cache fallisce', async () => {
    const all = [makeChannel(1, 'Rai 1', 'cat-a')];
    const deps = makeDeps({
      getCachedStreams: vi.fn(async () => {
        throw new Error('Storage corrotto');
      }),
      getStreams: vi.fn(async () => all)
    });

    const result = await loadFullLiveCatalog(makeAccount(), deps);

    expect(result).toEqual(all);
    expect(deps.cacheStreams).toHaveBeenCalledWith('acc-1', 'live', 'all', all);
  });

  it('restituisce comunque il catalogo se la scrittura in cache fallisce', async () => {
    const all = [makeChannel(1, 'Rai 1', 'cat-a')];
    const deps = makeDeps({
      getCachedStreams: vi.fn(async () => null),
      getStreams: vi.fn(async () => all),
      cacheStreams: vi.fn(async () => {
        throw new Error('Quota superata');
      })
    });

    const result = await loadFullLiveCatalog(makeAccount(), deps);

    expect(result).toEqual(all);
  });
});
