import React, { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { StudioButton, StudioScreen, studioStyles } from '../components/StudioScreen';
import { useContentBundle } from '../hooks/useContentBundle';
import { colors } from '../theme/colors';

const MINOR_FLAG_KEY = 'age_gate_minor_until:v1';
const MINOR_LOCK_MS = 24 * 60 * 60 * 1000;
const MINOR_MESSAGE = 'Ask a parent or guardian to subscribe from their own account';
const APP_VERSION = require('../../app.json')?.expo?.version || '1.0.0';

const PUBLIC_LEGAL_BASE = process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL
  ? process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL.replace(/\/privacy\/?$/, '')
  : 'https://orangeelixirs.com';

export default function AgeGateScreen({ navigation }) {
  const { bundle } = useContentBundle();
  const [birthYear, setBirthYear] = useState('');
  const [ageVerified, setAgeVerified] = useState(false);
  const [blockedMinor, setBlockedMinor] = useState(false);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState('');
  const [checkingFlag, setCheckingFlag] = useState(true);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(MINOR_FLAG_KEY)
      .then(raw => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (parsed?.adult === false && Number(parsed?.expiresAt) > Date.now()) {
          setBlockedMinor(true);
        } else {
          AsyncStorage.removeItem(MINOR_FLAG_KEY).catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setCheckingFlag(false);
      });
    return () => { active = false; };
  }, []);

  const openLegal = type => {
    const url = `${PUBLIC_LEGAL_BASE}/${type}`;
    Linking.openURL(url).catch(() => navigation.navigate('Legal'));
  };

  const handleCheckAge = async () => {
    setError('');
    const year = Number.parseInt(birthYear.trim(), 10);
    const currentYear = new Date().getFullYear();
    if (!Number.isInteger(year) || year < 1900 || year > currentYear) {
      setError('Enter a valid 4-digit birth year.');
      return;
    }
    if (currentYear - year < 18) {
      setBirthYear('');
      setBlockedMinor(true);
      try {
        await AsyncStorage.setItem(MINOR_FLAG_KEY, JSON.stringify({
          adult: false,
          expiresAt: Date.now() + MINOR_LOCK_MS,
        }));
      } catch {
      }
      return;
    }
    setBirthYear('');
    setAgeVerified(true);
  };

  const handleContinue = () => {
    if (!checked) return;
    const termsVersion = Number.isInteger(bundle.legal?.terms?.version) && bundle.legal.terms.version >= 1
      ? bundle.legal.terms.version
      : null;
    const privacyVersion = Number.isInteger(bundle.legal?.privacy?.version) && bundle.legal.privacy.version >= 1
      ? bundle.legal.privacy.version
      : null;
    navigation.replace('SignUp', {
      intent: 'subscribe',
      consentAccepted: true,
      appVersion: APP_VERSION,
      termsVersion,
      privacyVersion,
    });
  };

  if (checkingFlag) {
    return (
      <StudioScreen header>
        <Text style={studioStyles.body}>Checking…</Text>
      </StudioScreen>
    );
  }

  if (blockedMinor) {
    return (
      <StudioScreen header>
        <View style={styles.headerRow}>
          <Ionicons name="shield-outline" size={28} color={colors.brandPrimary} />
          <Text accessibilityRole="header" style={studioStyles.heading}>Adult account required</Text>
        </View>
        <View style={studioStyles.card}>
          <Text style={studioStyles.body}>{MINOR_MESSAGE}</Text>
        </View>
        <StudioButton title="Back" secondary onPress={() => navigation.goBack()} />
      </StudioScreen>
    );
  }

  return (
    <StudioScreen header>
      <View style={styles.headerRow}>
        <Ionicons name="shield-checkmark-outline" size={28} color={colors.brandPrimary} />
        <Text accessibilityRole="header" style={studioStyles.heading}>Before you continue</Text>
      </View>

      {!ageVerified ? (
        <>
          <Text style={studioStyles.body}>
            Enter your birth year to confirm you are 18 or older. This is checked on your device and is not stored.
          </Text>
          <View style={studioStyles.card}>
            <Text style={studioStyles.label}>Birth year</Text>
            <TextInput
              accessibilityLabel="Birth year"
              style={styles.input}
              value={birthYear}
              onChangeText={text => setBirthYear(text.replace(/[^0-9]/g, '').slice(0, 4))}
              keyboardType="number-pad"
              placeholder="YYYY"
              placeholderTextColor={colors.textSecondary}
              maxLength={4}
            />
            {!!error && <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>}
          </View>
          <StudioButton title="Continue" onPress={handleCheckAge} disabled={birthYear.length !== 4} />
        </>
      ) : (
        <>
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
            <Text style={styles.checkboxText}>
              I am 18 or older and I am the account holder; any learner under 18 uses this account under my supervision. I agree to the{' '}
              <Text accessibilityRole="link" style={styles.link} onPress={() => openLegal('terms')}>Terms</Text>
              {' '}and{' '}
              <Text accessibilityRole="link" style={styles.link} onPress={() => openLegal('privacy')}>Privacy Policy</Text>.
            </Text>
          </TouchableOpacity>
          <StudioButton title="Continue to sign in" disabled={!checked} onPress={handleContinue} />
        </>
      )}
    </StudioScreen>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    color: colors.textPrimary,
    backgroundColor: '#FFFFFF',
  },
  checkboxRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, minHeight: 44, paddingVertical: 8 },
  checkboxText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  link: { color: colors.brandPrimary, textDecorationLine: 'underline', fontWeight: '600' },
});
