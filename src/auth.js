// Real Google sign-in for the deployed app, through Firebase Authentication.
// Each sign-in is recorded in the Realtime Database (users/{uid} and signins/{uid}) so the team
// can see who tried the prototype. Database rules let a person write only their own records,
// and nobody can read them from the app: they are viewed in the Firebase console.
// On localhost the sign-in stays simulated so the e2e suite runs offline; add ?auth=google to try
// the real one locally (the choice is remembered until ?auth=demo).
export const firebaseConfig = {
  apiKey: 'AIzaSyCKbvHan3fJ52FY3i0EGTgrjsCVVOL66yU',
  authDomain: 'certis-crm-bco45.firebaseapp.com',
  databaseURL: 'https://certis-crm-bco45-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'certis-crm-bco45',
  storageBucket: 'certis-crm-bco45.firebasestorage.app',
  messagingSenderId: '587364338722',
  appId: '1:587364338722:web:81a151b0172afc3f204e7b'
}

const LOCAL = typeof location !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
function pick() {
  try {
    const q = new URLSearchParams(location.search).get("auth")
    if (q === "google" || q === "demo") localStorage.setItem("certis-auth", q)
    const saved = localStorage.getItem("certis-auth")
    if (saved) return saved === "google"
  } catch { /* private mode */ }
  return !LOCAL
}
export const REAL_AUTH = typeof window !== "undefined" && pick()

let fb = null
async function load() {
  if (fb) return fb
  const [{ initializeApp }, auth, db] = await Promise.all([import("firebase/app"), import("firebase/auth"), import("firebase/database")])
  const app = initializeApp(firebaseConfig)
  fb = { auth, db, a: auth.getAuth(app), d: db.getDatabase(app) }
  return fb
}

const MESSAGES = {
  "auth/popup-closed-by-user": "The Google window was closed before you signed in.",
  "auth/cancelled-popup-request": "The Google window was closed before you signed in.",
  "auth/popup-blocked": "Your browser blocked the Google window. Allow pop-ups for this site and try again.",
  "auth/unauthorized-domain": "Google sign-in is not set up for this address yet.",
  "auth/operation-not-allowed": "Google sign-in is not switched on yet.",
  "auth/configuration-not-found": "Google sign-in is not switched on yet.",
  "auth/network-request-failed": "No connection. Check your internet and try again.",
}
export const authMessage = (e) => MESSAGES[e?.code] || "Google sign-in did not work. Try again."

// Opens the Google window, then records the sign-in. Returns { name, email }.
export async function signInWithGoogle() {
  const { auth, db, a, d } = await load()
  const provider = new auth.GoogleAuthProvider()
  provider.setCustomParameters({ prompt: "select_account" })
  const { user } = await auth.signInWithPopup(a, provider)
  const name = user.displayName || user.email.split("@")[0]
  try {
    const ref = db.ref(d, `users/${user.uid}`)
    const prev = (await db.get(ref)).val()
    await db.set(ref, {
      name: name.slice(0, 120), email: user.email,
      firstSeen: prev?.firstSeen ?? Date.now(), lastSeen: db.serverTimestamp(), signIns: (prev?.signIns || 0) + 1,
    })
    await db.push(db.ref(d, `signins/${user.uid}`), { at: db.serverTimestamp(), email: user.email, device: navigator.userAgent.slice(0, 200) })
  } catch (e) { console.warn("Could not record the sign-in", e?.code || e) }
  return { name, email: user.email }
}

export async function signOutGoogle() {
  if (!REAL_AUTH) return
  try { const { auth, a } = await load(); await auth.signOut(a) } catch { /* already signed out */ }
}
