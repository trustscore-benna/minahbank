// Firebase Configuration
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDDlVruQQ_UO2CQwO2SqeHmhEJHipfdbLM",
  authDomain: "minah-bank.firebaseapp.com",
  databaseURL: "https://minah-bank-default-rtdb.firebaseio.com",
  projectId: "minah-bank",
  storageBucket: "minah-bank.firebasestorage.app",
  messagingSenderId: "329243512593",
  appId: "1:329243512593:web:f19ac322f988c12146c6b0",
  measurementId: "G-VYE78FP3VX"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();