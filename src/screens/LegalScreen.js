import React from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { StudioButton, StudioScreen, studioStyles } from '../components/StudioScreen';
import { useContentBundle } from '../hooks/useContentBundle';
import { colors } from '../theme/colors';

const LEGAL_TYPES = [
  ['privacy', 'Privacy Policy'],
  ['terms', 'Terms of Use'],
  ['refund', 'Refund Policy'],
  ['disclaimer', 'Disclaimer'],
];

const PUBLIC_LEGAL_BASE = process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL
  ? process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL.replace(/\/privacy\/?$/, '')
  : 'https://orangeelixirs.com';

export default function LegalScreen() {
  const { bundle } = useContentBundle();
  const legal = bundle.legal || {};

  return (
    <StudioScreen header>
      <Text accessibilityRole="header" style={studioStyles.heading}>Legal & policies</Text>
      {LEGAL_TYPES.map(([key, fallbackLabel]) => {
        const doc = legal[key];
        return (
          <View key={key} style={studioStyles.card}>
            <Text accessibilityRole="header" style={studioStyles.label}>
              {doc?.title || fallbackLabel}
            </Text>
            {doc ? (
              <>
                <Text style={styles.meta}>
                  Version {doc.version}
                  {doc.effectiveAt ? ` · Effective ${new Date(doc.effectiveAt).toLocaleDateString()}` : ''}
                </Text>
                {!!doc.body && <Text style={studioStyles.body}>{doc.body}</Text>}
              </>
            ) : (
              <Text style={studioStyles.body}>Not published yet.</Text>
            )}
            <StudioButton
              title={`Open ${fallbackLabel}`}
              secondary
              onPress={() => Linking.openURL(`${PUBLIC_LEGAL_BASE}/${key}`).catch(() => {})}
            />
          </View>
        );
      })}
    </StudioScreen>
  );
}

const styles = StyleSheet.create({
  meta: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
});
