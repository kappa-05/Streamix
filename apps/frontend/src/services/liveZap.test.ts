import { describe, it, expect } from 'vitest';
import { channelId, getZapTarget, resolveZapList } from './liveZap';

const ch1 = { stream_id: 1, name: 'Canale Uno', category_id: 'sport' };
const ch2 = { stream_id: 2, name: 'Canale Due', category_id: 'sport' };
const ch3 = { stream_id: 3, name: 'Canale Tre', category_id: 'sport' };
const news1 = { stream_id: 4, name: 'TG Uno', category_id: 'news' };
const news2 = { stream_id: 5, name: 'TG Due', category_id: 'news' };
const all = [ch1, ch2, ch3, news1, news2];

describe('channelId', () => {
  it('usa stream_id come stringa', () => {
    expect(channelId({ stream_id: 42 })).toBe('42');
    expect(channelId({ stream_id: 'm3u_7' })).toBe('m3u_7');
  });

  it('ripiega su id e restituisce stringa vuota se assente', () => {
    expect(channelId({ id: 9 })).toBe('9');
    expect(channelId({})).toBe('');
    expect(channelId(null)).toBe('');
    expect(channelId(undefined)).toBe('');
  });
});

describe('resolveZapList', () => {
  it('usa la categoria del canale corrente', () => {
    expect(resolveZapList(all, '2', 'sport')).toEqual([ch1, ch2, ch3]);
    expect(resolveZapList(all, '5', 'news')).toEqual([news1, news2]);
  });

  it('ricava la categoria dal catalogo se non passata', () => {
    expect(resolveZapList(all, '4')).toEqual([news1, news2]);
  });

  it('usa tutto il catalogo se il canale non ha categoria', () => {
    const noCat = { stream_id: 7, name: 'Senza categoria' };
    expect(resolveZapList([...all, noCat], '7')).toEqual([...all, noCat]);
  });

  it('restituisce null se il canale non è nel catalogo', () => {
    expect(resolveZapList(all, '999', 'sport')).toBe(null);
  });

  it('restituisce null con catalogo vuoto o id vuoto', () => {
    expect(resolveZapList([], '1')).toBe(null);
    expect(resolveZapList(null, '1')).toBe(null);
    expect(resolveZapList(all, '')).toBe(null);
  });
});

describe('getZapTarget', () => {
  const sport = [ch1, ch2, ch3];

  it('next scorre in avanti', () => {
    expect(getZapTarget(sport, '1', 'next')).toEqual(ch2);
    expect(getZapTarget(sport, '2', 'next')).toEqual(ch3);
  });

  it('prev scorre indietro', () => {
    expect(getZapTarget(sport, '3', 'prev')).toEqual(ch2);
    expect(getZapTarget(sport, '2', 'prev')).toEqual(ch1);
  });

  it('wrap-around circolare a inizio e fine lista', () => {
    expect(getZapTarget(sport, '3', 'next')).toEqual(ch1);
    expect(getZapTarget(sport, '1', 'prev')).toEqual(ch3);
  });

  it('restituisce null con meno di 2 canali', () => {
    expect(getZapTarget([ch1], '1', 'next')).toBe(null);
    expect(getZapTarget([], '1', 'next')).toBe(null);
    expect(getZapTarget(null, '1', 'next')).toBe(null);
  });

  it('restituisce null se il canale corrente non è nella lista', () => {
    expect(getZapTarget(sport, '999', 'next')).toBe(null);
  });
});
