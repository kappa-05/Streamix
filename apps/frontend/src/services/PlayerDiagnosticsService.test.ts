import { describe, expect, it } from 'vitest';
import {
  createInitialDiagnostics,
  formatPlayerDiagnostics,
  sanitizePlayerDiagnosticMessage,
} from './PlayerDiagnosticsService';

describe('sanitizePlayerDiagnosticMessage', () => {
  it('URL http/https rimossi', () => {
    expect(sanitizePlayerDiagnosticMessage('Errore su http://provider.example/live/ch1.ts')).toBe(
      'Errore su [URL rimosso]'
    );
    expect(sanitizePlayerDiagnosticMessage('https://user:pass@host.example/x.m3u8 non risponde')).toBe(
      '[URL rimosso] non risponde'
    );
  });
  it('credenziali in query redactate, resto del messaggio intatto', () => {
    expect(sanitizePlayerDiagnosticMessage('login ?username=mario&password=segreta fallito')).toBe(
      'login ?username=[redatto]&password=[redatto] fallito'
    );
    expect(sanitizePlayerDiagnosticMessage('richiesta ?token=abc123&other=1')).toBe(
      'richiesta ?token=[redatto]&other=1'
    );
    expect(sanitizePlayerDiagnosticMessage('richiesta ?auth=xyz&key=kkk')).toBe(
      'richiesta ?auth=[redatto]&key=[redatto]'
    );
    expect(sanitizePlayerDiagnosticMessage('errore ?authorization=BearerXYZ')).toBe(
      'errore ?authorization=[redatto]'
    );
    // Senza ? o & davanti, la chiave non è un parametro di query: invariata.
    expect(sanitizePlayerDiagnosticMessage('auth=xyz')).toBe('auth=xyz');
  });
  it('URL con credenziali in query: vince la rimozione URL', () => {
    expect(sanitizePlayerDiagnosticMessage('vedi http://x/s.m3u8?token=abc')).toBe('vedi [URL rimosso]');
  });
  it('messaggio senza URL né credenziali invariato', () => {
    expect(sanitizePlayerDiagnosticMessage('Formato multimediale non supportato.')).toBe(
      'Formato multimediale non supportato.'
    );
  });
});

describe('createInitialDiagnostics', () => {
  it('valori iniziali azzerati', () => {
    const d = createInitialDiagnostics();
    expect(d.engine).toBe('Sconosciuto');
    expect(d.status).toBe('In avvio');
    expect(d.startupTimeMs).toBeNull();
    expect(d.bufferingEvents).toBe(0);
    expect(d.bufferingTimeMs).toBe(0);
    expect(d.fallbackAttempts).toBe(0);
    expect(d.stallsDetected).toBe(0);
    expect(d.autoRetries).toBe(0);
    expect(d.playbackQuality.supported).toBe(false);
    expect(d.playbackQuality.samples).toBe(0);
    expect(d.playbackQuality.droppedVideoFrames).toBe(0);
    expect(d.playbackQuality.totalVideoFrames).toBe(0);
    expect(d.playbackQuality.droppedRatio).toBeNull();
    expect(d.errors).toEqual([]);
    expect(d.sessionStartedAt).toBeNull();
  });
});

describe('formatPlayerDiagnostics', () => {
  it('contiene motore, stato, stalli e retry; errori numerati', () => {
    const d = createInitialDiagnostics();
    d.engine = 'HLS.js';
    d.status = 'In riproduzione';
    d.startupTimeMs = 1600;
    d.bufferingEvents = 2;
    d.bufferingTimeMs = 3500;
    d.fallbackAttempts = 1;
    d.stallsDetected = 1;
    d.autoRetries = 1;
    d.errors = ['HLS networkError: fragLoadError', 'Errore generico'];
    const out = formatPlayerDiagnostics(d);
    expect(out).toContain('Motore: HLS.js');
    expect(out).toContain('Stato: In riproduzione');
    expect(out).toContain('Tempo di avvio: 1.60 sec');
    expect(out).toContain('Eventi di buffering: 2');
    expect(out).toContain('Tempo totale di buffering: 3 sec');
    expect(out).toContain('Tentativi di fallback: 1');
    expect(out).toContain('Stalli rilevati (watchdog): 1');
    expect(out).toContain('Retry automatici: 1');
    expect(out).toContain('Frame video persi: non disponibile (API non supportata)');
    expect(out).toContain('1. HLS networkError: fragLoadError');
    expect(out).toContain('2. Errore generico');
  });
  it('frame persi misurati → "persi / totali (percentuale)"', () => {
    const d = createInitialDiagnostics();
    d.playbackQuality = {
      supported: true,
      samples: 6,
      droppedVideoFrames: 12,
      totalVideoFrames: 45000,
      droppedRatio: 12 / 45000,
      lastDroppedVideoFrames: 12,
      lastTotalVideoFrames: 45000,
    };
    expect(formatPlayerDiagnostics(d)).toContain('Frame video persi: 12 / 45000 (0.03%)');
  });
  it('senza errori → "Nessun errore registrato"; avvio null → "Non disponibile"', () => {
    const out = formatPlayerDiagnostics(createInitialDiagnostics());
    expect(out).toContain('Nessun errore registrato');
    expect(out).toContain('Tempo di avvio: Non disponibile');
  });
  it('gli errori in output sono sanitizzati (URL rimossi)', () => {
    const d = createInitialDiagnostics();
    d.errors = ['HLS networkError su http://provider.example/ch1.m3u8'];
    expect(formatPlayerDiagnostics(d)).toContain('1. HLS networkError su [URL rimosso]');
  });
});
