import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { Account } from '../types';
import {
  deleteStreamixAccount,
  getStreamixClient,
  resendStreamixConfirmation,
  signInStreamix,
  signOutStreamix,
  updateStreamixProfile,
  validateDisplayName,
  validateSignInInput,
} from '../services/streamixAuth';
import { StreamixPasswordResetModal } from './StreamixPasswordResetModal';
import { StreamixSetPasswordModal } from './StreamixSetPasswordModal';
import { syncStatusText, type SyncStatusInfo } from '../services/syncService';
import type { StreamixSessionNotice } from '../services/streamixAuth';

type DeviceMode = 'auto' | 'mobile' | 'desktop';

interface SettingsScreenProps {
  account: Account | null;
  deviceMode: DeviceMode;
  onSetDeviceMode: (mode: DeviceMode) => void;
  onOpenLogin: () => void;
  onLogout: () => void;
  onRefresh: () => void;
  onOpenInstallPwa?: () => void;
  /**
   * Account Streamix (Fase 4, Blocco 4): separato dall'account IPTV.
   * `onOpenStreamixSignUp` è presente solo quando Supabase è
   * configurato: se assente, l'intera sezione è nascosta e le
   * Impostazioni restano identiche a prima (guest).
   */
  streamixUser?: { email: string; displayName?: string } | null;
  onOpenStreamixSignUp?: () => void;
  /**
   * Avviso account (Fase 4, Blocco 9): sessione scaduta, sessione non
   * ripristinata offline, errore del link di conferma/recovery.
   * Mostrato nella sezione Account quando non c'è sessione; si chiude
   * con la X o al login riuscito.
   */
  streamixSessionNotice?: StreamixSessionNotice | null;
  onDismissStreamixSessionNotice?: () => void;
  /**
   * Stato sync (Fase 4, Blocco 8): mostrato nella sezione Account
   * Streamix quando c'è una sessione. Assente in guest (nessuna sync).
   */
  syncStatus?: SyncStatusInfo | null;
  onSyncNow?: () => void;
}

const modeOptions: { value: DeviceMode; label: string; description: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'auto', label: 'Automatica', description: 'Adatta l’interfaccia alle dimensioni dello schermo', icon: 'phone-landscape-outline' },
  { value: 'desktop', label: 'Desktop', description: 'Utilizza sempre l’interfaccia per PC', icon: 'desktop-outline' },
  { value: 'mobile', label: 'Mobile', description: 'Utilizza sempre l’interfaccia compatta', icon: 'phone-portrait-outline' }
];

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  account,
  deviceMode,
  onSetDeviceMode,
  onOpenLogin,
  onLogout,
  onRefresh,
  onOpenInstallPwa,
  streamixUser,
  onOpenStreamixSignUp,
  streamixSessionNotice,
  onDismissStreamixSessionNotice,
  syncStatus,
  onSyncNow
}) => {
  // Login/logout Streamix (Fase 4, Blocco 5): la sezione Account
  // Streamix qui sotto mostra il modulo di login quando non c'è
  // sessione e la card con "Esci" quando c'è. Login e logout passano
  // dal servizio `streamixAuth`; lo stato `streamixUser` in App si
  // aggiorna da solo tramite l'ascolto dei cambi di sessione
  // (`subscribeStreamixAuthChanges`), quindi qui non serve alcun
  // callback verso l'alto: dopo l'accesso la sezione diventa la card
  // dell'account, dopo l'uscita torna il modulo. Il logout chiude
  // SOLO la sessione Streamix: account IPTV, preferiti e cronologia
  // locali non vengono toccati.
  // Recupero/cambio password (Fase 4, Blocco 6): "Password
  // dimenticata?" apre la modale di recupero; "Cambia password" apre
  // la modale di cambio (con password attuale, verificata con
  // re-login silenzioso). Entrambe sono modali locali a questa
  // schermata e non toccano il login IPTV.
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginFieldErrors, setLoginFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginNeedsConfirmation, setLoginNeedsConfirmation] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [signedOutInfo, setSignedOutInfo] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendDone, setResendDone] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [resetModalVisible, setResetModalVisible] = useState(false);
  const [changePasswordVisible, setChangePasswordVisible] = useState(false);
  // Profilo + eliminazione (Fase 4, Blocco 7): il nome visualizzato
  // si modifica in linea nella card (il nuovo nome arriva in App via
  // evento USER_UPDATED, quindi la card si aggiorna da sola);
  // "Elimina account" chiede una doppia conferma (pulsante, poi
  // pannello con checkbox di consapevolezza) e cancella i dati cloud
  // via RLS prima di chiudere la sessione. I dati IPTV locali non
  // vengono toccati in nessuno dei due casi.
  const [nameEditing, setNameEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameSaved, setNameSaved] = useState(false);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [deleteUnderstood, setDeleteUnderstood] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleSaveDisplayName = async () => {
    const validation = validateDisplayName(nameDraft);
    if (!validation.valid) {
      setNameError(validation.error || 'Controlla il nome e riprova.');
      return;
    }
    setNameSaving(true);
    setNameError(null);
    setNameSaved(false);
    try {
      const client = getStreamixClient();
      const result = await updateStreamixProfile(client, nameDraft);
      if (!result.ok) {
        setNameError(result.error || 'Si è verificato un errore. Riprova.');
        return;
      }
      // Nome salvato: l'ascolto USER_UPDATED in App aggiorna
      // `streamixUser` e la card mostra il nuovo nome senza ricaricare.
      setNameEditing(false);
      setNameSaved(true);
    } finally {
      setNameSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      const client = getStreamixClient();
      const result = await deleteStreamixAccount(client);
      if (!result.ok) {
        setDeleteError(result.error || 'Si è verificato un errore. Riprova.');
        return;
      }
      // Dati cloud eliminati e sessione chiusa: l'ascolto SIGNED_OUT
      // in App azzera `streamixUser` e la sezione torna al modulo di
      // login, con il messaggio di conferma. Il record dell'account
      // di accesso resta (serve la funzione server o la dashboard per
      // cancellarlo): lo dice il pannello di conferma, non lo si
      // nasconde.
      setDeleteConfirmVisible(false);
      setDeleteUnderstood(false);
      setSignedOutInfo('Account Streamix eliminato: nome, preferiti e cronologia sincronizzati sono stati rimossi dal cloud e l’accesso è stato chiuso.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleSignIn = async () => {
    const validation = validateSignInInput({ email: loginEmail, password: loginPassword });
    setLoginFieldErrors(validation.errors);
    if (!validation.valid) return;
    setLoginLoading(true);
    setLoginError(null);
    setLoginNeedsConfirmation(false);
    setSignedOutInfo(null);
    try {
      const client = getStreamixClient();
      const result = await signInStreamix(client, { email: loginEmail, password: loginPassword });
      if (!result.ok) {
        setLoginError(result.error || 'Si è verificato un errore. Riprova.');
        setLoginNeedsConfirmation(Boolean(result.needsConfirmation));
        return;
      }
      // Accesso riuscito: la sessione è attiva e l'ascolto in App
      // aggiorna `streamixUser` (la sezione diventa la card). Qui si
      // svuota solo la password; l'email resta per il prossimo accesso.
      setLoginPassword('');
      setLoginError(null);
      setLoginNeedsConfirmation(false);
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLogoutLoading(true);
    setLogoutError(null);
    try {
      const client = getStreamixClient();
      const result = await signOutStreamix(client);
      if (!result.ok) {
        setLogoutError(result.error || 'Si è verificato un errore. Riprova.');
        return;
      }
      // Uscita riuscita: l'ascolto in App azzera `streamixUser` e la
      // sezione torna al modulo di login, con il messaggio di conferma.
      setLoginPassword('');
      setSignedOutInfo('Sei uscito dall\u2019account Streamix. Puoi rientrare quando vuoi.');
    } finally {
      setLogoutLoading(false);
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
  <ScrollView style={styles.container} contentContainerStyle={styles.content}>
    <View style={styles.heading}>
      <Text style={styles.eyebrow}>PERSONALIZZAZIONE</Text>
      <Text style={styles.title}>Impostazioni</Text>
      <Text style={styles.subtitle}>Gestisci l’aspetto e le preferenze di Streamix.</Text>
    </View>

    <View style={styles.section}>
      <View style={styles.sectionHeading}>
        <Ionicons name="desktop-outline" size={18} color={colors.primary} />
        <Text style={styles.sectionTitle}>Aspetto e visualizzazione</Text>
      </View>
      <Text style={styles.helper}>Scegli quale interfaccia utilizzare. La preferenza viene salvata su questo dispositivo.</Text>
      <View style={styles.options}>
        {modeOptions.map((option) => {
          const selected = deviceMode === option.value;
          return (
            <TouchableOpacity
              key={option.value}
              style={[styles.option, selected && styles.optionSelected]}
              onPress={() => onSetDeviceMode(option.value)}
              activeOpacity={0.75}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <View style={[styles.optionIcon, selected && styles.optionIconSelected]}>
                <Ionicons name={option.icon} size={19} color={selected ? colors.primary : colors.textSecondary} />
              </View>
              <View style={styles.optionText}>
                <Text style={styles.optionTitle}>{option.label}</Text>
                <Text style={styles.optionDescription}>{option.description}</Text>
              </View>
              <Ionicons
                name={selected ? 'radio-button-on' : 'radio-button-off'}
                size={20}
                color={selected ? colors.primary : colors.textMuted}
              />
            </TouchableOpacity>
          );
        })}
      </View>
    </View>

    <View style={styles.section}>
      <View style={styles.sectionHeading}>
        <Ionicons name="person-circle-outline" size={19} color={colors.primary} />
        <Text style={styles.sectionTitle}>Account e playlist</Text>
      </View>
      <View style={styles.accountCard}>
        <View style={styles.accountIcon}>
          <Ionicons name="person" size={20} color={colors.primary} />
        </View>
        <View style={styles.accountInfo}>
          <Text style={styles.accountName}>{account ? (account.username || account.name || 'Account collegato') : 'Nessun account collegato'}</Text>
          <Text style={styles.accountMeta}>{account ? `${account.accountType === 'm3u' ? 'Playlist M3U' : 'Xtream'} · ${account.host || 'Playlist locale'}` : 'Accedi per caricare i tuoi contenuti'}</Text>
        </View>
        <View style={[styles.statusDot, account ? styles.statusOn : styles.statusOff]} />
      </View>
      <TouchableOpacity style={styles.actionButton} onPress={onOpenLogin} activeOpacity={0.75}>
        <Ionicons name="swap-horizontal-outline" size={18} color={colors.textPrimary} />
        <Text style={styles.actionText}>{account ? 'Cambia account o playlist' : 'Aggiungi account o playlist'}</Text>
        <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
      </TouchableOpacity>
      {account && (
        <TouchableOpacity style={styles.actionButton} onPress={onLogout} activeOpacity={0.75}>
          <Ionicons name="log-out-outline" size={18} color={colors.accentRed} />
          <Text style={[styles.actionText, { color: colors.accentRed }]}>Disconnetti account</Text>
          <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
        </TouchableOpacity>
      )}
    </View>

    {onOpenStreamixSignUp && (
      <View style={styles.section}>
        <View style={styles.sectionHeading}>
          <Ionicons name="cloud-outline" size={19} color={colors.primary} />
          <Text style={styles.sectionTitle}>Account Streamix</Text>
        </View>
        {streamixUser ? (
          <>
            <View style={styles.accountCard}>
              <View style={styles.accountIcon}>
                <Ionicons name="person" size={20} color={colors.primary} />
              </View>
              <View style={styles.accountInfo}>
                <Text style={styles.accountName}>{streamixUser.displayName || streamixUser.email}</Text>
                <Text style={styles.accountMeta}>Account confermato · {streamixUser.email}</Text>
              </View>
              <View style={[styles.statusDot, styles.statusOn]} />
            </View>
            {/* Sincronizzazione (Fase 4, Blocco 8): preferiti e cronologia
                tra dispositivi. Non blocca l'app: offline o in errore i
                dati locali restano intatti e la sync viene ritentata. */}
            <View style={styles.syncBox}>
              <Ionicons name="cloud-outline" size={18} color={colors.textPrimary} />
              <View style={styles.syncInfo}>
                <Text style={styles.syncTitle}>Sincronizzazione</Text>
                <Text style={styles.syncText}>{syncStatusText(syncStatus ?? { status: 'idle', lastSyncAt: null })}</Text>
                {(syncStatus?.status === 'offline' || syncStatus?.status === 'error') && (
                  <Text style={styles.syncNote}>I dati su questo dispositivo sono al sicuro: la sincronizzazione verrà ritentata da sola al ritorno della rete o al prossimo avvio.</Text>
                )}
              </View>
              {onSyncNow && (
                <TouchableOpacity
                  style={[styles.syncBtn, syncStatus?.status === 'syncing' && styles.submitBtnDisabled]}
                  onPress={() => void onSyncNow()}
                  disabled={syncStatus?.status === 'syncing'}
                  activeOpacity={0.75}
                >
                  <Text style={styles.syncBtnText}>Sincronizza ora</Text>
                </TouchableOpacity>
              )}
            </View>
            {logoutError && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.accentRed} />
                <Text style={styles.errorBoxText}>{logoutError}</Text>
              </View>
            )}
            {nameSaved && (
              <View style={styles.infoBox}>
                <Ionicons name="checkmark-circle-outline" size={16} color={colors.accentGreen} />
                <Text style={styles.infoBoxText}>Nome aggiornato.</Text>
              </View>
            )}
            {nameError && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.accentRed} />
                <Text style={styles.errorBoxText}>{nameError}</Text>
              </View>
            )}
            {nameEditing ? (
              <>
                <View style={styles.inputGroup}>
                  <Text style={styles.label}>Nome visualizzato</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="es. Giuseppe"
                    placeholderTextColor={colors.textMuted}
                    value={nameDraft}
                    onChangeText={(v) => {
                      setNameDraft(v);
                      if (nameError) setNameError(null);
                    }}
                    maxLength={60}
                    autoCapitalize="words"
                  />
                  <Text style={styles.helper}>Facoltativo, massimo 60 caratteri. Se lo lasci vuoto, verrà mostrata l’email.</Text>
                </View>
                <View style={styles.inlineButtons}>
                  <TouchableOpacity
                    style={[styles.submitBtn, styles.inlineButton, nameSaving && styles.submitBtnDisabled]}
                    onPress={() => void handleSaveDisplayName()}
                    disabled={nameSaving}
                    activeOpacity={0.75}
                  >
                    {nameSaving ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.submitBtnText}>Salva nome</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.secondaryBtn, styles.inlineButton]}
                    onPress={() => {
                      setNameEditing(false);
                      setNameError(null);
                    }}
                    disabled={nameSaving}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.secondaryBtnText}>Annulla</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <TouchableOpacity
                style={styles.actionButton}
                onPress={() => {
                  setNameDraft(streamixUser.displayName ?? '');
                  setNameSaved(false);
                  setNameError(null);
                  setNameEditing(true);
                }}
                activeOpacity={0.75}
              >
                <Ionicons name="pencil-outline" size={18} color={colors.textPrimary} />
                <Text style={styles.actionText}>Modifica nome visualizzato</Text>
                <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.actionButton}
              onPress={() => setChangePasswordVisible(true)}
              activeOpacity={0.75}
            >
              <Ionicons name="key-outline" size={18} color={colors.textPrimary} />
              <Text style={styles.actionText}>Cambia password</Text>
              <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionButton, logoutLoading && styles.actionButtonDisabled]}
              onPress={() => void handleSignOut()}
              disabled={logoutLoading}
              activeOpacity={0.75}
            >
              {logoutLoading ? (
                <ActivityIndicator size="small" color={colors.accentRed} />
              ) : (
                <Ionicons name="log-out-outline" size={18} color={colors.accentRed} />
              )}
              <Text style={[styles.actionText, { color: colors.accentRed }]}>Esci dall'account Streamix</Text>
              <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.actionButton}
              onPress={() => {
                setDeleteConfirmVisible(!deleteConfirmVisible);
                setDeleteError(null);
              }}
              activeOpacity={0.75}
            >
              <Ionicons name="trash-outline" size={18} color={colors.accentRed} />
              <Text style={[styles.actionText, { color: colors.accentRed }]}>Elimina account</Text>
              <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
            </TouchableOpacity>
            {deleteConfirmVisible && (
              <View style={styles.deletePanel}>
                <Text style={styles.deleteTitle}>Eliminare l’account Streamix?</Text>
                <Text style={styles.deleteText}>
                  Verranno eliminati definitivamente dal cloud il nome, i preferiti e la cronologia sincronizzati. L’account IPTV, i preferiti e la cronologia su questo dispositivo non vengono toccati.
                </Text>
                <Text style={styles.deleteText}>
                  L’account di accesso resterà attivo finché non verrà cancellato dalla dashboard: la cancellazione completa richiede la funzione server, non ancora attiva. Potrai comunque rientrare con la stessa email, ma troverai un profilo vuoto.
                </Text>
                <TouchableOpacity
                  style={styles.checkRow}
                  onPress={() => setDeleteUnderstood(!deleteUnderstood)}
                  activeOpacity={0.75}
                >
                  <Ionicons
                    name={deleteUnderstood ? 'checkbox' : 'square-outline'}
                    size={20}
                    color={deleteUnderstood ? colors.accentRed : colors.textMuted}
                  />
                  <Text style={styles.checkText}>Ho capito che i miei dati cloud saranno eliminati definitivamente</Text>
                </TouchableOpacity>
                {deleteError && (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={16} color={colors.accentRed} />
                    <Text style={styles.errorBoxText}>{deleteError}</Text>
                  </View>
                )}
                <View style={styles.inlineButtons}>
                  <TouchableOpacity
                    style={[styles.deleteBtn, styles.inlineButton, (!deleteUnderstood || deleteLoading) && styles.submitBtnDisabled]}
                    onPress={() => void handleDeleteAccount()}
                    disabled={!deleteUnderstood || deleteLoading}
                    activeOpacity={0.75}
                  >
                    {deleteLoading ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.submitBtnText}>Elimina definitivamente</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.secondaryBtn, styles.inlineButton]}
                    onPress={() => {
                      setDeleteConfirmVisible(false);
                      setDeleteUnderstood(false);
                      setDeleteError(null);
                    }}
                    disabled={deleteLoading}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.secondaryBtnText}>Annulla</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
            <Text style={styles.helper}>Uscire chiude solo la sessione Streamix: l'account IPTV, i preferiti e la cronologia su questo dispositivo restano come sono.</Text>
          </>
        ) : (
          <>
            {/* Avviso account (Fase 4, Blocco 9): sessione scaduta, non
                ripristinata offline o link scaduto. Non blocca nulla:
                si chiude con la X, sparisce al login riuscito. */}
            {streamixSessionNotice && (
              <View style={styles.noticeBox}>
                <Ionicons name="alert-circle-outline" size={16} color="#e8b85b" />
                <Text style={styles.noticeBoxText}>{streamixSessionNotice.message}</Text>
                {onDismissStreamixSessionNotice && (
                  <TouchableOpacity
                    onPress={onDismissStreamixSessionNotice}
                    accessibilityLabel="Chiudi avviso account Streamix"
                    activeOpacity={0.75}
                  >
                    <Ionicons name="close-outline" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                )}
              </View>
            )}
            <Text style={styles.helper}>Facoltativo: l'account Streamix serve per sincronizzare preferiti e cronologia tra dispositivi. Senza account, Streamix funziona come sempre e i dati IPTV restano solo su questo dispositivo.</Text>
            {signedOutInfo && (
              <View style={styles.infoBox}>
                <Ionicons name="checkmark-circle-outline" size={16} color={colors.accentGreen} />
                <Text style={styles.infoBoxText}>{signedOutInfo}</Text>
              </View>
            )}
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
                style={styles.input}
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
                  style={[styles.input, { paddingRight: 38 }]}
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
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.submitBtnText}>Accedi</Text>
              )}
            </TouchableOpacity>
            <View style={styles.loginLinks}>
              <TouchableOpacity onPress={onOpenStreamixSignUp} activeOpacity={0.75}>
                <Text style={styles.linkText}>Non hai un account? Crea account</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setResetModalVisible(true)} activeOpacity={0.75}>
                <Text style={styles.linkText}>Password dimenticata?</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
        <StreamixPasswordResetModal visible={resetModalVisible} onClose={() => setResetModalVisible(false)} />
        <StreamixSetPasswordModal visible={changePasswordVisible} mode="change" onClose={() => setChangePasswordVisible(false)} />
      </View>
    )}

    <View style={styles.section}>
      <View style={styles.sectionHeading}>
        <Ionicons name="refresh-circle-outline" size={19} color={colors.primary} />
        <Text style={styles.sectionTitle}>Gestione contenuti</Text>
      </View>
      <TouchableOpacity style={styles.actionButton} onPress={onRefresh} activeOpacity={0.75} disabled={!account}>
        <Ionicons name="refresh-outline" size={18} color={account ? colors.textPrimary : colors.textMuted} />
        <Text style={[styles.actionText, !account && styles.disabledText]}>Aggiorna catalogo e contenuti</Text>
        <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
      </TouchableOpacity>
      {onOpenInstallPwa && (
        <TouchableOpacity style={styles.actionButton} onPress={onOpenInstallPwa} activeOpacity={0.75}>
          <Ionicons name="download-outline" size={18} color={colors.textPrimary} />
          <Text style={styles.actionText}>Installa Streamix</Text>
          <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
        </TouchableOpacity>
      )}
    </View>

    <Text style={styles.footer}>Streamix · Impostazioni salvate localmente su questo dispositivo</Text>
  </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%', backgroundColor: colors.background },
  content: { padding: 24, paddingBottom: 48, maxWidth: 920, width: '100%', alignSelf: 'center' },
  heading: { marginBottom: 24 },
  eyebrow: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1.8, marginBottom: 7 },
  title: { color: colors.textPrimary, fontSize: 30, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 6 },
  section: { backgroundColor: colors.backgroundSecondary, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 18, marginBottom: 16 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 12 },
  sectionTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  helper: { color: colors.textMuted, fontSize: 12, lineHeight: 18, marginBottom: 12 },
  options: { gap: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, backgroundColor: colors.card },
  optionSelected: { borderColor: colors.primary, backgroundColor: 'rgba(59, 130, 246, 0.08)' },
  optionIcon: { width: 36, height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  optionIconSelected: { backgroundColor: 'rgba(59, 130, 246, 0.14)' },
  optionText: { flex: 1 },
  optionTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  optionDescription: { color: colors.textMuted, fontSize: 11, marginTop: 3 },
  accountCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, borderRadius: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, marginBottom: 8 },
  accountIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  accountInfo: { flex: 1 },
  accountName: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  accountMeta: { color: colors.textMuted, fontSize: 11, marginTop: 3 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusOn: { backgroundColor: colors.accentGreen },
  statusOff: { backgroundColor: colors.textMuted },
  actionButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 12, borderRadius: 9, backgroundColor: colors.card, marginTop: 7 },
  actionButtonDisabled: { opacity: 0.6 },
  actionText: { flex: 1, color: colors.textPrimary, fontSize: 12, fontWeight: '600' },
  disabledText: { color: colors.textMuted },
  // Login/logout Streamix (Fase 4, Blocco 5): stessi stilemi della
  // modale di registrazione del Blocco 4.
  inputGroup: { marginBottom: 10 },
  label: { color: colors.textSecondary, fontSize: 11, fontWeight: '600', marginBottom: 4 },
  inputWrapper: { position: 'relative', justifyContent: 'center' },
  input: { height: 38, backgroundColor: colors.card, borderRadius: 6, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, color: colors.textPrimary, fontSize: 13 },
  eyeBtn: { position: 'absolute', right: 10, zIndex: 2, padding: 4 },
  fieldError: { color: colors.accentRed, fontSize: 11, marginTop: 4 },
  errorBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(220, 38, 38, 0.12)', borderWidth: 1, borderColor: 'rgba(220, 38, 38, 0.3)', borderRadius: 6, padding: 10, gap: 8, marginBottom: 12 },
  errorBoxText: { color: colors.accentRed, fontSize: 12, flex: 1 },
  infoBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(66, 201, 138, 0.12)', borderWidth: 1, borderColor: 'rgba(66, 201, 138, 0.3)', borderRadius: 6, padding: 10, gap: 8, marginBottom: 12 },
  infoBoxText: { color: colors.accentGreen, fontSize: 12, flex: 1 },
  // Avviso account (Fase 4, Blocco 9): ambra, come il banner in App.
  noticeBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(232, 184, 91, 0.12)', borderWidth: 1, borderColor: 'rgba(232, 184, 91, 0.4)', borderRadius: 6, padding: 10, gap: 8, marginBottom: 12 },
  noticeBoxText: { color: colors.textPrimary, fontSize: 12, flex: 1, lineHeight: 17 },
  // Sincronizzazione (Fase 4, Blocco 8).
  syncBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 9, padding: 12, marginBottom: 12 },
  syncInfo: { flex: 1 },
  syncTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '700', marginBottom: 2 },
  syncText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  syncNote: { color: colors.textMuted, fontSize: 11, lineHeight: 16, marginTop: 4 },
  syncBtn: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 6, paddingHorizontal: 10, height: 32 },
  syncBtnText: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
  submitBtn: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, height: 40, borderRadius: 6, marginTop: 6 },
  submitBtnDisabled: { opacity: 0.6 },
  submitBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  // Profilo + eliminazione (Fase 4, Blocco 7).
  inlineButtons: { flexDirection: 'row', gap: 8, marginTop: 6 },
  inlineButton: { flex: 1, marginTop: 0 },
  secondaryBtn: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, height: 40, borderRadius: 6 },
  secondaryBtnText: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  deletePanel: { backgroundColor: 'rgba(220, 38, 38, 0.08)', borderWidth: 1, borderColor: 'rgba(220, 38, 38, 0.3)', borderRadius: 9, padding: 12, marginTop: 7 },
  deleteTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '700', marginBottom: 6 },
  deleteText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginBottom: 8 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginBottom: 10 },
  checkText: { color: colors.textPrimary, fontSize: 12, lineHeight: 17, flex: 1 },
  deleteBtn: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentRed, height: 40, borderRadius: 6 },
  loginLinks: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  linkText: { color: colors.primary, fontSize: 12, fontWeight: '600' },
  linkDisabled: { color: colors.textMuted },
  footer: { color: colors.textMuted, fontSize: 10, textAlign: 'center', marginTop: 8 }
});
