import { describe, expect, it } from 'vitest';
import {
  extractRawLiveSourceUrl,
  mapMediaInfoAudioTracks,
  mapNativeAudioTracks
} from './audioTracks';

describe('mapMediaInfoAudioTracks', () => {
  it('mappa 2 tracce con id = stream_index, etichetta dal titolo, attiva la selezionata', () => {
    const list = mapMediaInfoAudioTracks([
      { stream_index: 0, title: 'Audio ITA', language: 'ita' },
      { stream_index: 1, title: 'Audio ENG', language: 'eng' }
    ], 1);
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({ id: 0, label: 'Audio ITA', language: 'ita', active: false, kind: 'audio' });
    expect(list[1]).toEqual({ id: 1, label: 'Audio ENG', language: 'eng', active: true, kind: 'audio' });
  });

  it('senza titolo usa la lingua, senza lingua usa "Traccia N"', () => {
    const list = mapMediaInfoAudioTracks([
      { stream_index: 0, language: 'deu' },
      { stream_index: 1 }
    ], 0);
    expect(list[0].label).toBe('Audio DEU');
    expect(list[1].label).toBe('Traccia 2');
  });

  it('senza stream_index usa la posizione come id', () => {
    const list = mapMediaInfoAudioTracks([{ title: 'A' }, { title: 'B' }], 1);
    expect(list.map(t => t.id)).toEqual([0, 1]);
    expect(list[1].active).toBe(true);
  });

  it('lista vuota o assente -> lista vuota (niente tracce finte)', () => {
    expect(mapMediaInfoAudioTracks([], 0)).toEqual([]);
    expect(mapMediaInfoAudioTracks(undefined, 0)).toEqual([]);
    expect(mapMediaInfoAudioTracks(null, 0)).toEqual([]);
  });
});

describe('mapNativeAudioTracks', () => {
  it('mappa le tracce native con id = indice e attiva = enabled', () => {
    const list = mapNativeAudioTracks([
      { label: 'Italiano', language: 'it', enabled: false },
      { label: 'English', language: 'en', enabled: true }
    ]);
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({ id: 0, label: 'Italiano', language: 'it', active: false, kind: 'audio' });
    expect(list[1]).toEqual({ id: 1, label: 'English', language: 'en', active: true, kind: 'audio' });
  });

  it('senza etichetta usa la lingua, senza lingua usa "Traccia N"', () => {
    const list = mapNativeAudioTracks([
      { language: 'fra', enabled: true },
      { enabled: false }
    ]);
    expect(list[0].label).toBe('Audio FRA');
    expect(list[1].label).toBe('Traccia 2');
  });

  it('lista assente o vuota (es. Chromium) -> lista vuota', () => {
    expect(mapNativeAudioTracks(undefined)).toEqual([]);
    expect(mapNativeAudioTracks(null)).toEqual([]);
    expect(mapNativeAudioTracks([])).toEqual([]);
  });
});

describe('extractRawLiveSourceUrl', () => {
  it('URL grezzo restituito invariato', () => {
    expect(extractRawLiveSourceUrl('http://provider.example/live/u/p/123.ts'))
      .toBe('http://provider.example/live/u/p/123.ts');
  });

  it('scarta un avvolgimento /api/proxy', () => {
    expect(extractRawLiveSourceUrl(
      'http://localhost:8080/api/proxy?url=http%3A%2F%2Fprovider.example%2Flive%2Fu%2Fp%2F123.ts'
    )).toBe('http://provider.example/live/u/p/123.ts');
  });

  it('scarta avvolgimenti proxy annidati', () => {
    const inner = 'http://provider.example/live/u/p/123.ts';
    const once = `http://localhost:8080/api/proxy?url=${encodeURIComponent(inner)}`;
    const twice = `http://localhost:8080/api/proxy?url=${encodeURIComponent(once)}`;
    expect(extractRawLiveSourceUrl(twice)).toBe(inner);
  });

  it('scarta /api/live_transcode prendendo il parametro url', () => {
    expect(extractRawLiveSourceUrl(
      'http://localhost:8080/api/live_transcode?url=http%3A%2F%2Fprovider.example%2Flive%2Fu%2Fp%2F123.ts'
    )).toBe('http://provider.example/live/u/p/123.ts');
  });

  it('stringa vuota -> stringa vuota', () => {
    expect(extractRawLiveSourceUrl('')).toBe('');
  });
});
