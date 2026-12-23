import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyA90cF0HLnIl1xgKIhO0DpiNCShTKN6SM4",
  authDomain: "evilclaude.firebaseapp.com",
  projectId: "evilclaude",
  storageBucket: "evilclaude.firebasestorage.app",
  messagingSenderId: "841659760521",
  appId: "1:841659760521:web:5c94e81fd27b7d29c1eb58"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Oturum tarayıcıda kalıcı olsun: sayfa yenilenince çıkış yapılmasın.
setPersistence(auth, browserLocalPersistence).catch((e) =>
  console.error("oturum kalıcılığı ayarlanamadı", e));
export const db = getFirestore(app);
