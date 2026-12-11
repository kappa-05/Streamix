// Domanda di primo avvio sull'account Streamix (modifica richiesta da
// Giuseppe, 2026-12-11).
//
// Al primo avvio, PRIMA del login IPTV, l'app chiede se l'utente vuole
// un account Streamix per sincronizzare preferiti e cronologia sugli
// altri dispositivi. Tre scelte, in ordine: crea account / ho già un
// account (login) / continua senza account. L'account Streamix resta
// FACOLTATIVO: il vincolo assoluto di Giuseppe è che il player IPTV
// deve rimanere utilizzabile anche senza account Streamix, quindi la
// domanda ha sempre una via chiara per continuare senza account e non
// blocca mai il login IPTV.
//
// Quando mostrare la domanda (funzione pura `shouldShowFirstRunPrompt`):
// solo su Web, solo con Supabase configurato, solo senza sessione
// Streamix attiva e solo se la scelta non è già stata fatta. La scelta
// viene ricordata in AsyncStorage (stesso prefisso `iptv_v2_` degli
// altri dati locali) così la domanda non ricompare. Se Supabase non è
// configurato non si mostra nulla e si va diretto al login IPTV come
// oggi. Se c'è una sessione salvata ma la rete non ha permesso di
// verificarla (`sessionOffline`), non si mostra nulla: la sessione
// potrebbe tornare da sola e chiedere di creare un account sarebbe
// sbagliato.
//
// La nota in basso alla schermata dice in parole semplici che le
// credenziali IPTV non vengono mai sincronizzate: restano solo su
// questo dispositivo. Il testo esatto vive qui (`FIRST_RUN_IPTV_NOTE`)
// così i test lo possono verificare.

import AsyncStorage from '@react-native-async-storage/async-storage';

/** Chiave AsyncStorage: la scelta di primo avvio è già stata fatta. */
export const FIRST_RUN_PROMPT_STORAGE_KEY = 'iptv_v2_streamix_first_run_seen';

/** Nota in basso alla schermata di primo avvio (testo esatto). */
export const FIRST_RUN_IPTV_NOTE =
  'Le credenziali IPTV restano solo su questo dispositivo e non vengono sincronizzate con l\u2019account Streamix.';

/** true quando l'utente ha già risposto alla domanda di primo avvio. */
export const hasSeenFirstRunPrompt = async (): Promise<boolean> => {
  try {
    return (await AsyncStorage.getItem(FIRST_RUN_PROMPT_STORAGE_KEY)) === '1';
  } catch {
    return false;
  }
};

/** Ricorda che l'utente ha già risposto (la domanda non ricompare). */
export const markFirstRunPromptSeen = async (): Promise<void> => {
  try {
    await AsyncStorage.setItem(FIRST_RUN_PROMPT_STORAGE_KEY, '1');
  } catch {
    // Se la scrittura fallisce, la domanda ricompare al prossimo
    // avvio: fastidioso ma non bloccante, non si rompe nulla.
  }
};

/** Solo per i test: azzera la scelta ricordata. */
export const clearFirstRunPromptSeen = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem(FIRST_RUN_PROMPT_STORAGE_KEY);
  } catch {
    // Best effort: i test usano uno store in memoria.
  }
};

export interface FirstRunPromptState {
  /** Supabase configurato (guardia ospite): senza, niente domanda. */
  supabaseConfigured: boolean;
  /** C'è una sessione Streamix attiva: con sessione, niente domanda. */
  hasStreamixSession: boolean;
  /** Sessione salvata ma non verificabile per mancanza di rete. */
  sessionOffline: boolean;
  /** La scelta è già stata fatta (e ricordata) in passato. */
  seen: boolean;
}

/**
 * Decisione pura: mostrare la domanda di primo avvio?
 * Mostra solo quando Supabase è configurato, NON c'è una sessione
 * attiva, la sessione non è solo "non verificabile offline" e la
 * scelta non è già stata fatta.
 */
export const shouldShowFirstRunPrompt = (state: FirstRunPromptState): boolean => {
  if (!state.supabaseConfigured) return false;
  if (state.hasStreamixSession) return false;
  if (state.sessionOffline) return false;
  if (state.seen) return false;
  return true;
};
