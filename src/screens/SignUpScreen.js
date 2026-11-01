import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { signInWithCredential, GoogleAuthProvider } from 'firebase/auth';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { colors } from '../theme/colors';
import { configureGoogleSignIn } from '../config/google';
import { authorizePinChange, lockSession } from '../security/session';

export default function SignUpScreen({ navigation }) {
  const [loading, setLoading] = useState(false);

  const handleGoogleSignIn = async () => {
    // ----------------------------------------
    // PRODUCTION FIREBASE GOOGLE SIGN-IN
    // ----------------------------------------
    setLoading(true);
    try {
      lockSession();
      configureGoogleSignIn();
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      await GoogleSignin.signOut().catch(() => {}); // Force account picker every time
      const response = await GoogleSignin.signIn();
      
      // Handle the new nested response structure in v13+ of the library
      const idToken = response?.data?.idToken || response?.idToken;
      
      if (!idToken) {
        throw new Error('Google Sign-In did not return an ID token.');
      }

      // Authenticate with Firebase using Google credentials
      const credential = GoogleAuthProvider.credential(idToken);
      const userCredential = await signInWithCredential(auth, credential);
      const user = userCredential.user;

      // Authority fields are only written on initial creation, never during profile sync.
      const userDocRef = doc(db, 'users', user.uid);
      const userDocSnap = await getDoc(userDocRef);
      await setDoc(userDocRef, {
        uid: user.uid,
        email: user.email.toLowerCase(),
        displayName: user.displayName || 'Active Student',
        photoURL: user.photoURL || null,
        ...(!userDocSnap.exists() ? { role: 'user' } : {}),
        updatedAt: new Date().toISOString()
      }, { merge: true });

      authorizePinChange(user.uid);
      navigation.replace('PinSetup');
    } catch (error) {
      console.error('Google Sign-In Error:', error);
      
      // Map error codes to user-friendly messages
      let errorMessage = 'An error occurred during Google Sign-In. Please try again.';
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

  return (
    <View style={styles.container}>
      <View style={styles.logoContainer}>
        <Text style={styles.logo}>Orange Elixirs</Text>
        <View style={styles.underline} />
        <Text style={styles.tagline}>Your journey starts here</Text>
      </View>

      <View style={styles.buttonContainer}>
        {loading ? (
          <ActivityIndicator size="large" color={colors.primary} />
        ) : (
          <>
            <TouchableOpacity
              style={styles.googleButton}
              onPress={handleGoogleSignIn}
              activeOpacity={0.8}
            >
              <Text style={styles.googleLogo}>G</Text>
              <Text style={styles.googleButtonText}>Continue with Google</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      <Text style={styles.terms}>
        By continuing you agree to our Terms & Privacy Policy
      </Text>
      <View style={styles.glow} />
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
  logoContainer: {
    alignItems: 'center',
    marginBottom: 60,
  },
  logo: {
    fontSize: 36,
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
    marginBottom: 16,
  },
  tagline: {
    fontSize: 16,
    color: colors.textMuted,
  },
  buttonContainer: {
    marginBottom: 40,
  },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: '#DDDDDD',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 24,
    width: 250,
    justifyContent: 'center',
  },
  googleLogo: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#4285F4',
    marginRight: 10,
  },
  googleButtonText: {
    fontSize: 16,
    color: colors.textDark,
    fontWeight: '500',
  },
  terms: {
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
    paddingHorizontal: 40,
    position: 'absolute',
    bottom: 40,
  },
  glow: {
    position: 'absolute',
    bottom: 0,
    width: '100%',
    height: '35%',
    backgroundColor: colors.peach,
    opacity: 0.3,
    borderTopLeftRadius: 200,
    borderTopRightRadius: 200,
  },
});
