// Modale "Imposta/Cambia password" dell'account Streamix (Fase 4, Blocco 6).
//
// Due modalità, stessa schermata di inserimento:
// - `mode="change"`: da sessione attiva (voce "Cambia password" in
//   Impostazioni). Chiede la password ATTUALE, verificata con un
//   re-login silenzioso prima del cambio (`updateStreamixPassword`):
//   chi trova il dispositivo sbloccato non può cambiare la password e
//   bloccare fuori il proprietario.
// - `mode="recovery"`: dopo il click sul link di recupero nella mail
//   (l'app la apre da sola quando `handleStreamixAuthCallback`
//   restituisce `isRecovery: true`). Niente password attuale: il link
//   di recovery È l'autenticazione (`setStreamixRecoveryPassword`).
//   La modale si può chiudere senza impostare la password: l'utente
//   resta loggato (sessione di recovery) e può cambiarla dopo da
//   Impostazioni; non viene riaperta a ogni avvio (il recovery si
//   rileva solo dal callback, non dalla sessione persistente).
// In entrambi i casi la nuova password è di almeno 8 caratteri con
// conferma, e dopo l'impostazione l'utente resta loggato.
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
  getStreamixClient,
  setStreamixRecoveryPassword,
  updateStreamixPassword,
  validateNewPasswordInput,
} from '../services/streamixAuth';

export type StreamixSetPasswordMode = 'change' | 'recovery';

interface StreamixSetPasswordModalProps {
  visible: boolean;
  mode: StreamixSetPasswordMode;
  onClose: () => void;
}

export const StreamixSetPasswordModal: React.FC<StreamixSetPasswordModalProps> = ({ visible, mode, onClose }) => {
  const { width } = useWindowDimensions();
  const isMobile = isCompactWidth(width); // Fase 6: soglia compatta condivisa (600)
  const isRecovery = mode === 'recovery';

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<{
    currentPassword?: string;
    password?: string;
    confirmPassword?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const resetState = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setFieldErrors({});
    setFormError(null);
    setLoading(false);
    setDone(false);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleSubmit = async () => {
    const validation = validateNewPasswordInput({ password: newPassword, confirmPassword });
    const errors: { currentPassword?: string; password?: string; confirmPassword?: string } = {
      ...validation.errors,
    };
    if (!isRecovery && !currentPassword) {
      errors.currentPassword = 'Inserisci la password attuale.';
    }
    setFieldErrors(errors);
    if (!validation.valid || Object.keys(errors).length > 0) return;

    setLoading(true);
    setFormError(null);
    try {
      const client = getStreamixClient();
      const result = isRecovery
        ? await setStreamixRecoveryPassword(client, { password: newPassword, confirmPassword })
        : await updateStreamixPassword(client, { currentPassword, newPassword, confirmPassword });
      if (!result.ok) {
        const message = result.error || 'Si è verificato un errore. Riprova.';
        // La password attuale sbagliata è un errore di campo, non generico.
        if (!isRecovery && message.includes('password attuale')) {
          setFieldErrors((p) => ({ ...p, currentPassword: message }));
        } else {
          setFormError(message);
        }
        return;
      }
      setDone(true);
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
              <Text style={styles.title}>{isRecovery ? 'Imposta la nuova password' : 'Cambia password'}</Text>
              <Text style={styles.subtitle}>
                {isRecovery
                  ? 'Hai richiesto il recupero password: imposta la nuova password per il tuo account Streamix.'
                  : 'Per sicurezza ti chiediamo prima la password attuale.'}
              </Text>
            </View>

            {!clientConfigured ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.accentRed} />
                <Text style={styles.errorBoxText}>Account Streamix non disponibile su questo dispositivo.</Text>
              </View>
            ) : done ? (
              <View>
                <View style={styles.doneBox}>
                  <Ionicons name="checkmark-circle-outline" size={26} color={colors.accentGreen} />
                  <Text style={styles.doneTitle}>Password aggiornata</Text>
                  <Text style={styles.doneText}>
                    {isRecovery
                      ? 'La nuova password è attiva: da ora accedi con questa.'
                      : 'La nuova password è attiva: da ora accedi con questa. La sessione su questo dispositivo resta valida.'}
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

                {!isRecovery && (
                  <View style={styles.inputGroup}>
                    <Text style={styles.label}>Password attuale</Text>
                    <View style={styles.inputWrapper}>
                      <TextInput
                        style={[styles.input, focusedField === 'currentPassword' && styles.inputFocused, { paddingRight: 38 }]}
                        onFocus={() => setFocusedField('currentPassword')}
                        onBlur={() => setFocusedField(null)}
                        placeholder="La tua password attuale"
                        placeholderTextColor={colors.textMuted}
                        value={currentPassword}
                        onChangeText={(v) => {
                          setCurrentPassword(v);
                          if (fieldErrors.currentPassword) setFieldErrors((p) => ({ ...p, currentPassword: undefined }));
                        }}
                        secureTextEntry={!showCurrentPassword}
                        autoCapitalize="none"
                      />
                      <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowCurrentPassword(!showCurrentPassword)}>
                        <Ionicons name={showCurrentPassword ? 'eye-off-outline' : 'eye-outline'} size={16} color={colors.textMuted} />
                      </TouchableOpacity>
                    </View>
                    {fieldErrors.currentPassword && <Text style={styles.fieldError}>{fieldErrors.currentPassword}</Text>}
                  </View>
                )}

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Nuova password</Text>
                  <View style={styles.inputWrapper}>
                    <TextInput
                      style={[styles.input, focusedField === 'newPassword' && styles.inputFocused, { paddingRight: 38 }]}
                      onFocus={() => setFocusedField('newPassword')}
                      onBlur={() => setFocusedField(null)}
                      placeholder="Almeno 8 caratteri"
                      placeholderTextColor={colors.textMuted}
                      value={newPassword}
                      onChangeText={(v) => {
                        setNewPassword(v);
                        if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
                      }}
                      secureTextEntry={!showNewPassword}
                      autoCapitalize="none"
                    />
                    <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowNewPassword(!showNewPassword)}>
                      <Ionicons name={showNewPassword ? 'eye-off-outline' : 'eye-outline'} size={16} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                  {fieldErrors.password && <Text style={styles.fieldError}>{fieldErrors.password}</Text>}
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Conferma nuova password</Text>
                  <View style={styles.inputWrapper}>
                    <TextInput
                      style={[styles.input, focusedField === 'confirmPassword' && styles.inputFocused, { paddingRight: 38 }]}
                      onFocus={() => setFocusedField('confirmPassword')}
                      onBlur={() => setFocusedField(null)}
                      placeholder="Ripeti la nuova password"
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
                  onPress={() => void handleSubmit()}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color={colors.onPrimary} />
                  ) : (
                    <Text style={styles.submitBtnText}>{isRecovery ? 'Imposta password' : 'Cambia password'}</Text>
                  )}
                </TouchableOpacity>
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
  doneBox: {
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: 18,
    marginBottom: 12,
  },
  doneTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 10,
  },
  doneText: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 8,
  },
});
