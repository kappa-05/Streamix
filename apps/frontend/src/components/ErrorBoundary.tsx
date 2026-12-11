import React from 'react';
import {
  Image,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { colors, fontStack, radii } from '../theme/colors';

type ErrorBoundaryProps = {
  children: React.ReactNode;
};

type ErrorBoundaryState = {
  error: Error | null;
};

/**
 * ErrorBoundary: intercetta gli errori di rendering dell'app e mostra un
 * fallback leggibile (titolo, dettaglio dell'errore e pulsante di ricarica)
 * invece di lasciare la pagina nera. Senza di lui un crash in render
 * smonta l'intero albero React e su Web resta solo uno schermo vuoto.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Log per la diagnosi; nessun dato utente coinvolto.
    console.error('[ErrorBoundary] Errore di rendering intercettato:', error, info?.componentStack);
  }

  private handleReload = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    // Su nativo non esiste il reload della pagina: si riprova rimontando
    // i figli azzerando lo stato d'errore.
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    const detail = `${error.name}: ${error.message}`;

    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.content}>
          <Image
            source={require('../../assets/iptv-player-logo.png')}
            style={styles.logo}
            resizeMode="contain"
            accessibilityLabel="Streamix"
          />
          <Text style={styles.title}>Qualcosa è andato storto</Text>
          <Text style={styles.subtitle}>
            L&apos;app ha riscontrato un errore imprevisto e non può continuare.
          </Text>
          <View style={styles.errorBox}>
            <Text style={styles.errorText} numberOfLines={6}>
              {detail}
            </Text>
          </View>
          <Pressable
            style={styles.reloadButton}
            onPress={this.handleReload}
            accessibilityRole="button"
            accessibilityLabel="Ricarica"
          >
            <Text style={styles.reloadButtonText}>Ricarica</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    width: '100%',
    height: '100%'
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24
  },
  logo: {
    width: 220,
    height: 66,
    marginBottom: 28
  },
  title: {
    color: colors.textPrimary,
    fontFamily: fontStack,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center'
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 20
  },
  errorBox: {
    marginTop: 20,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    maxWidth: 480,
    width: '100%'
  },
  errorText: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17
  },
  reloadButton: {
    marginTop: 24,
    minHeight: 44,
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  reloadButtonText: {
    color: colors.onPrimary,
    fontSize: 15,
    fontWeight: '700'
  }
});
