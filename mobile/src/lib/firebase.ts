import { initializeApp, getApps, getApp } from "firebase/app";
// getReactNativePersistence is provided by the "react-native" export condition
// at runtime (Metro resolves it), but it isn't in Firebase's default TS types —
// hence the ts-ignore. This keeps the user signed in across app restarts.
// @ts-ignore
import { initializeAuth, getReactNativePersistence, getAuth } from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Firebase web config for the MacroWolf project. These values are meant to be
// embedded in the client — they are NOT secrets (access is guarded by Firebase
// Auth + security rules, not by hiding this config).
const firebaseConfig = {
  apiKey: "AIzaSyD3jYwJmwRwWHXDxpEdNh9g0OaecYixGjY",
  authDomain: "macrowolf-25f44.firebaseapp.com",
  projectId: "macrowolf-25f44",
  storageBucket: "macrowolf-25f44.firebasestorage.app",
  messagingSenderId: "8243120285",
  appId: "1:8243120285:web:10591e45838c75cd8aac74",
  measurementId: "G-JMBXD7VG97",
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// initializeAuth must run once; on Fast Refresh it throws "already-initialized",
// so fall back to getAuth.
let _auth;
try {
  _auth = initializeAuth(app, {
    persistence: getReactNativePersistence(AsyncStorage),
  });
} catch {
  _auth = getAuth(app);
}

export const auth = _auth;
export { app };
