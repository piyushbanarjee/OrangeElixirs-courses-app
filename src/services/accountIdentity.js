import * as Apple from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { configureGoogleSignIn } from '../config/google';
import { GoogleAuthProvider, OAuthProvider, linkWithCredential, reauthenticateWithCredential, updateProfile } from 'firebase/auth';
import { auth } from '../config/firebase';

export async function appleCredential() {
  const rawNonce = Crypto.randomUUID();
  const nonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  const result = await Apple.signInAsync({
    nonce,
    requestedScopes: [Apple.AppleAuthenticationScope.FULL_NAME, Apple.AppleAuthenticationScope.EMAIL],
  });
  if (!result.identityToken) throw new Error('Apple did not return a sign-in token.');
  const parts = [result.fullName?.givenName, result.fullName?.familyName].filter(Boolean);
  return {
    credential: new OAuthProvider('apple.com').credential({ idToken: result.identityToken, rawNonce }),
    displayName: parts.join(' ').trim() || null,
    authorizationCode: result.authorizationCode || null,
  };
}

export async function applyAppleDisplayName(user, displayName) {
  if (!user || !displayName || user.displayName) return;
  await updateProfile(user, { displayName });
  await user.getIdToken(true);
}

async function googleCredential() {
  configureGoogleSignIn();
  await GoogleSignin.signOut().catch(() => {});
  const result = await GoogleSignin.signIn();
  const idToken = result?.data?.idToken || result?.idToken;
  if (!idToken) throw new Error('Google sign-in was not completed.');
  return GoogleAuthProvider.credential(idToken);
}

export async function linkIdentity(provider) {
  const user = auth.currentUser;
  if (provider === 'apple.com') {
    const { credential, displayName } = await appleCredential();
    if (!user || auth.currentUser?.uid !== user.uid) throw new Error('Your account changed. Try again.');
    await linkWithCredential(user, credential);
    await applyAppleDisplayName(auth.currentUser, displayName);
    return;
  }
  const credential = await googleCredential();
  if (!user || auth.currentUser?.uid !== user.uid) throw new Error('Your account changed. Try again.');
  await linkWithCredential(user, credential);
}

export async function confirmAccountIdentity(useApple) {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in again to continue.');
  let credential;
  let authorizationCode = null;
  if (useApple) {
    ({ credential, authorizationCode } = await appleCredential());
  } else {
    credential = await googleCredential();
  }
  if (auth.currentUser?.uid !== user.uid) throw new Error('Your account changed. Try again.');
  await reauthenticateWithCredential(user, credential);
  await user.getIdToken(true);
  return { authorizationCode };
}
