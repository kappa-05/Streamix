// Modale di registrazione dell'account Streamix (Fase 4, Blocco 4).
//
// Separata dal login IPTV (`LoginModal.tsx`, che resta intatta): qui si
// crea solo l'account Streamix, facoltativo, che servirà per la
// sincronizzazione (Blocco 8). Dopo la registrazione l'utente NON è
// loggato: Supabase invia l'email di conferma e la modale mostra lo
// stato "controlla la tua email" con il reinvio. La conferma vera
// (click sul link) viene gestita all'avvio in `App.tsx` tramite
// `handleStreamixAuthCallback`.
// La modale non si apre se Supabase non è configurato: la voce in
// Impostazioni è nascosta in quel caso (guardia guest del Blocco 1);
// qui c'è comunque un messaggio di fallback se il client è null.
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
  resendStreamixConfirmation,
  signUpStreamix,
  validateSignUpInput,
} from '../services/streamixAuth';

interface StreamixSignUpModalProps {
  visible: boolean;
  onClose: () => void;
}

type ModalStep = 'form' | 'sent';

export const StreamixSignUpModal: React.FC<StreamixSignUpModalProps> = ({ visible, onClose }) => {
  const { width } = useWindowDimensions();
  const isMobile = isCompactWidth(width); // Fase 6: soglia compatta condivisa (600)

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
    confirmPassword?: string;
    displayName?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<ModalStep>('form');
  const [sentEmail, setSentEmail] = useState('');
  const [resendLoading, setResendLoading] = useState(false);
  const [resendDone, setResendDone] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const resetState = () => {
    setDisplayName('');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setFieldErrors({});
    setFormError(null);
    setLoading(false);
    setStep('form');
    setSentEmail('');
    setResendLoading(false);
    setResendDone(false);
    setResendError(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleSignUp = async () => {
    const validation = validateSignUpInput({ email, password, confirmPassword, displayName });
    setFieldErrors(validation.errors);
    if (!validation.valid) return;

    setLoading(true);
    setFormError(null);
    try {
      const client = getStreamixClient();
      const result = await signUpStreamix(client, { email, password, confirmPassword, displayName }, getEmailRedirectTo());
      if (!result.ok) {
        setFormError(result.error || 'Si è verificato un errore. Riprova.');
        return;
      }
      if (!result.needsConfirmation) {
        // Conferma email disattivata nel progetto (non è il default):
        // l'utente è già loggato; la sessione viene rilevata all'avvio.
        setSentEmail(email.trim());
        setStep('sent');
        return;
      }
      setSentEmail(email.trim());
      setStep('sent');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResendLoading(true);
    setResendError(null);
    setResendDone(false);
    try {
      const client = getStreamixClient();
      const result = await resendStreamixConfirmation(client, sentEmail);
      if (!result.ok) {
        setResendError(result.error || 'Si è verificato un errore. Riprova.');
        return;
      }
      setResendDone(true);
    } finally {
      setResendLoading(false);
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
                <Ionicons name="person-add-outline" size={20} color={colors.primary} />
              </View>
              <Text style={styles.title}>Crea account Streamix</Text>
              <Text style={styles.subtitle}>
                Facoltativo: serve per sincronizzare preferiti e cronologia tra dispositivi. Senza account, Streamix funziona come sempre.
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
                    Abbiamo inviato un link di conferma a{'\n'}
                    <Text style={styles.sentEmail}>{sentEmail}</Text>
                    {'\n'}Cliccalo per attivare l'account. Finché non confermi, non sei ancora loggato.
                  </Text>
                </View>

                {resendDone && (
                  <View style={styles.resendOkBox}>
                    <Ionicons name="checkmark-circle-outline" size={16} color={colors.accentGreen} />
                    <Text style={styles.resendOkText}>Email di conferma reinviata.</Text>
                  </View>
                )}
                {resendError && (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={16} color={colors.accentRed} />
                    <Text style={styles.errorBoxText}>{resendError}</Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.submitBtn, styles.secondaryBtn, resendLoading && styles.submitBtnDisabled]}
                  onPress={() => void handleResend()}
                  disabled={resendLoading}
                >
                  {resendLoading ? (
                    <ActivityIndicator size="small" color={colors.textPrimary} />
                  ) : (
                    <Text style={[styles.submitBtnText, styles.secondaryBtnText]}>Reinvia email di conferma</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity style={[styles.submitBtn, { marginTop: 8 }]} onPress={handleClose}>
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
                  <Text style={styles.label}>Nome visualizzato (facoltativo)</Text>
                  <TextInput
                    style={[styles.input, focusedField === 'displayName' && styles.inputFocused]}
                    onFocus={() => setFocusedField('displayName')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="Il tuo nome"
                    placeholderTextColor={colors.textMuted}
                    value={displayName}
                    onChangeText={(v) => {
                      setDisplayName(v);
                      if (fieldErrors.displayName) setFieldErrors((p) => ({ ...p, displayName: undefined }));
                    }}
                  />
                  {fieldErrors.displayName && <Text style={styles.fieldError}>{fieldErrors.displayName}</Text>}
                </View>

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
                      if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
                    }}
                    autoCapitalize="none"
                    keyboardType="email-address"
                  />
                  {fieldErrors.email && <Text style={styles.fieldError}>{fieldErrors.email}</Text>}
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Password</Text>
                  <View style={styles.inputWrapper}>
                    <TextInput
                      style={[styles.input, focusedField === 'password' && styles.inputFocused, { paddingRight: 38 }]}
                      onFocus={() => setFocusedField('password')}
                      onBlur={() => setFocusedField(null)}
                      placeholder="Almeno 8 caratteri"
                      placeholderTextColor={colors.textMuted}
                      value={password}
                      onChangeText={(v) => {
                        setPassword(v);
                        if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
                      }}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                    />
                    <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowPassword(!showPassword)}>
                      <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={16} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                  {fieldErrors.password && <Text style={styles.fieldError}>{fieldErrors.password}</Text>}
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Conferma password</Text>
                  <View style={styles.inputWrapper}>
                    <TextInput
                      style={[styles.input, focusedField === 'confirmPassword' && styles.inputFocused, { paddingRight: 38 }]}
                      onFocus={() => setFocusedField('confirmPassword')}
                      onBlur={() => setFocusedField(null)}
                      placeholder="Ripeti la password"
                      placeholderTextColor={colors.textMuted}
                      value={confirmPassword}
                      onChangeText={(v) => {
                        setConfirmPassword(v);
                        if (fieldErrors.confirmPassword) setFieldErrors((p) => ({ ...p, confirmPassword: undefined }));
                      }}
                      secureTextEntry={!showConfirmPassword}
                      autoCapitalize="none"
                    />
                    <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowConfirmPassword(!showConfirmPassword)}>
                      <Ionicons name={showConfirmPassword ? 'eye-off-outline' : 'eye-outline'} size={16} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                  {fieldErrors.confirmPassword && <Text style={styles.fieldError}>{fieldErrors.confirmPassword}</Text>}
                </View>

                <TouchableOpacity
                  style={[styles.submitBtn, loading && styles.submitBtnDisabled]}
                  onPress={() => void handleSignUp()}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color={colors.onPrimary} />
                  ) : (
                    <Text style={styles.submitBtnText}>Crea account</Text>
                  )}
                </TouchableOpacity>

                <Text style={styles.privacyNote}>
                  L'account Streamix non contiene i dati del tuo provider IPTV: credenziali e playlist restano solo su questo dispositivo e non vengono mai sincronizzate.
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
  inputWrapper: {
    position: 'relative',
    justifyContent: 'center',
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
  eyeBtn: {
    position: 'absolute',
    right: 10,
    zIndex: 2,
    padding: 4,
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
  secondaryBtn: {
    backgroundColor: colors.glassButton,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryBtnText: {
    color: colors.textPrimary,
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
  resendOkBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(66, 201, 138, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(66, 201, 138, 0.3)',
    borderRadius: 6,
    padding: 10,
    gap: 8,
    marginBottom: 12,
  },
  resendOkText: {
    color: colors.accentGreen,
    fontSize: 12,
    flex: 1,
  },
});
