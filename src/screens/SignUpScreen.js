import React, { useState, useEffect } from 'react';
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

// ==========================================
// CONFIGURATION PLACEHOLDER
// ==========================================
// 1. Go to Firebase Console -> Authentication -> Sign-in method -> Google.
// 2. Expand the "Web SDK configuration" section.
// 3. Copy the "Web client ID" and paste it here.
const WEB_CLIENT_ID = '1093060876224-fohic435ar0g8te0f4e0mr07cb169gtd.apps.googleusercontent.com';

export default function SignUpScreen({ navigation }) {
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Configure Google Sign-In only if we have a valid Web Client ID
    if (WEB_CLIENT_ID !== 'YOUR_WEB_CLIENT_ID') {
      GoogleSignin.configure({
        webClientId: WEB_CLIENT_ID,
        offlineAccess: false,
      });
    }
  }, []);

  const handleGoogleSignIn = async () => {
    // ----------------------------------------
    // FALLBACK SIMULATION FOR TESTING
    // ----------------------------------------
    if (WEB_CLIENT_ID === 'YOUR_WEB_CLIENT_ID') {
      Alert.alert(
        'Developer Simulation Mode',
        'Google Sign-In code is fully wired! 🚀\n\nSince "YOUR_WEB_CLIENT_ID" has not been configured yet, we will simulate a successful Google Auth flow so you can test the PIN setup and main app navigation.\n\nTo wire this to a live Firebase project, follow the step-by-step instructions in the developer guide.',
        [
          {
            text: 'Continue to PIN Setup',
            onPress: () => navigation.replace('PinSetup'),
          },
        ]
      );
      return;
    }

    // ----------------------------------------
    // PRODUCTION FIREBASE GOOGLE SIGN-IN
    // ----------------------------------------
    setLoading(true);
    try {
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

      console.log('Firebase User logged in successfully:', user.email);

      // Auto-provision user record in the 'users' collection, preserving any existing role
      const userDocRef = doc(db, 'users', user.uid);
      const userDocSnap = await getDoc(userDocRef);
      let role = 'user';
      if (userDocSnap.exists() && userDocSnap.data().role) {
        role = userDocSnap.data().role;
      }

      await setDoc(userDocRef, {
        uid: user.uid,
        email: user.email.toLowerCase(),
        displayName: user.displayName || 'Active Student',
        photoURL: user.photoURL || null,
        role: role,
        updatedAt: new Date().toISOString()
      }, { merge: true });

      // Successfully authenticated! Navigate to PIN Setup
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
        <Text style={styles.logo}>Orange Elixers</Text>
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
  adminLink: {
    marginTop: 24,
    alignItems: 'center',
  },
  adminLinkText: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: 'bold',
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