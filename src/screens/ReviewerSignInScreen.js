import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Text, TextInput, View } from 'react-native';
import { getIdTokenResult, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from '../config/firebase';
import { authorizePinChange, lockSession } from '../security/session';
import { StudioButton, StudioScreen, studioStyles } from '../components/StudioScreen';

export default function ReviewerSignInScreen({ navigation }) {
  const [loading, setLoading] = useState(false);

  const [reviewEmail, setReviewEmail] = useState('');
  const [reviewPassword, setReviewPassword] = useState('');

  const signInReviewer = async () => {
    setLoading(true);
    lockSession();
    let account;
    try {
      ({ user: account } = await signInWithEmailAndPassword(auth, reviewEmail.trim(), reviewPassword));
      const { claims } = await getIdTokenResult(account, true);
      if (claims.course_reviewer !== true || claims.email_verified !== true) throw new Error('Invalid reviewer account.');
      authorizePinChange(account.uid);
      navigation.reset({ index: 0, routes: [{ name: 'PinSetup' }] });
    } catch {
      if (account && auth.currentUser?.uid === account.uid) await signOut(auth);
      Alert.alert('Reviewer sign-in failed', 'Check the review credentials and try again.');
    } finally {
      setReviewPassword('');
      setLoading(false);
    }
  };


  return <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
    <StudioScreen header>
    <Text accessibilityRole="header" style={studioStyles.heading}>Help with sign-in</Text>
    <Text style={studioStyles.body}>Invited testers should use Google or Apple with the email the owner invited.</Text>
    <View style={studioStyles.card}>
      <Text accessibilityRole="header" style={studioStyles.label}>Store reviewer sign-in</Text>
      <TextInput accessibilityLabel="Reviewer email" placeholder="Reviewer email" autoCapitalize="none"
        keyboardType="email-address" autoComplete="email" textContentType="username"
        style={studioStyles.field} value={reviewEmail} onChangeText={setReviewEmail}/>
      <TextInput accessibilityLabel="Reviewer password" placeholder="Reviewer password" secureTextEntry
        autoComplete="password" textContentType="password"
        style={studioStyles.field} value={reviewPassword} onChangeText={setReviewPassword}/>
      <StudioButton title={loading ? 'Signing in…' : 'Sign in as reviewer'}
        disabled={loading || !reviewEmail.trim() || !reviewPassword} onPress={signInReviewer}/>
    </View>
    </StudioScreen>
  </KeyboardAvoidingView>;
}
