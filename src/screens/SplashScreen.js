import React, { useEffect } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { pinStore } from '../security/pin';
import { clearBiometricPref } from '../security/biometrics';
import { lockSession, unlockSession } from '../security/session';
import { studentApi } from '../services/studentApi';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../config/firebase';
import { colors } from '../theme/colors';

export default function SplashScreen({ navigation }) {
  useEffect(() => {
    lockSession();
    let timer;
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!active) return;
        if (!user) {
          navigation.replace('Main');
          return;
        }
        try {
          await AsyncStorage.removeItem('user_pin');
          const session = await studentApi('/account/session', {});
          if (!active || auth.currentUser?.uid !== user.uid) return;
          const entitlement = session?.entitlement || 'none';
          if (entitlement === 'active') {
            const [savedPin, skipped] = await Promise.all([
              pinStore.hasPin(user.uid),
              AsyncStorage.getItem(`pin_offer_skipped:${user.uid}`).catch(() => null),
            ]);
            if (!active || auth.currentUser?.uid !== user.uid) return;
            if (savedPin) {
              navigation.replace('PinLogin');
            } else if (!user.displayName) {
              navigation.replace('ChooseName');
            } else if (skipped === '1') {
              unlockSession(user.uid);
              navigation.replace('Main');
            } else {
              navigation.replace('PinSetup');
            }
          } else {
            await pinStore.clearPin(user.uid).catch(() => {});
            await clearBiometricPref(user.uid);
            unlockSession(user.uid);
            navigation.replace('Main', { entitlement });
          }
        } catch (err) {
          if (active) navigation.replace('Main');
        }
      }, 1500);
    });

    return () => { active = false; clearTimeout(timer); unsubscribe(); };
  }, []);

  return (
    <View style={styles.container}>
      <Text style={styles.logo}>Orange Elixirs</Text>
      <View style={styles.underline} />
      <ActivityIndicator size="small" color={colors.primary} style={styles.loader} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background,
  },
  logo: {
    fontSize: 32,
    fontWeight: 'bold',
    color: colors.primary,
    letterSpacing: 1,
  },
  underline: {
    width: 60,
    height: 3,
    backgroundColor: colors.peach,
    borderRadius: 2,
    marginTop: 8,
  },
  loader: {
    marginTop: 24,
  },
});
