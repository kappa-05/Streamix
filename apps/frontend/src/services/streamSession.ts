/**
 * Guardia di sessione per il caricamento di uno stream nel player.
 *
 * Ogni caricamento di un canale (o retry) apre una nuova "sessione": i
 * fallback programmati con setTimeout (200-300 ms) e le continuazioni dopo
 * un await appartengono alla sessione che li ha programmati. Se nel frattempo
 * l'utente cambia canale (o chiude il player), la sessione viene invalidata
 * e quei fallback non devono più toccare il player: senza questo controllo
 * il timeout del vecchio canale scattava dopo il cambio e ricaricava l'URL
 * del vecchio canale, distruggendo il motore del nuovo.
 *
 * Uso:
 * - `bump()` a ogni cambio canale / retry / chiusura: invalida la sessione
 *   corrente e cancella i timeout in sospeso.
 * - `schedule(fn, ms)` per i fallback: esegue `fn` solo se la sessione è
 *   ancora quella in cui è stato programmato.
 * - `token` + `isCurrent(token)` per le continuazioni dopo un await
 *   (es. cambio traccia audio): si cattura il token prima dell'await e lo
 *   si verifica dopo.
 */
export interface StreamSessionGuard {
  /** Token della sessione di caricamento corrente. */
  readonly token: number;
  /** Invalida la sessione corrente (e cancella i timeout in sospeso) e ne inizia una nuova. Restituisce il nuovo token. */
  bump(): number;
  /** true se il token appartiene alla sessione corrente. */
  isCurrent(token: number): boolean;
  /** Esegue `fn` dopo `delayMs` solo se la sessione è ancora quella in cui è stato programmato. */
  schedule(fn: () => void, delayMs: number): void;
  /** Cancella tutti i timeout in sospeso senza cambiare sessione. */
  clear(): void;
}

export function createStreamSessionGuard(): StreamSessionGuard {
  let token = 0;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const clearTimers = () => {
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
  };

  return {
    get token() {
      return token;
    },
    bump() {
      clearTimers();
      token += 1;
      return token;
    },
    isCurrent(candidate: number) {
      return candidate === token;
    },
    schedule(fn: () => void, delayMs: number) {
      const captured = token;
      const id = setTimeout(() => {
        timers.delete(id);
        if (captured === token) fn();
      }, delayMs);
      timers.add(id);
    },
    clear() {
      clearTimers();
    },
  };
}
