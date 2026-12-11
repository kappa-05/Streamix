// Test della domanda di primo avvio sull'account Streamix
// (modifica richiesta da Giuseppe, 2026-12-11).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Stesso mock in memoria di storage.test.ts.
const mockStore = vi.hoisted(() => new Map<string, string>());

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => mockStore.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      mockStore.set(key, value);
    }),
    removeItem: vi.fn(async (key: string) => {
      mockStore.delete(key);
    }),
    getAllKeys: vi.fn(async () => [...mockStore.keys()]),
    multiGet: vi.fn(async (keys: string[]) =>
      keys.map(key => [key, mockStore.get(key) ?? null])
    ),
    multiSet: vi.fn(async (pairs: Array<[string, string]>) => {
      pairs.forEach(([key, value]) => mockStore.set(key, value));
    }),
    multiRemove: vi.fn(async (keys: string[]) => {
      keys.forEach(key => mockStore.delete(key));
    }),
  },
}));

import {
  FIRST_RUN_IPTV_NOTE,
  FIRST_RUN_PROMPT_STORAGE_KEY,
  clearFirstRunPromptSeen,
  hasSeenFirstRunPrompt,
  markFirstRunPromptSeen,
  shouldShowFirstRunPrompt,
  type FirstRunPromptState,
} from './firstRunPrompt';

const base: FirstRunPromptState = {
  supabaseConfigured: true,
  hasStreamixSession: false,
  sessionOffline: false,
  seen: false,
};

describe('shouldShowFirstRunPrompt', () => {
  it('mostra la domanda al primo avvio: configurato, senza sessione, scelta mai fatta', () => {
    expect(shouldShowFirstRunPrompt(base)).toBe(true);
  });

  it('non mostra nulla se Supabase non è configurato (guest, come oggi)', () => {
    expect(shouldShowFirstRunPrompt({ ...base, supabaseConfigured: false })).toBe(false);
  });

  it('non mostra nulla se c’è già una sessione Streamix attiva', () => {
    expect(shouldShowFirstRunPrompt({ ...base, hasStreamixSession: true })).toBe(false);
  });

  it('non mostra nulla se la scelta è già stata fatta e ricordata', () => {
    expect(shouldShowFirstRunPrompt({ ...base, seen: true })).toBe(false);
  });

  it('non mostra nulla se la sessione è salvata ma offline (potrebbe tornare)', () => {
    expect(shouldShowFirstRunPrompt({ ...base, sessionOffline: true })).toBe(false);
  });

  it('non mostra nulla se mancano più condizioni insieme', () => {
    expect(
      shouldShowFirstRunPrompt({
        supabaseConfigured: false,
        hasStreamixSession: true,
        sessionOffline: true,
        seen: true,
      }),
    ).toBe(false);
  });
});

describe('persistenza della scelta (AsyncStorage)', () => {
  beforeEach(async () => {
    mockStore.clear();
    await clearFirstRunPromptSeen();
  });

  it('all’inizio la scelta non è stata fatta', async () => {
    expect(await hasSeenFirstRunPrompt()).toBe(false);
  });

  it('markFirstRunPromptSeen ricorda la scelta con la chiave attesa', async () => {
    await markFirstRunPromptSeen();
    expect(await hasSeenFirstRunPrompt()).toBe(true);
    expect(await AsyncStorage.getItem(FIRST_RUN_PROMPT_STORAGE_KEY)).toBe('1');
  });

  it('clearFirstRunPromptSeen azzera la scelta (solo per i test)', async () => {
    await markFirstRunPromptSeen();
    await clearFirstRunPromptSeen();
    expect(await hasSeenFirstRunPrompt()).toBe(false);
  });
});

describe('nota credenziali IPTV', () => {
  it('dice che le credenziali IPTV restano solo sul dispositivo e non si sincronizzano', () => {
    expect(FIRST_RUN_IPTV_NOTE).toContain('solo su questo dispositivo');
    expect(FIRST_RUN_IPTV_NOTE).toContain('non vengono sincronizzate');
    expect(FIRST_RUN_IPTV_NOTE).toContain('account Streamix');
  });
});
