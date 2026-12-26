import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StudioButton, StudioScreen, studioStyles } from '../components/StudioScreen';
import { studentApi } from '../services/studentApi';
import { colors } from '../theme/colors';

export default function LegalConsentScreen({ items = [], onAccepted }) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const acceptAll = async () => {
    if (!checked || busy) return;
    setBusy(true);
    setError('');
    try {
      for (const item of items) {
        await studentApi('/legal/accept', { type: item.type, version: item.latestVersion });
      }
      onAccepted?.();
    } catch (e) {
      setError(e?.message || 'Could not record consent. Please try again.');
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
          <View key={item.type} style={styles.docRow}>
            <Ionicons name="document-text-outline" size={18} color={colors.textSecondary}/>
            <Text style={styles.docText}>{item.type.toUpperCase()} · v{item.latestVersion}</Text>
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
    </StudioScreen>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  docText: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingVertical: 8 },
  checkboxText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textPrimary },
});
