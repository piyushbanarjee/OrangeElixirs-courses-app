import React, { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Platform, StyleSheet, Switch, Text, View } from 'react-native';
import { signOut } from 'firebase/auth';
import { auth } from '../config/firebase';
import { confirmAccountIdentity, linkIdentity } from '../services/accountIdentity';
import { studentApi } from '../services/studentApi';
import { clearUserPdfCache } from '../services/pdfCache';
import { clearBiometricPref, getBiometricAvailability, isBiometricEnabled, setBiometricEnabled } from '../security/biometrics';
import { pinStore } from '../security/pin';
import { lockSession } from '../security/session';
import { resetPurchases, restorePurchases } from '../services/purchases';
import { StudioButton, StudioScreen, studio, studioStyles } from '../components/StudioScreen';
import { colors } from '../theme/colors';

async function leaveAccount(navigation) {
  const uid = auth.currentUser?.uid;
  if (uid) {
    await clearUserPdfCache(uid).catch(() => {});
    await pinStore.clearPin(uid).catch(() => {});
    await clearBiometricPref(uid);
  }
  await resetPurchases();
  await signOut(auth);
  lockSession();
  navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
}

export function AccountSettingsScreen({ navigation }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  function confirm() {
    Alert.alert(
      'Schedule account deletion?',
      'Your account will be deleted after 30 days. Sign in again before the deadline to cancel the request.',
      [
        { text: 'Keep account', style: 'cancel' },
        { text: 'Schedule deletion', style: 'destructive', onPress: schedule },
      ],
    );
  }

  async function schedule() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('Sign in again to continue.');
      const hasGoogle = user.providerData.some(provider => provider.providerId === 'google.com');
      const { authorizationCode } = await confirmAccountIdentity(!hasGoogle);
      const { deleteAfter } = await studentApi('/account/deletion-request', {
        confirm: true,
        ...(authorizationCode ? { appleAuthorizationCode: authorizationCode } : {}),
      });
      await clearUserPdfCache(user.uid).catch(() => {});
      Alert.alert(
        'Deletion scheduled',
        'Your account is scheduled for deletion on ' +
          new Date(deleteAfter).toLocaleString() + '. Sign back in before then to cancel.',
        [{ text: 'Sign out', onPress: () => leaveAccount(navigation).catch(e => setError(e.message)) }],
        { cancelable: false },
      );
    } catch (e) {
      if (e.code !== 'ERR_REQUEST_CANCELED') setError(e.message || 'Could not schedule deletion.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <StudioScreen header>
      <Text accessibilityRole="header" style={studioStyles.heading}>Account</Text>
      <View style={studioStyles.card}>
        <Text style={studioStyles.label}>Delete account</Text>
        <Text style={studioStyles.body}>
          Deletion removes your profile and course access after 30 days. Signing back in before the deadline cancels it.
        </Text>
        {!!error && <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>}
        <StudioButton
          title={busy ? 'Scheduling…' : 'Request account deletion'}
          disabled={busy}
          secondary
          onPress={confirm}
        />
      </View>
    </StudioScreen>
  );
}

export default function SettingsScreen({ navigation }) {
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [version, setVersion] = useState(0);
  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [biometricOn, setBiometricOn] = useState(false);
  const user = auth.currentUser;
  const uid = user?.uid || '';
  const providers = new Set(user?.providerData.map(provider => provider.providerId));
  const reviewer = providers.has('password');

  useEffect(() => {
    let active = true;
    if (!uid) return undefined;
    Promise.all([getBiometricAvailability(), isBiometricEnabled(uid)]).then(([availability, enabled]) => {
      if (!active) return;
      setBiometricsAvailable(availability.available);
      setBiometricOn(availability.available && enabled);
    });
    return () => { active = false; };
  }, [uid]);

  const toggleBiometrics = async next => {
    if (!uid) return;
    setBiometricOn(next);
    await setBiometricEnabled(uid, next).catch(() => {});
  };

  async function link(provider) {
    setBusy(true);
    try {
      await linkIdentity(provider);
      setVersion(version + 1);
      Alert.alert('Sign-in linked');
    } catch (e) {
      if (e.code !== 'ERR_REQUEST_CANCELED') Alert.alert('Could not link sign-in', e.message);
    } finally {
      setBusy(false);
    }
  }

  const handleRestorePurchases = async () => {
    if (restoring) return;
    setRestoring(true);
    try {
      const result = await restorePurchases('orange-elixirs-course');
      const active = result?.course?.access?.state === 'active' || result?.active === true;
      Alert.alert(
        active ? 'Purchases restored' : 'No active purchases found',
        active
          ? 'Your course access has been restored.'
          : 'No active store purchases were found for this account.',
      );
    } catch (e) {
      if (!e?.userCancelled && e?.purchaseKind !== 'cancelled') {
        Alert.alert('Could not restore purchases', e?.message || 'Please try again.');
      }
    } finally {
      setRestoring(false);
    }
  };

  return (
    <StudioScreen header>
      <Text accessibilityRole="header" style={studioStyles.heading}>Settings</Text>
      <View style={studioStyles.card}>
        <Text accessibilityRole="header" style={studioStyles.label}>Subscription</Text>
        <StudioButton
          title={restoring ? 'Restoring…' : 'Restore Purchases'}
          secondary
          disabled={restoring}
          onPress={handleRestorePurchases}
        />
      </View>
      <View style={studioStyles.card}>
        <Text accessibilityRole="header" style={studioStyles.label}>Security</Text>
        <StudioButton title="Change PIN" secondary onPress={() => navigation.navigate('PinLogin', { changePin: true })}/>
        {biometricsAvailable && (
          <View style={styles.toggleRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.toggleLabel}>{Platform.OS === 'ios' ? 'Face ID unlock' : 'Fingerprint unlock'}</Text>
              <Text style={styles.toggleHint}>{Platform.OS === 'ios' ? 'Use Face ID before entering PIN' : 'Use Fingerprint before entering PIN'}</Text>
            </View>
            <Switch
              accessibilityLabel={Platform.OS === 'ios' ? 'Face ID unlock' : 'Fingerprint unlock'}
              value={biometricOn}
              onValueChange={toggleBiometrics}
              trackColor={{ false: '#D6D1CB', true: colors.peach }}
              thumbColor={biometricOn ? colors.brandPrimary : '#f4f3f4'}
            />
          </View>
        )}
        {Platform.OS === 'ios' && !reviewer && !providers.has('apple.com') && (
          <StudioButton title="Link Apple sign-in" secondary disabled={busy} onPress={() => link('apple.com')}/>
        )}
        {Platform.OS === 'ios' && !reviewer && !providers.has('google.com') && (
          <StudioButton title="Link Google sign-in" secondary disabled={busy} onPress={() => link('google.com')}/>
        )}
      </View>
      <View style={studioStyles.card}>
        <Text accessibilityRole="header" style={studioStyles.label}>Updates</Text>
        <StudioButton title="View updates" secondary onPress={() => navigation.navigate('Updates')}/>
      </View>
      <View style={studioStyles.card}>
        <Text accessibilityRole="header" style={studioStyles.label}>Legal</Text>
        <StudioButton title="Legal & policies" secondary onPress={() => navigation.navigate('Legal')}/>
        <StudioButton
          title="Privacy policy"
          secondary
          onPress={() => Linking.openURL(process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL || 'https://orangeelixirs.com/privacy').catch(() => {})}
        />
      </View>
      <View style={studioStyles.card}>
        <Text accessibilityRole="header" style={studioStyles.label}>Help & Support</Text>
        <StudioButton title="New request" secondary onPress={() => navigation.navigate('NewSupportRequest')}/>
        <StudioButton title="My requests" secondary onPress={() => navigation.navigate('Support')}/>
        <StudioButton
          title="Contact support"
          secondary
          onPress={() => Linking.openURL(`mailto:${process.env.EXPO_PUBLIC_SUPPORT_EMAIL || 'support@orangeelixirs.com'}`).catch(() => {})}
        />
      </View>
      <View style={studioStyles.card}>
        <Text accessibilityRole="header" style={studioStyles.label}>Account</Text>
        {!reviewer && <StudioButton title="Delete account" secondary onPress={() => navigation.navigate('AccountSettings')}/>}
        <StudioButton
          title="Sign out"
          secondary
          onPress={() => leaveAccount(navigation).catch(e => Alert.alert('Could not sign out', e.message))}
        />
      </View>
    </StudioScreen>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: studio.line,
  },
  toggleLabel: { fontSize: 15, fontWeight: '600', color: studio.ink },
  toggleHint: { fontSize: 13, color: studio.muted },
});
