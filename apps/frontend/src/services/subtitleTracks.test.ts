import { describe, it, expect } from 'vitest';
import {
  mapHlsSubtitleTracks,
  resolveSubtitleSelection,
  resolveSubtitleTrackList
} from './subtitleTracks';

const hlsTracks = [
  { name: 'Italiano', lang: 'it', id: 0 },
  { name: 'English', lang: 'en', id: 1 }
];

// Tracce sorgente da /api/media_info: indici di stream della sorgente,
// NON indici rendition (qui 2 e 3, come in un file video+audio+2 sub).
const mediaInfoTracks = [
  { stream_index: 2, title: 'Sottotitolo IT', language: 'it' },
  { stream_index: 3, title: 'Sottotitolo EN', language: 'en' }
];

describe('mapHlsSubtitleTracks', () => {
  it('usa l’indice rendition come id (1:1 con hls.subtitleTracks)', () => {
    const list = mapHlsSubtitleTracks(hlsTracks, -1);
    expect(list.map(t => t.id)).toEqual([0, 1]);
    expect(list.map(t => t.label)).toEqual(['Italiano', 'English']);
    expect(list.map(t => t.language)).toEqual(['it', 'en']);
    expect(list.every(t => t.kind === 'subtitles')).toBe(true);
  });

  it('segna attiva solo la traccia corrente', () => {
    const list = mapHlsSubtitleTracks(hlsTracks, 1);
    expect(list[0].active).toBe(false);
    expect(list[1].active).toBe(true);
  });

  it('etichette di ripiego da lingua e da numero', () => {
    const list = mapHlsSubtitleTracks([{ lang: 'fr' }, {}], -1);
    expect(list[0].label).toBe('fr');
    expect(list[1].label).toBe('Sottotitolo 2');
  });
});

describe('resolveSubtitleTrackList', () => {
  it('la lista HLS non viene sovrascritta dalla fetch media_info', () => {
    // Sequenza reale: MANIFEST_PARSED imposta la lista HLS, poi risolve
    // /api/media_info. La lista mostrata resta quella HLS, con id = indice
    // rendition: gli indici di stream sorgente (2, 3) non compaiono mai.
    const list = resolveSubtitleTrackList(hlsTracks, mediaInfoTracks, -1);
    expect(list.map(t => t.id)).toEqual([0, 1]);
    expect(list.map(t => t.label)).toEqual(['Italiano', 'English']);
    expect(list.every(t => t.active === false)).toBe(true);
  });

  it('senza rendition HLS le tracce sorgente non vengono offerte', () => {
    expect(resolveSubtitleTrackList([], mediaInfoTracks, -1)).toEqual([]);
    expect(resolveSubtitleTrackList(null, mediaInfoTracks, -1)).toEqual([]);
    expect(resolveSubtitleTrackList(undefined, mediaInfoTracks, -1)).toEqual([]);
  });
});

describe('resolveSubtitleSelection', () => {
  it('la selezione imposta l’indice rendition corretto', () => {
    expect(resolveSubtitleSelection(hlsTracks, 0)).toBe(0);
    expect(resolveSubtitleSelection(hlsTracks, 1)).toBe(1);
  });

  it('corrispondenza anche per track.id (stringa numerica)', () => {
    const tracks = [{ name: 'Italiano', lang: 'it', id: '0' }];
    expect(resolveSubtitleSelection(tracks, 0)).toBe(0);
  });

  it('“Disattivati” imposta -1 anche senza rendition', () => {
    expect(resolveSubtitleSelection(hlsTracks, -1)).toBe(-1);
    expect(resolveSubtitleSelection([], -1)).toBe(-1);
    expect(resolveSubtitleSelection(null, -1)).toBe(-1);
  });

  it('id sorgente senza rendition corrispondente → null (nessun fantasma)', () => {
    // Id 2 e 3 sono indici di stream della sorgente, non rendition: la
    // selezione non deve applicarsi e la UI non deve segnare niente.
    expect(resolveSubtitleSelection(hlsTracks, 2)).toBeNull();
    expect(resolveSubtitleSelection(hlsTracks, 3)).toBeNull();
    expect(resolveSubtitleSelection(hlsTracks, 99)).toBeNull();
  });

  it('senza rendition e idx >= 0 → null', () => {
    expect(resolveSubtitleSelection([], 0)).toBeNull();
    expect(resolveSubtitleSelection(null, 0)).toBeNull();
  });
});
