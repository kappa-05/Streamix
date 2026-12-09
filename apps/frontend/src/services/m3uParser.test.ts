import { describe, expect, it } from 'vitest';
import { M3UParser } from './m3uParser';

const VALID_PLAYLIST = `#EXTM3U
#EXTINF:-1 tvg-id="Rai1.it" tvg-name="Rai 1 HD" tvg-logo="https://example.com/rai1.png" group-title="Nazionali",Rai 1 HD
http://example.com/live/rai1.ts
#EXTINF:-1 tvg-id="Rai2.it" tvg-name="Rai 2" tvg-logo="https://example.com/rai2.png" group-title="Nazionali",Rai 2
http://example.com/live/rai2.ts
`;

describe('M3UParser.parse', () => {
  it('parsing di una playlist valida: canali live con attributi e categorie', () => {
    const parsed = M3UParser.parse(VALID_PLAYLIST);

    expect(parsed.liveStreams).toHaveLength(2);
    expect(parsed.liveStreams[0]).toMatchObject({
      name: 'Rai 1 HD',
      stream_id: 'm3u_1',
      stream_icon: 'https://example.com/rai1.png',
      epg_channel_id: 'Rai1.it',
      category_id: 'nazionali',
      direct_source: 'http://example.com/live/rai1.ts'
    });
    expect(parsed.liveStreams[1].name).toBe('Rai 2');
    expect(parsed.liveCategories).toEqual([
      { category_id: 'nazionali', category_name: 'Nazionali' }
    ]);
    expect(parsed.vodStreams).toHaveLength(0);
    expect(parsed.seriesStreams).toHaveLength(0);
  });

  it('rileva i VOD dal gruppo o dall\u2019estensione del file', () => {
    const parsed = M3UParser.parse(`#EXTM3U
#EXTINF:-1 tvg-logo="https://example.com/poster.png" group-title="Film",Il Padrino
http://example.com/movie/il-padrino.mp4
#EXTINF:-1 group-title="Documentari",Pianeta Terra
http://example.com/media/pianeta-terra.mkv
`);

    expect(parsed.vodStreams).toHaveLength(2);
    expect(parsed.vodStreams[0]).toMatchObject({
      name: 'Il Padrino',
      category_id: 'film',
      container_extension: 'mp4'
    });
    expect(parsed.vodStreams[1]).toMatchObject({
      name: 'Pianeta Terra',
      container_extension: 'mkv'
    });
    expect(parsed.vodCategories.map(c => c.category_name)).toEqual([
      'Film',
      'Documentari'
    ]);
    expect(parsed.liveStreams).toHaveLength(0);
  });

  it('rileva le serie dal gruppo o dal titolo (S01E01)', () => {
    const parsed = M3UParser.parse(`#EXTM3U
#EXTINF:-1 group-title="Serie TV",Breaking Bad S01E01
http://example.com/series/breaking-bad-s1e1.mp4
#EXTINF:-1 group-title="Fiction",Don Matteo
http://example.com/series/don-matteo.ts
`);

    expect(parsed.seriesStreams).toHaveLength(2);
    expect(parsed.seriesStreams[0]).toMatchObject({
      name: 'Breaking Bad S01E01',
      series_id: 'm3u_s_1',
      genre: 'Serie TV'
    });
    expect(parsed.seriesStreams[1].name).toBe('Don Matteo');
    expect(parsed.liveStreams).toHaveLength(0);
  });

  it('attributi mancanti: categoria di default e nome di ripiego', () => {
    const parsed = M3UParser.parse(`#EXTM3U
#EXTINF:-1,Canale Senza Gruppo
http://example.com/live/senza-gruppo.ts
#EXTINF:-1 tvg-name="Canale Misterioso" group-title="Nazionali",
http://example.com/live/misterioso.ts
#EXTINF:-1 group-title="Nazionali",
http://example.com/live/anonimo.ts
`);

    expect(parsed.liveStreams).toHaveLength(3);
    expect(parsed.liveStreams[0]).toMatchObject({
      name: 'Canale Senza Gruppo',
      category_id: 'generale'
    });
    expect(parsed.liveStreams[1].name).toBe('Canale Misterioso');
    expect(parsed.liveStreams[2].name).toBe('Canale 3');
    expect(parsed.liveCategories.map(c => c.category_name)).toEqual([
      'Generale',
      'Nazionali'
    ]);
  });

  it('righe malformate: URL senza #EXTINF e #EXTINF senza URL vengono ignorati', () => {
    const parsed = M3UParser.parse(`#EXTM3U
http://example.com/live/orfano.ts
#EXTINF:-1 tvg-id="Rai1.it" group-title="Nazionali",Rai 1 HD
#EXTINF:-1 group-title="Nazionali",Rai 2
http://example.com/live/rai2.ts
#EXTINF:-1 group-title="Nazionali",Rai 3
`);

    expect(parsed.liveStreams).toHaveLength(1);
    expect(parsed.liveStreams[0].name).toBe('Rai 2');
  });

  it('playlist vuota o con solo intestazione: nessun canale, nessuna categoria', () => {
    for (const content of ['', '#EXTM3U\n', '#EXTM3U\n#EXTGRP:Nazionali\n']) {
      const parsed = M3UParser.parse(content);
      expect(parsed.liveStreams).toHaveLength(0);
      expect(parsed.vodStreams).toHaveLength(0);
      expect(parsed.seriesStreams).toHaveLength(0);
      expect(parsed.liveCategories).toHaveLength(0);
      expect(parsed.vodCategories).toHaveLength(0);
      expect(parsed.seriesCategories).toHaveLength(0);
    }
  });

  it('gestisce i fine riga CRLF (Windows)', () => {
    const parsed = M3UParser.parse(
      '#EXTM3U\r\n#EXTINF:-1 group-title="Nazionali",Rai 1 HD\r\nhttp://example.com/live/rai1.ts\r\n'
    );
    expect(parsed.liveStreams).toHaveLength(1);
    expect(parsed.liveStreams[0].name).toBe('Rai 1 HD');
  });

  it('ignora le righe vuote e i commenti non #EXTINF', () => {
    const parsed = M3UParser.parse(`#EXTM3U
#PLAYLIST:La mia playlist

#EXTINF:-1 group-title="Nazionali",Rai 1 HD

http://example.com/live/rai1.ts

`);
    expect(parsed.liveStreams).toHaveLength(1);
    expect(parsed.liveStreams[0].name).toBe('Rai 1 HD');
  });
});
