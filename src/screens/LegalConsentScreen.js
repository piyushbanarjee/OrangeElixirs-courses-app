import React, { useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { signOut } from 'firebase/auth';
import { Ionicons } from '@expo/vector-icons';
import { StudioButton, StudioScreen, studioStyles } from '../components/StudioScreen';
import { auth } from '../config/firebase';
import { lockSession } from '../security/session';
import { clearUserPdfCache } from '../services/pdfCache';
import { resetPurchases } from '../services/purchases';
import { studentApi } from '../services/studentApi';
import { colors } from '../theme/colors';

const APP_VERSION = require('../../app.json')?.expo?.version || '1.0.0';
const PUBLIC_LEGAL_BASE = process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL
  ? process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL.replace(/\/privacy\/?$/, '')
  : 'https://orangeelixirs.com';

export default function LegalConsentScreen({ items = [], onAccepted, onDecline }) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const acceptAll = async () => {
    if (!checked || busy) return;
    setBusy(true);
    setError('');
    try {
      for (const item of items) {
        await studentApi('/legal/accept', {
          type: item.type,
          version: item.latestVersion,
          appVersion: APP_VERSION,
        });
      }
      onAccepted?.();
    } catch (e) {
      setError(e?.message || 'Could not record consent. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleDecline = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const uid = auth.currentUser?.uid;
      if (uid) await clearUserPdfCache(uid).catch(() => {});
      await resetPurchases().catch(() => {});
      await signOut(auth);
      lockSession();
      onDecline?.();
    } catch (e) {
      setError(e?.message || 'Could not sign out. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudioScreen>
      <View style={styles.headerRow}>
        <Ionicons name="shield-checkmark-outline" size={28} color={colors.brandPrimary}/>
        <Text accessibilityRole="header" style={studioStyles.heading}>Updated documents</Text>
      </View>
      <Text style={studioStyles.body}>
        Please review and accept the updated published document versions to continue using the app.
      </Text>
      <View style={studioStyles.card}>
        {items.map(item => (
          <View key={item.type} style={styles.docBlock}>
            <View style={styles.docRow}>
              <Ionicons name="document-text-outline" size={18} color={colors.textSecondary}/>
              <View style={styles.docInfo}>
                <Text style={styles.docText}>{item.title || item.type.toUpperCase()} · v{item.latestVersion}</Text>
                {!!item.changeSummary && <Text style={styles.summaryText}>{item.changeSummary}</Text>}
              </View>
              <TouchableOpacity
                accessibilityRole="link"
                style={styles.openLink}
                onPress={() => Linking.openURL(`${PUBLIC_LEGAL_BASE}/${item.type}`).catch(() => {})}
              >
                <Text style={styles.openLinkText}>Open</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </View>
      <TouchableOpacity
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        style={styles.checkboxRow}
        onPress={() => setChecked(v => !v)}
      >
        <Ionicons
          name={checked ? 'checkbox' : 'square-outline'}
          size={24}
          color={checked ? colors.brandPrimary : colors.textSecondary}
        />
        <Text style={styles.checkboxText}>I have read and accept the updated document versions listed above.</Text>
      </TouchableOpacity>
      {!!error && <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>}
      <StudioButton
        title={busy ? 'Saving…' : 'Accept and continue'}
        disabled={!checked || busy}
        onPress={acceptAll}
      />
      <StudioButton
        title="Decline and sign out"
        secondary
        disabled={busy}
        onPress={handleDecline}
      />
    </StudioScreen>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  docBlock: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSubtle, paddingVertical: 6 },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  docInfo: { flex: 1, gap: 2 },
  docText: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  summaryText: { fontSize: 12, color: colors.textSecondary },
  openLink: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end', paddingHorizontal: 4 },
  openLinkText: { fontSize: 14, fontWeight: '600', color: colors.brandPrimary, textDecorationLine: 'underline' },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingVertical: 8 },
  checkboxText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textPrimary },
});
