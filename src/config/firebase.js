import { initializeApp } from 'firebase/app';
import { initializeAuth, getReactNativePersistence } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Your web app's Firebase configuration.
const firebaseConfig = {
  apiKey: "AIzaSyASvBGJ3uobKaNcJ8mwrpuOUQqbHX6UmFo",
  authDomain: "orangeelixers-a27d1.firebaseapp.com",
  projectId: "orangeelixers-a27d1",
  storageBucket: "orangeelixers-a27d1.firebasestorage.app",
  messagingSenderId: "1093060876224",
  appId: "1:1093060876224:web:b198dc8782d565e005da25"
};

// Initialize Firebase App
const app = initializeApp(firebaseConfig);

// Initialize Firebase Auth with AsyncStorage persistence
const auth = initializeAuth(app, {
  persistence: getReactNativePersistence(AsyncStorage)
});

// Initialize Firestore Database
const db = getFirestore(app);

export { app, auth, db };