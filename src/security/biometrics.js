import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';

const BIOMETRIC_PREF_PREFIX = 'biometric_unlock:';

function prefKey(uid) {
  return `${BIOMETRIC_PREF_PREFIX}${uid}`;
}

export async function getBiometricAvailability() {
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    if (!hasHardware) return { available: false, reason: 'no_hardware' };
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();
    if (!isEnrolled) return { available: false, reason: 'not_enrolled' };
    return { available: true, reason: null };
  } catch {
    return { available: false, reason: 'error' };
  }
}

export async function isBiometricEnabled(uid) {
  if (!uid) return false;
  try {
    const value = await AsyncStorage.getItem(prefKey(uid));
    return value === '1';
  } catch {
    return false;
  }
}

export async function setBiometricEnabled(uid, enabled) {
  if (!uid) return;
  await AsyncStorage.setItem(prefKey(uid), enabled ? '1' : '0');
}

export async function clearBiometricPref(uid) {
  if (!uid) return;
  await AsyncStorage.removeItem(prefKey(uid)).catch(() => {});
}
