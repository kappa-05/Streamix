// Modulo di login dell'account Streamix, riusabile (modifica primo
// avvio richiesta da Giuseppe, 2026-12-11).
//
// Estratto dalla sezione Account di Impostazioni (`SettingsScreen.tsx`,
// Fase 4 Blocco 5) senza cambiarne testi né comportamento: stessi campi
// (email + password), stessa validazione, stesso accesso via
// `signInStreamix`, stesso errore, stesso reinvio dell'email di
// conferma quando l'account non è confermato. La sessione attiva viene
// rilevata dall'ascolto in `App.tsx` (SIGNED_IN), come prima: qui non
// si tocca `streamixUser` direttamente.
//
// Usi: Impostazioni (come prima) e passo "Ho già un account" della
// schermata di primo avvio (`StreamixFirstRunModal.tsx`).

import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii } from '../theme/colors';
import {
  getStreamixClient,
  resendStreamixConfirmation,
  signInStreamix,
  validateSignInInput,
} from '../services/streamixAuth';

interface StreamixSignInFormProps {
  /** Apre la registrazione (link "Non hai un account? Crea account"). */
  onOpenSignUp?: () => void;
  /** Apre "Password dimenticata?" (modale di recupero). */
  onForgotPassword: () => void;
  /** Chiamato dopo un accesso riuscito (es. per azzerare avvisi). */
  onSignInSuccess?: () => void;
}

export const StreamixSignInForm: React.FC<StreamixSignInFormProps> = ({
  onOpenSignUp,
  onForgotPassword,
  onSignInSuccess,
}) => {
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginFieldErrors, setLoginFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginNeedsConfirmation, setLoginNeedsConfirmation] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resendDone, setResendDone] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const handleSignIn = async () => {
    const validation = validateSignInInput({ email: loginEmail, password: loginPassword });
    setLoginFieldErrors(validation.errors);
    if (!validation.valid) return;
    setLoginLoading(true);
    setLoginError(null);
    setLoginNeedsConfirmation(false);
    try {
      const client = getStreamixClient();
      const result = await signInStreamix(client, { email: loginEmail, password: loginPassword });
      if (!result.ok) {
        setLoginError(result.error || 'Si è verificato un errore. Riprova.');
        setLoginNeedsConfirmation(Boolean(result.needsConfirmation));
        return;
      }
      // Accesso riuscito: la sessione è attiva e l'ascolto in App
      // aggiorna `streamixUser`. Qui si svuota solo la password;
      // l'email resta per il prossimo accesso.
      setLoginPassword('');
      setLoginError(null);
      setLoginNeedsConfirmation(false);
      onSignInSuccess?.();
    } finally {
      setLoginLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    setResendLoading(true);
    setResendError(null);
    setResendDone(false);
    try {
      const client = getStreamixClient();
      const result = await resendStreamixConfirmation(client, loginEmail);
      if (!result.ok) {
        setResendError(result.error || 'Si è verificato un errore. Riprova.');
        return;
      }
      setResendDone(true);
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <>
      {loginError && (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.accentRed} />
          <Text style={styles.errorBoxText}>{loginError}</Text>
        </View>
      )}
      {loginNeedsConfirmation && (
        <>
          {resendDone && (
            <View style={styles.infoBox}>
              <Ionicons name="checkmark-circle-outline" size={16} color={colors.accentGreen} />
              <Text style={styles.infoBoxText}>Email di conferma reinviata.</Text>
            </View>
          )}
          {resendError && (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.accentRed} />
              <Text style={styles.errorBoxText}>{resendError}</Text>
            </View>
          )}
          <TouchableOpacity
            style={[styles.actionButton, resendLoading && styles.actionButtonDisabled]}
            onPress={() => void handleResendConfirmation()}
            disabled={resendLoading}
            activeOpacity={0.75}
          >
            {resendLoading ? (
              <ActivityIndicator size="small" color={colors.textPrimary} />
            ) : (
              <Ionicons name="mail-outline" size={18} color={colors.textPrimary} />
            )}
            <Text style={styles.actionText}>Reinvia email di conferma</Text>
            <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
          </TouchableOpacity>
        </>
      )}
      <View style={styles.inputGroup}>
        <Text style={styles.label}>Email</Text>
        <TextInput
          style={[styles.input, focusedField === 'email' && styles.inputFocused]}
          onFocus={() => setFocusedField('email')}
          onBlur={() => setFocusedField(null)}
          placeholder="es. nome@example.com"
          placeholderTextColor={colors.textMuted}
          value={loginEmail}
          onChangeText={(v) => {
            setLoginEmail(v);
            if (loginFieldErrors.email) setLoginFieldErrors((p) => ({ ...p, email: undefined }));
          }}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        {loginFieldErrors.email && <Text style={styles.fieldError}>{loginFieldErrors.email}</Text>}
      </View>
      <View style={styles.inputGroup}>
        <Text style={styles.label}>Password</Text>
        <View style={styles.inputWrapper}>
          <TextInput
            style={[styles.input, focusedField === 'password' && styles.inputFocused, { paddingRight: 38 }]}
            onFocus={() => setFocusedField('password')}
            onBlur={() => setFocusedField(null)}
            placeholder="La tua password"
            placeholderTextColor={colors.textMuted}
            value={loginPassword}
            onChangeText={(v) => {
              setLoginPassword(v);
              if (loginFieldErrors.password) setLoginFieldErrors((p) => ({ ...p, password: undefined }));
            }}
            secureTextEntry={!showLoginPassword}
            autoCapitalize="none"
          />
          <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowLoginPassword(!showLoginPassword)}>
            <Ionicons name={showLoginPassword ? 'eye-off-outline' : 'eye-outline'} size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
        {loginFieldErrors.password && <Text style={styles.fieldError}>{loginFieldErrors.password}</Text>}
      </View>
      <TouchableOpacity
        style={[styles.submitBtn, loginLoading && styles.submitBtnDisabled]}
        onPress={() => void handleSignIn()}
        disabled={loginLoading}
        activeOpacity={0.75}
      >
        {loginLoading ? (
          <ActivityIndicator size="small" color={colors.onPrimary} />
        ) : (
          <Text style={styles.submitBtnText}>Accedi</Text>
        )}
      </TouchableOpacity>
      <View style={styles.loginLinks}>
        {onOpenSignUp && (
          <TouchableOpacity onPress={onOpenSignUp} activeOpacity={0.75}>
            <Text style={styles.linkText}>Non hai un account? Crea account</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={onForgotPassword} activeOpacity={0.75}>
          <Text style={styles.linkText}>Password dimenticata?</Text>
        </TouchableOpacity>
      </View>
    </>
  );
};

// Stili copiati da `SettingsScreen.tsx` (Fase 4, Blocco 5): il modulo
// deve apparire identico in Impostazioni e nella schermata di primo
// avvio.
const styles = StyleSheet.create({
  inputGroup: { marginBottom: 10 },
  label: { color: colors.textSecondary, fontSize: 11, fontWeight: '600', marginBottom: 4 },
  inputWrapper: { position: 'relative', justifyContent: 'center' },
  input: { height: 44, backgroundColor: colors.card, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, color: colors.textPrimary, fontSize: 13 },
  inputFocused: { borderColor: colors.borderActive },
  eyeBtn: { position: 'absolute', right: 10, zIndex: 2, padding: 4 },
  fieldError: { color: colors.accentRed, fontSize: 11, marginTop: 4 },
  errorBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(250, 45, 72, 0.12)', borderWidth: 1, borderColor: 'rgba(250, 45, 72, 0.3)', borderRadius: radii.md, padding: 10, gap: 8, marginBottom: 12 },
  errorBoxText: { color: colors.accentRed, fontSize: 12, flex: 1 },
  infoBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(66, 201, 138, 0.12)', borderWidth: 1, borderColor: 'rgba(66, 201, 138, 0.3)', borderRadius: 6, padding: 10, gap: 8, marginBottom: 12 },
  infoBoxText: { color: colors.accentGreen, fontSize: 12, flex: 1 },
  actionButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 12, borderRadius: radii.md, backgroundColor: colors.card, marginTop: 7 },
  actionButtonDisabled: { opacity: 0.6 },
  actionText: { flex: 1, color: colors.textPrimary, fontSize: 12, fontWeight: '600' },
  submitBtn: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, minHeight: 44, height: 44, borderRadius: radii.pill, marginTop: 6 },
  submitBtnDisabled: { opacity: 0.6 },
  submitBtnText: { color: colors.onPrimary, fontSize: 13, fontWeight: '700' },
  loginLinks: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  linkText: { color: colors.primary, fontSize: 12, fontWeight: '600' },
});
