// Modale "Recupera password" dell'account Streamix (Fase 4, Blocco 6).
//
// Si apre dal link "Password dimenticata?" del modulo di login in
// Impostazioni. Invia l'email di recupero e mostra SEMPRE lo stato
// "Controlla la tua email" con un messaggio generico: con la
// protezione anti-enumerazione Supabase risponde successo anche se
// l'email non è registrata (e in quel caso non invia nulla), quindi la
// modale non rivela mai se l'email è registrata. Solo gli errori veri
// (email malformata, 429 rate limit, rete) vengono mostrati.
// Il click sul link nella mail riporta all'app: il callback di
// recovery è gestito all'avvio in `App.tsx` tramite
// `handleStreamixAuthCallback` (→ `isRecovery`) e apre
// `StreamixSetPasswordModal` in modalità recovery.
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fontStack, radii } from '../theme/colors';
import { isCompactWidth } from '../theme/breakpoints';
import {
  getEmailRedirectTo,
  getStreamixClient,
  requestStreamixPasswordReset,
  validatePasswordResetEmail,
} from '../services/streamixAuth';

interface StreamixPasswordResetModalProps {
  visible: boolean;
  onClose: () => void;
}

type ModalStep = 'form' | 'sent';

export const StreamixPasswordResetModal: React.FC<StreamixPasswordResetModalProps> = ({ visible, onClose }) => {
  const { width } = useWindowDimensions();
  const isMobile = isCompactWidth(width); // Fase 6: soglia compatta condivisa (600)

  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<ModalStep>('form');
  const [sentEmail, setSentEmail] = useState('');
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const resetState = () => {
    setEmail('');
    setFieldError(undefined);
    setFormError(null);
    setLoading(false);
    setStep('form');
    setSentEmail('');
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleRequestReset = async () => {
    const validation = validatePasswordResetEmail(email);
    setFieldError(validation.error);
    if (!validation.valid) return;

    setLoading(true);
    setFormError(null);
    try {
      const client = getStreamixClient();
      const result = await requestStreamixPasswordReset(client, email, getEmailRedirectTo());
      if (!result.ok) {
        setFormError(result.error || 'Si è verificato un errore. Riprova.');
        return;
      }
      // Anti-enumerazione: anche per un'email non registrata Supabase
      // risponde successo, quindi questo stato NON conferma che
      // l'account esista. Il testo è volutamente generico.
      setSentEmail(email.trim());
      setStep('sent');
    } finally {
      setLoading(false);
    }
  };

  if (!visible) return null;

  const clientConfigured = getStreamixClient() !== null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <View style={[styles.card, isMobile && styles.cardMobile]}>
          <TouchableOpacity style={styles.closeBtn} onPress={handleClose} accessibilityLabel="Chiudi">
            <Ionicons name="close" size={20} color={colors.textSecondary} />
          </TouchableOpacity>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
            <View style={styles.header}>
              <View style={styles.headerIconWrapper}>
                <Ionicons name="key-outline" size={20} color={colors.primary} />
              </View>
              <Text style={styles.title}>Recupera password</Text>
              <Text style={styles.subtitle}>
                Ti inviamo un link per reimpostare la password del tuo account Streamix.
              </Text>
            </View>

            {!clientConfigured ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.accentRed} />
                <Text style={styles.errorBoxText}>Account Streamix non disponibile su questo dispositivo.</Text>
              </View>
            ) : step === 'sent' ? (
              <View>
                <View style={styles.sentBox}>
                  <Ionicons name="mail-outline" size={26} color={colors.primary} />
                  <Text style={styles.sentTitle}>Controlla la tua email</Text>
                  <Text style={styles.sentText}>
                    Se esiste un account Streamix con{'\n'}
                    <Text style={styles.sentEmail}>{sentEmail}</Text>
                    {'\n'}ti abbiamo inviato le istruzioni per reimpostare la password. Il link scade dopo poco: se non arriva, controlla anche lo spam.
                  </Text>
                </View>

                <TouchableOpacity style={styles.submitBtn} onPress={handleClose}>
                  <Text style={styles.submitBtnText}>Chiudi</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View>
                {formError && (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={16} color={colors.accentRed} />
                    <Text style={styles.errorBoxText}>{formError}</Text>
                  </View>
                )}

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Email</Text>
                  <TextInput
                    style={[styles.input, focusedField === 'email' && styles.inputFocused]}
                    onFocus={() => setFocusedField('email')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="es. nome@example.com"
                    placeholderTextColor={colors.textMuted}
                    value={email}
                    onChangeText={(v) => {
                      setEmail(v);
                      if (fieldError) setFieldError(undefined);
                    }}
                    autoCapitalize="none"
                    keyboardType="email-address"
                  />
                  {fieldError && <Text style={styles.fieldError}>{fieldError}</Text>}
                </View>

                <TouchableOpacity
                  style={[styles.submitBtn, loading && styles.submitBtnDisabled]}
                  onPress={() => void handleRequestReset()}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color={colors.onPrimary} />
                  ) : (
                    <Text style={styles.submitBtnText}>Invia link di recupero</Text>
                  )}
                </TouchableOpacity>

                <Text style={styles.privacyNote}>
                  Per sicurezza non ti diciamo se l'indirizzo è registrato: il messaggio è lo stesso in entrambi i casi.
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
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
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '92%',
    // Sfondo foglio dell'anteprima Apple TV+ approvata.
    backgroundColor: '#161618',
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
    overflow: 'hidden',
  },
  cardMobile: {
    maxWidth: '100%',
    maxHeight: '96%',
  },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 10,
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    backgroundColor: colors.glassButton,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 20,
  },
  header: {
    alignItems: 'center',
    marginBottom: 14,
  },
  headerIconWrapper: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  title: {
    color: colors.textPrimary,
    fontFamily: fontStack,
    fontSize: 20,
    fontWeight: '800',
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 3,
    lineHeight: 17,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(250, 45, 72, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(250, 45, 72, 0.3)',
    borderRadius: radii.md,
    padding: 10,
    gap: 8,
    marginBottom: 12,
  },
  errorBoxText: {
    color: colors.accentRed,
    fontSize: 12,
    flex: 1,
  },
  inputGroup: {
    marginBottom: 10,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 4,
  },
  input: {
    height: 44,
    backgroundColor: colors.card,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    color: colors.textPrimary,
    fontSize: 13,
  },
  inputFocused: {
    borderColor: colors.borderActive
  },
  fieldError: {
    color: colors.accentRed,
    fontSize: 11,
    marginTop: 4,
  },
  submitBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    minHeight: 44,
    height: 44,
    borderRadius: radii.pill,
    marginTop: 6,
  },
  submitBtnDisabled: {
    opacity: 0.6,
  },
  submitBtnText: {
    color: colors.onPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  privacyNote: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 12,
  },
  sentBox: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: 18,
    marginBottom: 12,
  },
  sentTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 10,
  },
  sentText: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 8,
  },
  sentEmail: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
});
