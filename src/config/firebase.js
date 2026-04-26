import {initializeApp} from 'firebase/app';
import {getAuth} from 'firebase/auth';
import {getFirestore} from 'firebase/firestore';

const firebaseConfig = {
    apiKey: "AIzaSyBG07PZYy9plvcfVXAYREqih2VIkZccIJw",
    authDomain: "orangeelixers.firebaseapp.com",
    projectId: "orangeelixers",
    storageBucket: "orangeelixers.firebasestorage.app",
    messagingSenderId: "552322279435",
    appId: "1:552322279435:android:7f54102230efb07f7dbf0e"
};

const app = initializeApp(firebaseConfig);

export const auth= getAuth(app);
export const db = getFirestore(app);