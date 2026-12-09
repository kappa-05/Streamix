import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EPGService } from './epgService';
import type { Account, LiveStream } from '../types';

// epgService.ts usa XtreamAPI.fetchJSON per l'EPG reale: lo mockiamo
// (la classe reale fa fetch di rete, qui non serve).
const fetchJSONMock = vi.fn();
vi.mock('./api', () => ({
  XtreamAPI: { fetchJSON: (...args: unknown[]) => fetchJSONMock(...args) }
}));

const makeAccount = (overrides: Partial<Account> = {}): Account => ({
  id: 'acc-1',
  name: 'Account test',
  accountType: 'xtream',
  host: 'http://example.com',
  username: 'user',
  password: 'pass',
  useProxy: false,
  createdAt: Date.now(),
  ...overrides
});

let streamCounter = 1000;
const makeChannel = (name: string): LiveStream => ({
  stream_id: ++streamCounter,
  name,
  stream_type: 'live_tv',
  category_id: '1'
} as unknown as LiveStream);

const realListing = (id: string, title: string, startOffsetSec = -600, stopOffsetSec = 3000) => ({
  id,
  title,
  description: 'Descrizione reale del provider',
  start_timestamp: String(Math.floor(Date.now() / 1000) + startOffsetSec),
  stop_timestamp: String(Math.floor(Date.now() / 1000) + stopOffsetSec)
});

describe('EPGService.getChannelEPG — niente guida inventata', () => {
  beforeEach(() => {
    fetchJSONMock.mockReset();
  });

  it('account M3U (niente EPG dal provider): schedule vuoto, nessun programma inventato', async () => {
    const schedule = await EPGService.getChannelEPG(
      makeAccount({ accountType: 'm3u' }),
      makeChannel('Rai Uno Test')
    );

    expect(schedule.listings).toEqual([]);
    expect(schedule.current).toBeUndefined();
    expect(schedule.next).toBeUndefined();
    expect(fetchJSONMock).not.toHaveBeenCalled();
  });

  it('Xtream con epg_listings vuote: schedule vuoto, nessun programma inventato', async () => {
    fetchJSONMock.mockResolvedValue({ epg_listings: [] });

    const schedule = await EPGService.getChannelEPG(
      makeAccount(),
      makeChannel('Canale Cinema Test')
    );

    expect(schedule.listings).toEqual([]);
    expect(schedule.current).toBeUndefined();
  });

  it('Xtream con errore di rete: schedule vuoto, nessun programma inventato', async () => {
    fetchJSONMock.mockRejectedValue(new Error('network down'));

    const schedule = await EPGService.getChannelEPG(
      makeAccount(),
      makeChannel('Sport Uno Test')
    );

    expect(schedule.listings).toEqual([]);
    expect(schedule.current).toBeUndefined();
  });

  it('Xtream con EPG reale: programmi del provider, con programma corrente', async () => {
    fetchJSONMock.mockResolvedValue({
      epg_listings: [
        realListing('epg-1', 'TG Reale delle 20'),
        // Secondo programma nel futuro: solo il primo è "in onda".
        realListing('epg-2', 'Film Reale della Sera', 3000, 6600)
      ]
    });

    const schedule = await EPGService.getChannelEPG(
      makeAccount(),
      makeChannel('Rai Uno Test')
    );

    expect(schedule.listings.map(p => p.title)).toEqual([
      'TG Reale delle 20',
      'Film Reale della Sera'
    ]);
    expect(schedule.listings[0].description).toBe('Descrizione reale del provider');
    expect(schedule.current?.title).toBe('TG Reale delle 20');
  });

  it('lo schedule vuoto resta in cache (secondo accesso identico, nessuna nuova fetch)', async () => {
    const channel = makeChannel('News Test');
    const account = makeAccount({ accountType: 'm3u' });

    const first = await EPGService.getChannelEPG(account, channel);
    const second = await EPGService.getChannelEPG(account, channel);

    expect(first.listings).toEqual([]);
    expect(second).toBe(first);
    expect(fetchJSONMock).not.toHaveBeenCalled();
  });

  it('EPG reale in cache: secondo accesso identico, una sola fetch', async () => {
    fetchJSONMock.mockResolvedValue({
      epg_listings: [realListing('epg-1', 'TG Reale delle 20')]
    });

    const channel = makeChannel('Rai Uno Test');
    const account = makeAccount();

    const first = await EPGService.getChannelEPG(account, channel);
    const second = await EPGService.getChannelEPG(account, channel);

    expect(first.listings.map(p => p.title)).toEqual(['TG Reale delle 20']);
    expect(second).toBe(first);
    expect(fetchJSONMock).toHaveBeenCalledTimes(1);
  });
});
