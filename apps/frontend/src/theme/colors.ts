// Token visivi — stile Apple TV+ (anteprima approvata da Giuseppe, 2026-12-11).
//
// Nero puro, vetro smerigliato, bianco per le azioni: nessun colore di
// marchio compete con le locandine. Il colore arriva solo dalle
// immagini dei contenuti.
//
// Regola per `primary` (= bianco): ogni sfondo `colors.primary` deve
// avere testo/icone `colors.onPrimary` (#000); `colors.primary` usato
// come colore di testo resta bianco su nero. I rossi/verdi/ambra sono
// solo semantici (LIVE, errore, successo, stelle).

export const colors = {
  background: '#000000',
  backgroundSecondary: '#0a0a0c',
  card: '#1c1c1e',
  cardHover: '#2c2c2e',
  surface: '#1c1c1e',
  surfaceElevated: '#2c2c2e',
  overlay: 'rgba(0, 0, 0, 0.78)',
  modalOverlay: 'rgba(0, 0, 0, 0.90)',

  // Vetro smerigliato: sfondo semitrasparente; su web si aggiunge
  // backdrop-filter blur(20px) saturate(180%) dove serve (con il
  // fondo rgba come ripiego, così senza blur resta comunque leggibile).
  glass: 'rgba(22, 22, 24, 0.72)',
  glassButton: 'rgba(255, 255, 255, 0.18)',
  glassButtonHover: 'rgba(255, 255, 255, 0.28)',

  // Bordi: linee chiare sottili, mai nere su nero.
  border: 'rgba(255, 255, 255, 0.12)',
  borderHighlight: 'rgba(255, 255, 255, 0.25)',
  borderActive: '#ffffff',

  // Bianco per le azioni (unico accento, come Apple TV+).
  primary: '#ffffff',
  onPrimary: '#000000',
  primaryHover: '#e5e5e7',
  primaryMuted: 'rgba(255, 255, 255, 0.14)',

  secondary: '#a1a1a6',

  accentGreen: '#42c98a',
  accentAmber: '#e9b85b',
  accentRed: '#fa2d48',
  liveRed: '#fa2d48',

  textPrimary: '#f5f5f7',
  textSecondary: '#a1a1a6',
  textMuted: '#77777d',
  textFaint: '#6e6e73',
  textDisabled: '#505055'
};

/** Raggi (anteprima): 14px schede, 22px modali, 999px pillole. */
export const radii = {
  sm: 8,
  md: 14,
  lg: 22,
  pill: 999
};

/** Stack di sistema Apple (web); sul nativo ricade sul font di sistema. */
export const fontStack =
  "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Helvetica Neue', Helvetica, Arial, sans-serif";
