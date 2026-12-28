import React, { useCallback, useState, useEffect, useRef } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { usePreventRemove } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as LocalAuthentication from 'expo-local-authentication';
import { auth } from '../config/firebase';
import { authorizePinChange, consumePendingNavigation, lockSession, unlockSession } from '../security/session';
import { getBiometricAvailability, isBiometricEnabled } from '../security/biometrics';
import { pinStore } from '../security/pin';
import { colors } from '../theme/colors';
import { signOut } from 'firebase/auth';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { configureGoogleSignIn } from '../config/google';
import { clearUserPdfCache } from '../services/pdfCache';
import { identifyPurchases, resetPurchases } from '../services/purchases';

export default function PinLoginScreen({ navigation, route }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [biometricsReady, setBiometricsReady] = useState(false);
  const verifying = useRef(false);
  const unlockedRef = useRef(false);

  usePreventRemove(Boolean(route.params?.resume) && !unlockedRef.current, () => {});

  const changePin = route.params?.changePin;
  const resume = route.params?.resume;

  const completeUnlock = useCallback((uid) => {
    unlockSession(uid);
    unlockedRef.current = true;
    identifyPurchases(uid).catch(() => {});
    if (changePin) {
      authorizePinChange(uid);
      navigation.replace('PinSetup');
    } else if (resume && navigation.canGoBack()) {
      navigation.goBack();
    } else {
      const pending = consumePendingNavigation();
      if (pending?.name === 'Main') {
        navigation.reset({ index: 0, routes: [{ name: 'Main', params: pending.params }] });
      } else if (pending?.name) {
        navigation.reset({
          index: 1,
          routes: [{ name: 'Main' }, { name: pending.name, params: pending.params }],
        });
      } else {
        navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
      }
    }
  }, [changePin, resume, navigation]);

  const triggerBiometricAuth = useCallback(async () => {
    try {
      const uid = auth.currentUser?.uid;
      if (!uid) { navigation.replace('SignUp'); return; }
      if (!await pinStore.hasPin(uid)) { navigation.replace('PinSetup'); return; }
      const { available } = await getBiometricAvailability();
      if (!available) return;

      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Sign in to Orange Elixirs',
        fallbackLabel: 'Use PIN Passcode',
        disableDeviceFallback: true,
      });

      if (result.success) {
        completeUnlock(uid);
      }
    } catch {
    }
  }, [navigation, completeUnlock]);

  useEffect(() => {
    let active = true;
    const initBiometrics = async () => {
      const uid = auth.currentUser?.uid;
      if (!uid) { navigation.replace('SignUp'); return; }
      if (!await pinStore.hasPin(uid)) { navigation.replace('PinSetup'); return; }
      const [{ available }, enabled] = await Promise.all([
        getBiometricAvailability(),
        isBiometricEnabled(uid),
      ]);
      if (!active) return;
      setBiometricsReady(available);
      if (available && enabled) {
        await triggerBiometricAuth();
      }
    };
    initBiometrics();
    return () => { active = false; };
  }, [navigation, triggerBiometricAuth]);

  const handleManualBiometricPress = async () => {
    try {
      const uid = auth.currentUser?.uid;
      if (!uid) { navigation.replace('SignUp'); return; }
      if (!await pinStore.hasPin(uid)) { navigation.replace('PinSetup'); return; }
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      if (!hasHardware) {
        Alert.alert(
          'Not Supported',
          'This device or emulator does not have biometric hardware sensors configured.'
        );
        return;
      }

      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (!isEnrolled) {
        Alert.alert(
          'No Biometrics Enrolled',
          'Please set up at least one fingerprint or face unlock in your phone settings first, then restart the app.'
        );
        return;
      }

      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Unlock Orange Elixirs',
        fallbackLabel: 'Use PIN Passcode',
        disableDeviceFallback: true,
      });

      if (result.success) {
        completeUnlock(uid);
      } else {
        setError('Biometric verification cancelled.');
      }
    } catch {
      setError('An error occurred during verification.');
    }
  };

  const handleNumberPress = (num) => {
    if (!verifying.current && pin.length < 4) {
      setPin(prev => prev + num);
      setError('');
    }
  };

  const handleDelete = () => {
    if (verifying.current) return;
    setPin(prev => prev.slice(0, -1));
    setError('');
  };

  // Automatically check PIN when 4 digits entered
  useEffect(() => {
    let active = true;
    if (pin.length === 4) {
      const verifyPin = async () => {
        verifying.current = true;
        try {
          const uid = auth.currentUser?.uid;
          if (!uid) { navigation.replace('SignUp'); return; }
          const result = await pinStore.verifyPin(uid, pin);
          if (!active) return;
          if (result.missing) {
            navigation.replace('PinSetup');
          } else if (result.success) {
            completeUnlock(uid);
          } else {
            setError(result.retryAfterSeconds
              ? `Too many attempts. Try again in ${result.retryAfterSeconds} seconds.`
              : 'Incorrect PIN. Please try again.');
            setPin('');
          }
        } catch {
          if (active) { setError('Could not verify your PIN. Please try again.'); setPin(''); }
        } finally {
          verifying.current = false;
        }
      };
      verifyPin();
    }
    return () => { active = false; };
  }, [pin, completeUnlock, navigation]);

  const dots = [0, 1, 2, 3];
  const numbers = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['', '0', 'del'],
  ];

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Orange Elixirs</Text>
      <View style={styles.underline} />
      <Text style={styles.subtitle}>Enter your PIN to continue</Text>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {/* PIN Dots */}
      <View style={styles.dotsContainer}>
        {dots.map((i) => (
          <View
            key={i}
            style={[styles.dot, pin.length > i && styles.dotFilled]}
          />
        ))}
      </View>

      {/* Keypad */}
      <View style={styles.keypad}>
        {numbers.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.row}>
            {row.map((num, colIndex) => {
              if (num === '') {
                return <View key={colIndex} style={styles.emptyKey} />;
              }
              if (num === 'del') {
                return (
                  <TouchableOpacity
                    key={colIndex}
                    accessibilityRole="button"
                    accessibilityLabel="Delete last digit"
                    style={styles.key}
                    onPress={handleDelete}
                  >
                    <Text style={styles.deleteText}>⌫</Text>
                  </TouchableOpacity>
                );
              }
              return (
                <TouchableOpacity
                  key={colIndex}
                  accessibilityRole="button"
                  accessibilityLabel={`PIN digit ${num}`}
                  style={styles.key}
                  onPress={() => handleNumberPress(num)}
                >
                  <Text style={styles.keyText}>{num}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </View>

      {/* Fingerprint */}
      {biometricsReady && <TouchableOpacity 
        accessibilityRole="button"
        accessibilityLabel={Platform.OS === 'ios' ? 'Unlock with Face ID' : 'Unlock with Fingerprint'}
        style={styles.fingerprintContainer}
        onPress={handleManualBiometricPress}
      >
        <Ionicons name="finger-print-outline" size={32} color={colors.brandPrimary}/>
        <Text style={styles.fingerprintText}>{Platform.OS === 'ios' ? 'USE FACE ID' : 'USE FINGERPRINT'}</Text>
      </TouchableOpacity>}

      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Forgot PIN? Sign in with Google again" onPress={async () => {
        const uid = auth.currentUser?.uid;
        if (uid) await clearUserPdfCache(uid).catch(() => {});
        lockSession();
        try {
          await resetPurchases();
          try { configureGoogleSignIn(); await GoogleSignin.signOut(); } catch (_) {}
          await signOut(auth);
          navigation.reset({ index: 0, routes: [{ name: 'SignUp' }] });
        } catch (_) { setError('Could not sign out. Please try again.'); }
      }} style={{ marginTop: 18, minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>Forgot PIN? Sign in with Google again</Text>
      </TouchableOpacity>
      <View style={styles.glow} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: colors.textDark,
    letterSpacing: 1,
  },
  underline: {
    width: 80,
    height: 3,
    backgroundColor: colors.primary,
    borderRadius: 2,
    marginTop: 8,
    marginBottom: 24,
  },
  subtitle: {
    fontSize: 16,
    color: colors.textMuted,
    marginBottom: 40,
  },
  error: {
    fontSize: 14,
    color: colors.coral,
    marginBottom: 16,
  },
  dotsContainer: {
    flexDirection: 'row',
    marginBottom: 48,
    gap: 16,
  },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: 'transparent',
  },
  dotFilled: {
    backgroundColor: colors.primary,
  },
  keypad: {
    gap: 16,
  },
  row: {
    flexDirection: 'row',
    gap: 24,
  },
  key: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1.5,
    borderColor: colors.peach,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyKey: {
    width: 72,
    height: 72,
  },
  keyText: {
    fontSize: 24,
    color: colors.textDark,
    fontWeight: '400',
  },
  deleteText: {
    fontSize: 20,
    color: colors.textDark,
  },
  fingerprintContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 160,
    paddingHorizontal: 16,
    marginTop: 28,
  },
  fingerprintIcon: {
    fontSize: 36,
    marginBottom: 8,
  },
  fingerprintText: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '700',
    letterSpacing: 1,
  },
  glow: {
    position: 'absolute',
    bottom: 0,
    width: '100%',
    height: '30%',
    backgroundColor: colors.peach,
    opacity: 0.3,
    borderTopLeftRadius: 200,
    borderTopRightRadius: 200,
  },
});
