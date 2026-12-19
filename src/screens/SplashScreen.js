import React, { useEffect } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { pinStore } from '../security/pin';
import { lockSession } from '../security/session';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../config/firebase';
import { colors } from '../theme/colors';

export default function SplashScreen({ navigation }) {
  useEffect(() => {
    lockSession();
    let timer;
    let active = true;
    // Listen for Firebase auth state initialization
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      // Timeout to show the beautiful branded splash screen for a moment
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!active) return;
        if (user) {
          // 1. User is authenticated, check if they have configured a PIN
          try {
            // The old device-wide PIN cannot safely be assigned to an account.
            await AsyncStorage.removeItem('user_pin');
            const savedPin = await pinStore.hasPin(user.uid);
            if (!active || auth.currentUser?.uid !== user.uid) return;
            if (savedPin) {
              // PIN exists -> Securely lock app and ask for PIN/Biometrics
              navigation.replace('PinLogin');
            } else {
              // Authenticated but no PIN set up yet -> Go to Setup
              navigation.replace('PinSetup');
            }
          } catch (err) {
            console.error('Error checking PIN on boot:', err);
            if (active) navigation.replace('SignUp');
          }
        } else {
          // 2. User is guest -> Must authenticate first
          navigation.replace('SignUp');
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
