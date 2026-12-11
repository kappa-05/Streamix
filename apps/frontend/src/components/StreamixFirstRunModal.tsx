// Schermata di primo avvio sull'account Streamix (modifica richiesta
// da Giuseppe, 2026-12-11).
//
// Al primo avvio, PRIMA del login IPTV, l'app chiede se l'utente vuole
// un account Streamix per sincronizzare preferiti e cronologia sugli
// altri dispositivi. Tre scelte, in quest'ordine:
//   1. "Crea account Streamix" — apre la modale di registrazione
//      esistente (`StreamixSignUpModal`);
//   2. "Ho già un account Streamix" — apre il login Streamix
//      esistente (`StreamixSignInForm`, lo stesso di Impostazioni),
//      con "Password dimenticata?" e reinvio della conferma;
//   3. "Continua senza account" — si va al login IPTV come oggi.
// La modale NON si può chiudere con la X né toccando fuori: la terza
// scelta è la via d'uscita, così l'app non resta mai in un guscio
// vuoto e il vincolo assoluto di Giuseppe resta in piedi (il player
// IPTV deve rimanere utilizzabile anche senza account Streamix).
//
// In basso, la nota che le credenziali IPTV restano solo su questo
// dispositivo e non vengono sincronizzate con l'account Streamix
// (testo esatto in `FIRST_RUN_IPTV_NOTE`, `firstRunPrompt.ts`).
// Stile: stessa card delle altre modali (sfondo, bordi, bottoni del
// login e di `PwaInstallModal`); nessuna nuova dipendenza.

import React, { useEffect, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fontStack, radii } from '../theme/colors';
import { isCompactWidth } from '../theme/breakpoints';
import { FIRST_RUN_IPTV_NOTE } from '../services/firstRunPrompt';
import { StreamixSignInForm } from './StreamixSignInForm';

interface StreamixFirstRunModalProps {
  visible: boolean;
  /** Apre la modale di registrazione esistente. */
  onCreateAccount: () => void;
  /** Va al login IPTV come oggi (la scelta è ricordata da App). */
  onContinueWithoutAccount: () => void;
  /** Apre "Password dimenticata?" (modale di recupero in App). */
  onForgotPassword: () => void;
  /** Apre la registrazione dal modulo di login ("Crea account"). */
  onOpenSignUp: () => void;
}

type FirstRunStep = 'choice' | 'sign-in';

export const StreamixFirstRunModal: React.FC<StreamixFirstRunModalProps> = ({
  visible,
  onCreateAccount,
  onContinueWithoutAccount,
  onForgotPassword,
  onOpenSignUp,
}) => {
  const { width } = useWindowDimensions();
  const isMobile = isCompactWidth(width); // Fase 6: soglia compatta condivisa (600)
  const [step, setStep] = useState<FirstRunStep>('choice');

  // Quando la modale si chiude, si riparte sempre dalle tre scelte
  // (non dovrebbe riaprirsi: la scelta è ricordata, ma se succede
  // non deve restare sul login).
  useEffect(() => {
    if (!visible) setStep('choice');
  }, [visible]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {}}
      testID="first-run-prompt"
    >
      <View style={styles.backdrop}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.card, isMobile && styles.cardMobile]}>
            <View style={styles.header}>
              <View style={styles.iconCircle}>
                <Ionicons name="cloud-outline" size={28} color={colors.primary} />
              </View>
            </View>

            {step === 'choice' ? (
              <>
                <Text style={styles.title} testID="first-run-title">Vuoi un account Streamix?</Text>
                <Text style={styles.subtitle}>
                  Con un account Streamix i tuoi preferiti e la cronologia si
                  sincronizzano su tutti i tuoi dispositivi. È gratis e
                  facoltativo: puoi guardare la TV anche senza account.
                  L'account non è un servizio: serve solo a sincronizzare
                  i tuoi dati tra i tuoi dispositivi.
                </Text>

                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={onCreateAccount}
                  activeOpacity={0.8}
                  testID="first-run-create-account"
                >
                  <Ionicons name="person-add-outline" size={18} color={colors.onPrimary} />
                  <Text style={styles.primaryBtnText}>Crea account Streamix</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => setStep('sign-in')}
                  activeOpacity={0.8}
                  testID="first-run-sign-in"
                >
                  <Ionicons name="log-in-outline" size={18} color={colors.textPrimary} />
                  <Text style={styles.secondaryBtnText}>Ho già un account Streamix</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.tertiaryBtn}
                  onPress={onContinueWithoutAccount}
                  activeOpacity={0.75}
                  testID="first-run-continue-guest"
                >
                  <Text style={styles.tertiaryBtnText}>Continua senza account</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.title}>Accedi a Streamix</Text>
                <Text style={styles.subtitle}>
                  Accedi con l'email e la password del tuo account Streamix.
                </Text>
                <StreamixSignInForm
                  onOpenSignUp={onOpenSignUp}
                  onForgotPassword={onForgotPassword}
                />
                <TouchableOpacity
                  style={styles.backBtn}
                  onPress={() => setStep('choice')}
                  activeOpacity={0.75}
                  testID="first-run-back"
                >
                  <Ionicons name="arrow-back-outline" size={16} color={colors.primary} />
                  <Text style={styles.backBtnText}>Torna alle scelte</Text>
                </TouchableOpacity>
              </>
            )}

            <Text style={styles.note} testID="first-run-iptv-note">{FIRST_RUN_IPTV_NOTE}</Text>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.modalOverlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
  },
  card: {
    width: '100%',
    maxWidth: 440,
    // Sfondo foglio dell'anteprima Apple TV+ approvata.
    backgroundColor: '#161618',
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.5,
    shadowRadius: 24,
    elevation: 10,
  },
  cardMobile: {
    padding: 20,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.glassButton,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: {
    color: colors.textPrimary,
    fontFamily: fontStack,
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 6,
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 20,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: colors.primary,
    minHeight: 48,
    paddingVertical: 14,
    borderRadius: radii.pill,
    marginBottom: 10,
  },
  primaryBtnText: {
    color: colors.onPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: colors.glassButton,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 48,
    paddingVertical: 13,
    borderRadius: radii.pill,
    marginBottom: 10,
  },
  secondaryBtnText: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  tertiaryBtn: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  tertiaryBtnText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    marginTop: 4,
  },
  backBtnText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  note: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 14,
    marginTop: 14,
  },
});
