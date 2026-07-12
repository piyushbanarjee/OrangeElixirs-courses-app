import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { colors } from '../theme/colors';

export default function LoginScreen({ navigation }) {
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    GoogleSignin.configure({
      webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    });
  }, []);

  const handleAdminGoogleLogin = async () => {
    setLoading(true);
    try {
      await GoogleSignin.hasPlayServices();
      await GoogleSignin.signOut().catch(() => {}); // Force account picker every time
      const userInfo = await GoogleSignin.signIn();
      const googleCredential = GoogleAuthProvider.credential(userInfo.data.idToken);
      const userCredential = await signInWithCredential(auth, googleCredential);
      
      const email = userCredential.user.email.toLowerCase();
      
      // Check if user is an admin or owner from the 'users' collection
      const userDoc = await getDoc(doc(db, 'users', userCredential.user.uid));
      
      const userData = userDoc.exists() ? userDoc.data() : {};
      const isAuthorized = userData.role === 'admin' || userData.role === 'owner' || userData.isAdmin === true;

      if (isAuthorized) {
        navigation.replace('AdminDashboard');
      } else {
        await auth.signOut();
        await GoogleSignin.signOut();
        Alert.alert('Access Denied', 'You do not have admin privileges.');
      }
    } catch (error) {
      console.error(error);
      Alert.alert('Login Failed', error.message || 'An error occurred during Google Sign-In.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Welcome Back</Text>
      
      <TouchableOpacity 
        style={styles.consumerButton}
        onPress={() => navigation.navigate('PinLogin')}
      >
        <Text style={styles.consumerButtonText}>Login as Student</Text>
      </TouchableOpacity>

      <View style={styles.divider} />

      <Text style={styles.subtitle}>Admin Access</Text>
      <TouchableOpacity 
        style={styles.adminButton}
        onPress={handleAdminGoogleLogin}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <Text style={styles.adminButtonText}>Sign in with Google (Admin)</Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: colors.background },
  title: { fontSize: 28, fontWeight: 'bold', color: colors.textDark, textAlign: 'center', marginBottom: 40 },
  subtitle: { fontSize: 16, color: colors.textMuted, textAlign: 'center', marginBottom: 20 },
  consumerButton: { backgroundColor: colors.primary, padding: 16, borderRadius: 12, alignItems: 'center' },
  consumerButtonText: { color: colors.white, fontSize: 16, fontWeight: 'bold' },
  divider: { height: 1, backgroundColor: '#E0E0E0', marginVertical: 40 },
  adminButton: { backgroundColor: '#4285F4', padding: 16, borderRadius: 12, alignItems: 'center' },
  adminButtonText: { color: colors.white, fontSize: 16, fontWeight: 'bold' }
});
