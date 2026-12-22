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
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { AntDesign } from '@expo/vector-icons';
import { signInWithCredential, GoogleAuthProvider, signOut } from 'firebase/auth';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { AppleAuthenticationButton, AppleAuthenticationButtonType, AppleAuthenticationButtonStyle } from 'expo-apple-authentication';
import { appleCredential } from '../services/accountIdentity';
import { studentApi } from '../services/studentApi';
import { auth, db } from '../config/firebase';
import { StudioScreen, studioStyles, studio } from '../components/StudioScreen';
import { colors } from '../theme/colors';
import { configureGoogleSignIn } from '../config/google';
import { identifyPurchases } from '../services/purchases';
import { authorizePinChange, lockSession } from '../security/session';

export default function SignUpScreen({ navigation }) {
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
      try {
        const result = await studentApi('/account/session', {});
        if (result.deletionCancelled) Alert.alert('Deletion canceled', 'Your account is active again.');
      } catch (error) {
        // Older preview deployments may not have the account session endpoint yet.
        if (error.status !== 404) {
          await signOut(auth);
          throw error;
        }
      }

      if (apple && appleDisplayName && !user.displayName) {
        await studentApi('/account/profile', { displayName: appleDisplayName })
          .then(() => Promise.all([user.reload(), user.getIdToken(true)]))
          .catch(() => {});
      }

      // Authority fields are only written on initial creation, never during profile sync.
      const userDocRef = doc(db, 'users', user.uid);
      const userDocSnap = await getDoc(userDocRef);
      const normalizedEmail = user.email ? user.email.toLowerCase() : null;
      await setDoc(userDocRef, {
        uid: user.uid,
        ...(normalizedEmail ? { email: normalizedEmail } : {}),
        displayName: user.displayName || 'Active Student',
        photoURL: user.photoURL || null,
        ...(!userDocSnap.exists() ? { role: 'user' } : {}),
        updatedAt: new Date().toISOString()
      }, { merge: true });

      authorizePinChange(user.uid);
      if (!auth.currentUser?.displayName) {
        navigation.replace('ChooseName');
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
