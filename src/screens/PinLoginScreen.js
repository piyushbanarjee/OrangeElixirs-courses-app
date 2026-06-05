import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
} from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors } from '../theme/colors';

export default function PinLoginScreen({ navigation }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    // Automatically trigger biometric lock screen on launch if supported
    triggerBiometricAuth();
  }, []);

  const triggerBiometricAuth = async () => {
    try {
      // 1. Check if hardware supports biometrics
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      if (!hasHardware) return;

      // 2. Check if any fingerprints/faces are enrolled
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (!isEnrolled) return;

      // 3. Trigger authentic prompt
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Sign in to Orange Elixers',
        fallbackLabel: 'Use PIN Passcode',
        disableDeviceFallback: true, // We want to use our custom PIN keypad as fallback
      });

      if (result.success) {
        navigation.replace('Main');
      }
    } catch (err) {
      console.log('Biometric error during launch:', err);
    }
  };

  const handleManualBiometricPress = async () => {
    try {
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
        promptMessage: 'Unlock Orange Elixers',
        fallbackLabel: 'Use PIN Passcode',
        disableDeviceFallback: true,
      });

      if (result.success) {
        navigation.replace('Main');
      } else {
        setError('Biometric verification cancelled.');
      }
    } catch (err) {
      console.error('Biometric authentication error:', err);
      setError('An error occurred during verification.');
    }
  };

  const handleNumberPress = (num) => {
    if (pin.length < 4) {
      setPin(prev => prev + num);
      setError('');
    }
  };

  const handleDelete = () => {
    setPin(prev => prev.slice(0, -1));
    setError('');
  };

  // Automatically check PIN when 4 digits entered
  useEffect(() => {
    if (pin.length === 4) {
      const verifyPin = async () => {
        try {
          const savedPin = await AsyncStorage.getItem('user_pin');
          // If no PIN has been set up yet, fallback to default '1234' for developer convenience
          const expectedPin = savedPin || '1234';

          if (pin === expectedPin) {
            setTimeout(() => {
              navigation.replace('Main');
            }, 200);
          } else {
            setError('Incorrect PIN. Please try again.');
            setPin('');
          }
        } catch (err) {
          console.error('PIN read error:', err);
        }
      };
      verifyPin();
    }
  }, [pin]);

  const dots = [0, 1, 2, 3];
  const numbers = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['', '0', 'del'],
  ];

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Orange Elixers</Text>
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
      <TouchableOpacity 
        style={styles.fingerprintContainer}
        onPress={handleManualBiometricPress}
      >
        <Text style={styles.fingerprintIcon}>👆</Text>
        <Text style={styles.fingerprintText}>USE FINGERPRINT</Text>
      </TouchableOpacity>

      <View style={styles.glow} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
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
    marginTop: 32,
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