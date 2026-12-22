import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, GoogleAuthProvider, getRedirectResult, signInWithPopup, signInWithRedirect, signOut } from 'firebase/auth';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
export const configured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);
export const auth = configured ? getAuth(initializeApp(config)) : null;
if (auth && import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
}
function isMobileBrowser() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(max-width: 850px)')?.matches ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''),
  );
}
export async function resolveRedirectLogin() {
  if (!auth) return null;
  return getRedirectResult(auth);
}
export async function login() {
  if (!auth) throw new Error('Portal setup is incomplete. Please follow the project setup guide.');
  const provider = new GoogleAuthProvider(); provider.setCustomParameters({ prompt: 'select_account' });
  if (isMobileBrowser()) {
    await signInWithRedirect(auth, provider);
    return;
  }
  await signInWithPopup(auth, provider);
}
export async function logout() { if (auth) await signOut(auth); }
export async function api(path, options = {}) {
  if (!auth?.currentUser) throw new Error('Please sign in with Google.');
  const base = import.meta.env.VITE_ADMIN_API_URL || '/api';
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, { ...options, headers: {
    'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...options.headers,
  } });
  const type = response.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new Error(`The admin service returned an unexpected response (HTTP ${response.status}). Please retry signing in.`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not complete this action.');
  return data;
}
