// Test dei breakpoint unici (Fase 6, Blocco 6): la regola 600/900
// deve tenere ai bordi, perché è da lì che passano iPad (768, 834) e
// tablet Android (800-1280).
import { describe, it, expect } from 'vitest';
import {
  TABLET_MIN_WIDTH,
  DESKTOP_MIN_WIDTH,
  getLayoutMode,
  isDesktopLayoutWidth,
  isMobileLayoutWidth,
  isCompactWidth
} from './breakpoints';

describe('breakpoints (Fase 6)', () => {
  it('le soglie sono 600 e 900', () => {
    expect(TABLET_MIN_WIDTH).toBe(600);
    expect(DESKTOP_MIN_WIDTH).toBe(900);
  });

  it('getLayoutMode: telefono < 600, tablet 600-899, desktop >= 900', () => {
    expect(getLayoutMode(390)).toBe('phone');
    expect(getLayoutMode(599)).toBe('phone');
    expect(getLayoutMode(600)).toBe('tablet');
    // iPad portrait 768 e iPad 11" 834: tablet, non telefono.
    expect(getLayoutMode(768)).toBe('tablet');
    expect(getLayoutMode(834)).toBe('tablet');
    expect(getLayoutMode(899)).toBe('tablet');
    expect(getLayoutMode(900)).toBe('desktop');
    expect(getLayoutMode(1024)).toBe('desktop');
    expect(getLayoutMode(1280)).toBe('desktop');
  });

  it('isDesktopLayoutWidth / isMobileLayoutWidth sono complementari', () => {
    for (const w of [320, 599, 600, 768, 834, 899, 900, 1280]) {
      expect(isDesktopLayoutWidth(w)).toBe(!isMobileLayoutWidth(w));
    }
    expect(isDesktopLayoutWidth(900)).toBe(true);
    expect(isMobileLayoutWidth(899)).toBe(true);
  });

  it('isCompactWidth: solo sotto 600', () => {
    expect(isCompactWidth(390)).toBe(true);
    expect(isCompactWidth(599)).toBe(true);
    expect(isCompactWidth(600)).toBe(false);
    expect(isCompactWidth(1024)).toBe(false);
  });
});
