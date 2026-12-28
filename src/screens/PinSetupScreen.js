import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { auth } from '../config/firebase';
import { pinStore } from '../security/pin';
import { canChangePin, consumePendingNavigation, finishPinChange, unlockSession } from '../security/session';
import { identifyPurchases } from '../services/purchases';
import { colors } from '../theme/colors';

export default function PinSetupScreen({ navigation }) {
  const [pin, setPin] = useState('');
  const [step, setStep] = useState('create'); // 'create' or 'confirm'
  const [firstPin, setFirstPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleNumberPress = (num) => {
    if (!busy && pin.length < 4) {
      setPin(prev => prev + num);
      setError('');
    }
  };

  const handleDelete = () => {
    if (busy) return;
    setPin(prev => prev.slice(0, -1));
    setError('');
  };

  // Automatically proceed when 4 digits entered
  React.useEffect(() => {
    let timer;
    let active = true;
    if (pin.length === 4 && !busy) {
      if (step === 'create') {
        // Save first PIN and ask to confirm
        timer = setTimeout(() => {
          setFirstPin(pin);
          setPin('');
          setStep('confirm');
        }, 300);
      } else {
        // Confirm PIN matches
        timer = setTimeout(() => {
          if (pin === firstPin) {
            const savePin = async () => {
              setBusy(true);
              try {
                const uid = auth.currentUser?.uid;
                if (!uid) {
                  navigation.replace('SignUp');
                  return;
                }
                if (!canChangePin(uid) && await pinStore.hasPin(uid)) {
                  navigation.replace('PinLogin', { changePin: true });
                  return;
                }
                await pinStore.savePin(uid, pin);
                if (!active) return;
                finishPinChange();
                unlockSession(uid);
                identifyPurchases(uid).catch(() => {});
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
              } catch (err) {
                console.error('Error saving PIN:', err);
                if (active) {
                  setError('Could not save your PIN. Please try again.');
                  setPin('');
                }
              } finally {
                if (active) setBusy(false);
              }
            };
            savePin();
          } else {
            setError('PINs do not match. Try again.');
            setPin('');
            setStep('create');
            setFirstPin('');
          }
        }, 300);
      }
    }
    return () => { active = false; clearTimeout(timer); };
  }, [pin, step, busy, firstPin, navigation]);

  const finishAndOpen = (uid) => {
    finishPinChange();
    unlockSession(uid);
    identifyPurchases(uid).catch(() => {});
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
  };

  const handleSkip = async () => {
    if (busy) return;
    const uid = auth.currentUser?.uid;
    if (!uid) {
      navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
      return;
    }
    await AsyncStorage.setItem(`pin_offer_skipped:${uid}`, '1').catch(() => {});
    finishAndOpen(uid);
  };

  const dots = [0, 1, 2, 3];
  const numbers = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['', '0', 'del'],
  ];

  return (
    <View style={styles.container}>
      {/* Title */}
      <Text style={styles.title}>Orange Elixirs</Text>
      <View style={styles.underline} />
      <Text style={styles.subtitle}>
        {step === 'create' ? 'Create your PIN' : 'Confirm your PIN'}
      </Text>

      {/* Error */}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {/* PIN Dots */}
      <View style={styles.dotsContainer}>
        {dots.map((i) => (
          <View
            key={i}
            style={[
              styles.dot,
              pin.length > i && styles.dotFilled,
            ]}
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

      {/* Skip */}
      <TouchableOpacity
        accessibilityRole="button"
        style={styles.skipButton}
        onPress={handleSkip}
        disabled={busy}
      >
        <Text style={styles.skipText}>Skip for now</Text>
      </TouchableOpacity>

      {/* Glow */}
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
    color: colors.primary,
    letterSpacing: 1,
  },
  underline: {
    width: 80,
    height: 3,
    backgroundColor: colors.amber,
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
  skipButton: {
    marginTop: 28,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  skipText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.primary,
    textDecorationLine: 'underline',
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
