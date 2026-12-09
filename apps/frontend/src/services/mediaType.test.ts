import { describe, expect, it } from 'vitest';
import { inferMediaType } from './mediaType';

describe('inferMediaType', () => {
  it('canale live M3U (solo stream_id) -> live', () => {
    expect(inferMediaType({ stream_id: 'm3u_1', name: 'Rai 1 HD', direct_source: 'http://example.com/live/rai1.ts' })).toBe('live');
  });

  it('film M3U (container_extension) -> vod', () => {
    expect(inferMediaType({ stream_id: 'm3u_4', name: 'Film Test Azione', container_extension: 'mp4', direct_source: 'http://example.com/movie/film.mp4' })).toBe('vod');
  });

  it('serie M3U (series_id senza stream_id) -> series', () => {
    expect(inferMediaType({ series_id: 'm3u_s_1', name: 'Serie Test Dramma S01E01', direct_source: 'http://example.com/series/s1e1.mp4' })).toBe('series');
  });

  it('film Xtream (stream_type movie) -> vod', () => {
    expect(inferMediaType({ stream_id: 123, name: 'Il Padrino', stream_type: 'movie', container_extension: 'mp4' })).toBe('vod');
  });

  it('canale live Xtream (stream_type live_tv) -> live', () => {
    expect(inferMediaType({ stream_id: 456, name: 'Rai 1', stream_type: 'live_tv' })).toBe('live');
  });

  it('serie Xtream (stream_type series) -> series', () => {
    expect(inferMediaType({ series_id: 789, name: 'Breaking Bad', stream_type: 'series' })).toBe('series');
  });

  it('preferito salvato: usa il type già presente', () => {
    expect(inferMediaType({ type: 'vod', streamId: 'm3u_4', title: 'Film Test Azione', rawItem: { stream_id: 'm3u_4' } })).toBe('vod');
    expect(inferMediaType({ type: 'series', streamId: 'm3u_s_1', title: 'Serie Test' })).toBe('series');
  });

  it('oggetto vuoto o nullo -> live (default sicuro)', () => {
    expect(inferMediaType({})).toBe('live');
    expect(inferMediaType(null)).toBe('live');
    expect(inferMediaType(undefined)).toBe('live');
  });
});
