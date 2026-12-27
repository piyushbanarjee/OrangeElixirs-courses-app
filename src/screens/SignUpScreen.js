import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Platform,
  Alert,
  Image,
  Pressable,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import * as NavigationBar from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { AntDesign } from '@expo/vector-icons';
import { signInWithCredential, GoogleAuthProvider, signOut } from 'firebase/auth';
import { AppleAuthenticationButton, AppleAuthenticationButtonType, AppleAuthenticationButtonStyle } from 'expo-apple-authentication';
import { appleCredential } from '../services/accountIdentity';
import { studentApi } from '../services/studentApi';
import { auth } from '../config/firebase';
import { StudioScreen, studioStyles, studio } from '../components/StudioScreen';
import { colors } from '../theme/colors';
import { configureGoogleSignIn } from '../config/google';
import { identifyPurchases, fetchOfferings, fetchPass, purchasePackage, purchasePass, resetPurchases, syncPurchasesWithServer } from '../services/purchases';
import { clearUserPdfCache } from '../services/pdfCache';
import { clearBiometricPref } from '../security/biometrics';
import { pinStore } from '../security/pin';
import { authorizePinChange, lockSession, unlockSession } from '../security/session';
import AsyncStorage from '@react-native-async-storage/async-storage';

export default function SignUpScreen({ navigation, route }) {
  const [loading, setLoading] = useState(false);
  const { width } = useWindowDimensions();

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;

    NavigationBar.setVisibilityAsync('hidden').catch(() => {});
    NavigationBar.setBehaviorAsync('overlay-swipe').catch(() => {});

    return () => {
      NavigationBar.setBehaviorAsync('inset-swipe').catch(() => {});
      NavigationBar.setVisibilityAsync('visible').catch(() => {});
    };
  }, []);

  const handleSignIn = async (apple = false) => {
    // ----------------------------------------
    // PRODUCTION FIREBASE GOOGLE SIGN-IN
    // ----------------------------------------
    setLoading(true);
    try {
      lockSession();
      let credential;
      let appleDisplayName = null;
      if (apple) {
        ({ credential, displayName: appleDisplayName } = await appleCredential());
      } else {
      configureGoogleSignIn();
      if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      await GoogleSignin.signOut().catch(() => {}); // Force account picker every time
      const response = await GoogleSignin.signIn();
      
      // Handle the new nested response structure in v13+ of the library
      const idToken = response?.data?.idToken || response?.idToken;
      
      if (!idToken) {
        throw new Error('Google Sign-In did not return an ID token.');
      }

      // Authenticate with Firebase using Google credentials
      credential = GoogleAuthProvider.credential(idToken);
      }
      const userCredential = await signInWithCredential(auth, credential);
      const user = userCredential.user;
      identifyPurchases(user.uid).catch(() => {});

      const discardAndExit = async (message, nextRoute = 'Main') => {
        await studentApi('/account/discard', {}).catch(() => {});
        await clearUserPdfCache(user.uid).catch(() => {});
        await pinStore.clearPin(user.uid).catch(() => {});
        await clearBiometricPref(user.uid);
        await resetPurchases().catch(() => {});
        await signOut(auth).catch(() => {});
        lockSession();
        if (message) Alert.alert('Subscription not started', message);
        navigation.reset({ index: 0, routes: [{ name: nextRoute }] });
      };

      const isReturning = route?.params?.intent === 'returning';
      let sessionResult;
      try {
        if (route?.params?.consentAccepted) {
          const payload = {
            version: 1,
            appVersion: route.params.appVersion || require('../../app.json')?.expo?.version || '1.0.0',
          };
          if (Number.isInteger(route.params.termsVersion) && route.params.termsVersion >= 1) {
            payload.termsVersion = route.params.termsVersion;
          }
          if (Number.isInteger(route.params.privacyVersion) && route.params.privacyVersion >= 1) {
            payload.privacyVersion = route.params.privacyVersion;
          }
          await studentApi('/account/consent', payload);
        }
        sessionResult = await studentApi('/account/session', {});
        if (sessionResult.deletionCancelled) Alert.alert('Deletion canceled', 'Your account is active again.');
      } catch (error) {
        if (isReturning && error?.status === 403) {
          await discardAndExit(null, 'AgeGate');
          return;
        }
        await signOut(auth);
        throw error;
      }

      if (apple && appleDisplayName && !user.displayName) {
        await studentApi('/account/profile', { displayName: appleDisplayName })
          .then(() => Promise.all([user.reload(), user.getIdToken(true)]))
          .catch(() => {});
      }

      const entitlement = sessionResult?.entitlement || 'none';
      if (isReturning && entitlement === 'none') {
        await discardAndExit(null, 'AgeGate');
        return;
      }

      if (entitlement === 'none') {
        let checkoutOpened = false;
        try {
          const { primaryPackage } = await fetchOfferings();
          const pass = primaryPackage ? null : await fetchPass();
          if (!primaryPackage && !pass) {
            await discardAndExit('Checkout is currently unavailable. Please try again later.');
            return;
          }
          checkoutOpened = true;
          const storeResult = primaryPackage
            ? await purchasePackage(primaryPackage)
            : await purchasePass(pass);
          if (storeResult?.cancelled) {
            await discardAndExit('Purchase cancelled. No account was created.');
            return;
          }
          if (storeResult?.pending) {
            await studentApi('/account/pending', {}).catch(() => {});
            unlockSession(user.uid);
            Alert.alert('Verifying purchase', 'Your payment is pending confirmation. Access will unlock automatically once confirmed.');
            navigation.reset({ index: 0, routes: [{ name: 'Main', params: { entitlement: 'pending' } }] });
            return;
          }
          const synced = await syncPurchasesWithServer('orange-elixirs-course').catch(() => null);
          if (!synced?.active) {
            await studentApi('/account/pending', {}).catch(() => {});
            unlockSession(user.uid);
            Alert.alert('Verifying purchase', 'Your payment is being verified. Access will unlock once confirmed.');
            navigation.reset({ index: 0, routes: [{ name: 'Main', params: { entitlement: 'pending' } }] });
            return;
          }
        } catch (purchaseError) {
          if (purchaseError?.userCancelled || purchaseError?.purchaseKind === 'cancelled') {
            await discardAndExit('Purchase cancelled. No account was created.');
            return;
          }
          if (!checkoutOpened) {
            await discardAndExit('Checkout is currently unavailable. Please try again later.');
            return;
          }
          await studentApi('/account/pending', {}).catch(() => {});
          unlockSession(user.uid);
          Alert.alert('Verifying purchase', 'We are verifying your purchase with the store. Access will unlock automatically once confirmed.');
          navigation.reset({ index: 0, routes: [{ name: 'Main', params: { entitlement: 'pending' } }] });
          return;
        }
      } else if (entitlement === 'pending') {
        unlockSession(user.uid);
        navigation.reset({ index: 0, routes: [{ name: 'Main', params: { entitlement: 'pending' } }] });
        return;
      } else if (entitlement === 'lapsed') {
        await pinStore.clearPin(user.uid).catch(() => {});
        await clearBiometricPref(user.uid);
        unlockSession(user.uid);
        navigation.reset({ index: 0, routes: [{ name: 'Main', params: { entitlement: 'lapsed' } }] });
        return;
      }

      authorizePinChange(user.uid);
      const skipped = await AsyncStorage.getItem(`pin_offer_skipped:${user.uid}`).catch(() => null);
      if (!auth.currentUser?.displayName) {
        navigation.replace('ChooseName');
      } else if (skipped === '1') {
        unlockSession(user.uid);
        navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
      } else {
        navigation.replace('PinSetup');
      }
    } catch (error) {
      console.error('Google Sign-In Error:', error);
      
      // Map error codes to user-friendly messages
      let errorMessage = error.status ? error.message : apple ? 'Could not sign in with Apple. Please try again.' : 'Could not sign in with Google. Please try again.';
      if (error.code === 'DEVELOPER_ERROR') {
        errorMessage = 'Firebase Developer Error (Status 10).\n\nThis usually means your SHA-1 debug fingerprint or package name does not match the configuration in your Google/Firebase Console.';
      } else if (error.code === 'SIGN_IN_CANCELLED') {
        errorMessage = 'Sign-in was cancelled.';
      } else if (error.code === 'IN_PROGRESS') {
        errorMessage = 'Sign-in is already in progress.';
      }

      Alert.alert('Sign-In Failed', errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return <StudioScreen
    backgroundImage={require('../../assets/sunset-login-background.png')}
    contentStyle={styles.layout}>
    <StatusBar style="dark" translucent backgroundColor="transparent"/>
    <View style={[styles.hero, width < 360 && styles.compactHero]}>
      <View style={styles.ring} pointerEvents="none" />
      <Image source={require('../../assets/orange-elixirs-icon.png')} style={styles.mark} accessible={false}/>
      <Text style={styles.brand}>ORANGE ELIXIRS</Text>
      <Text accessibilityRole="header" style={[studioStyles.heading, styles.title, width < 360 && styles.compactTitle]}>
        A place to learn about markets
      </Text>
      <Text style={[studioStyles.body, styles.copy]}>Explore the course and join the conversation.</Text>
    </View>
    <View style={styles.signIn}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: loading }}
        style={styles.googleButton} onPress={() => handleSignIn()} disabled={loading}>
        <AntDesign name="google" size={19} color={colors.brandPrimary}/>
        <Text style={styles.googleLabel}>{loading ? 'Signing in…' : 'Continue with Google'}</Text>
      </Pressable>
      {Platform.OS === 'ios' && !loading && <AppleAuthenticationButton
        buttonType={AppleAuthenticationButtonType.SIGN_IN}
        buttonStyle={AppleAuthenticationButtonStyle.BLACK}
        cornerRadius={12}
        style={styles.appleButton}
        onPress={() => handleSignIn(true)}
      />}
    </View>
    <Pressable accessibilityRole="button" disabled={loading}
      onPress={() => navigation.navigate('ReviewerSignIn')} style={styles.helpLink}>
      <Text style={styles.helpLabel}>Help with sign-in</Text>
    </Pressable>
    <Pressable accessibilityRole="button" disabled={loading}
      onPress={() => navigation.navigate('Legal')} style={styles.helpLink}>
      <Text style={styles.helpLabel}>Privacy policy, terms & disclaimer</Text>
    </Pressable>
  </StudioScreen>;
}

const styles = StyleSheet.create({
  layout: { justifyContent: 'center', maxWidth: 510, gap: 16, marginVertical: 20,
    paddingHorizontal: 24, paddingVertical: 32, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)',
    backgroundColor: 'rgba(253, 249, 246, 0)' },
  hero: { overflow: 'hidden', alignItems: 'center', backgroundColor: 'rgba(250, 241, 234, 0.68)', borderColor: colors.borderSubtle,
    borderWidth: 1, borderRadius: 28, paddingHorizontal: 26, paddingVertical: 32, gap: 10 },
  compactHero: { paddingHorizontal: 18, paddingVertical: 24 },
  ring: { position: 'absolute', width: 220, height: 220, borderRadius: 110, top: -135,
    alignSelf: 'center', borderWidth: 1, borderColor: '#EAC8B2', backgroundColor: '#F9E3D5' },
  mark: { width: 84, height: 84, borderRadius: 22, backgroundColor: '#fff', marginBottom: 8 },
  brand: { color: colors.brandPrimary, fontSize: 12, letterSpacing: 1.5, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  title: { fontSize: 39, textAlign: 'center', color: colors.textPrimary },
  compactTitle: { fontSize: 32 },
  copy: { textAlign: 'center', maxWidth: 285, color: colors.textSecondary },
  googleButton: { height: 52, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1,
    borderColor: colors.borderSubtle, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 10, shadowColor: colors.shadowColor, shadowOpacity: colors.shadowOpacity,
    shadowRadius: colors.shadowRadius, shadowOffset: colors.shadowOffset, elevation: colors.elevation },
  googleLabel: { color: colors.textPrimary, fontSize: 16, fontWeight: '600' },
  helpLink: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  helpLabel: { color: colors.bgPrimary, textDecorationLine: 'underline', fontSize: 15, fontWeight: '600' },
  signIn: { gap: 10 },
  appleButton: { width: '100%', height: 50 },
});
