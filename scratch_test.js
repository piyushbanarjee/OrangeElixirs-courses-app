const { initializeApp } = require('firebase/app');
const { getFirestore, collection, query, orderBy, getDocs } = require('firebase/firestore');

const firebaseConfig = {
  apiKey: "AIzaSyASvBGJ3uobKaNcJ8mwrpuOUQqbHX6UmFo",
  authDomain: "orangeelixers-a27d1.firebaseapp.com",
  projectId: "orangeelixers-a27d1",
  storageBucket: "orangeelixers-a27d1.firebasestorage.app",
  messagingSenderId: "1093060876224",
  appId: "1:1093060876224:web:b198dc8782d565e005da25"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

async function run() {
  console.log("Querying forum_posts...");
  try {
    const q = query(collection(db, 'forum_posts'), orderBy('createdAt', 'desc'));
    const snapshot = await getDocs(q);
    console.log("Success! Found posts count:", snapshot.size);
    snapshot.forEach(doc => {
      console.log(doc.id, doc.data());
    });
  } catch (err) {
    console.error("Query failed with error:", err);
  }
}

run();
