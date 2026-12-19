import { Platform } from 'react-native';
import { GoogleSignin } from '@react-native-google-signin/google-signin';

export function configureGoogleSignIn() {
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!webClientId) {
    throw new Error('Google sign-in is not configured. Please contact support.');
  }
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (Platform.OS === 'ios' && !iosClientId) {
    throw new Error('Google sign-in for iPhone needs its Firebase iOS configuration.');
  }
  GoogleSignin.configure({ webClientId, iosClientId, offlineAccess: false });
}
