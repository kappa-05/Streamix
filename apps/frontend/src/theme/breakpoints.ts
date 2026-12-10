// Breakpoint unici dell'app (Fase 6, Blocco 6).
//
// Prima della Fase 6 le soglie erano sparse nei componenti (600 / 768 /
// 900) senza una regola: un iPad da 768 o 834 px cadeva nel layout
// telefono dell'app ma con i componenti interni in stile desktop, e un
// tablet da 1024 px passava al layout desktop senza una ragione
// documentata. Da qui in poi TUTTI i componenti usano queste costanti:
// nessuna soglia numerica di larghezza va scritta direttamente nei
// componenti (fa eccezione la scala di densità delle griglie in
// SearchScreen, che non è una soglia di layout: 650/1000/1400 decidono
// quante colonne di poster mostrare, non quale layout usare).
//
// Regola (larghezza finestra in px, su Web; sul nativo l'app è sempre
// in layout mobile, vedi App.tsx):
//   width < 600            -> telefono (layout mobile, compatto)
//   600 <= width < 900     -> tablet (layout mobile, non compatto)
//   width >= 900           -> desktop (layout desktop)
//
// - `DESKTOP_MIN_WIDTH` (900) è la soglia che separa il layout mobile
//   da quello desktop: la usa App.tsx per scegliere MobileApp o
//   DesktopApp, e la usano i componenti che adattano il proprio stile
//   al layout dell'app (Header, modali, dettagli, guida EPG).
// - `TABLET_MIN_WIDTH` (600) è la soglia del "non compatto": sopra i
//   600 px le schede/modali usano la versione larga e le griglie mobile
//   passano a 3 colonne. In MobileApp `isTablet` significa "almeno
//   600 px" (senza limite superiore) perché l'utente può forzare la
//   modalità mobile anche su schermi larghi.

export const TABLET_MIN_WIDTH = 600;
export const DESKTOP_MIN_WIDTH = 900;

export type LayoutMode = 'phone' | 'tablet' | 'desktop';

/** Fascia di layout per una larghezza in px. */
export function getLayoutMode(width: number): LayoutMode {
  if (width < TABLET_MIN_WIDTH) return 'phone';
  if (width < DESKTOP_MIN_WIDTH) return 'tablet';
  return 'desktop';
}

/** Vero quando l'app usa il layout desktop (stessa soglia di App.tsx). */
export function isDesktopLayoutWidth(width: number): boolean {
  return width >= DESKTOP_MIN_WIDTH;
}

/** Vero quando l'app usa il layout mobile (telefono o tablet). */
export function isMobileLayoutWidth(width: number): boolean {
  return width < DESKTOP_MIN_WIDTH;
}

/**
 * Vero per le larghezze compatte (telefono stretto): schede e modali
 * usano la variante stretta. È la soglia che prima era scritta come
 * `width < 600` in LoginModal, modali Streamix, HomeScreen e player.
 */
export function isCompactWidth(width: number): boolean {
  return width < TABLET_MIN_WIDTH;
}
