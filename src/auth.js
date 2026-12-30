// Real Google sign-in for the deployed app, through Firebase Authentication.
// Each sign-in is recorded in the Realtime Database (users/{uid} and signins/{uid}) so the team
// can see who tried the prototype. Database rules let a person write only their own records,
// and nobody can read them from the app: they are viewed in the Firebase console.
// On localhost the sign-in stays simulated so the e2e suite runs offline; add ?auth=google to try
// the real one locally (the choice is remembered until ?auth=demo). Everywhere else it is always Google.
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
  if (!LOCAL) return true // the live app: nothing in the address or in storage can switch Google off
  try {
    const q = new URLSearchParams(location.search).get("auth")
    if (q === "google" || q === "demo") localStorage.setItem("certis-auth", q)
    const saved = localStorage.getItem("certis-auth")
    if (saved) return saved === "google"
  } catch { /* private mode */ }
  return false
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

// False only when Google says nobody is signed in. If it cannot be checked (offline, say), keep the person in.
export async function hasGoogleSession() {
  try {
    const { a } = await load()
    await a.authStateReady()
    return !!a.currentUser
  } catch { return true }
}

export async function signOutGoogle() {
  if (!REAL_AUTH) return
  try { const { auth, a } = await load(); await auth.signOut(a) } catch { /* already signed out */ }
}

// A sign-in token the app's own server functions (api/) check, so only signed-in people use voice and the connectors.
// The simulated sign-in on localhost has none: the server answers 401, and the app says it works on the live app.
export async function getIdToken() {
  if (!REAL_AUTH) return "demo"
  try {
    const { a } = await load()
    await a.authStateReady?.()
    return a.currentUser ? await a.currentUser.getIdToken() : "demo"
  } catch { return "demo" }
}

// Gmail, read-only. Asks Google for the gmail.readonly scope for the account that is signed in, and returns a
// short-lived access token (about an hour). The token is kept in memory only, never saved.
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
export async function connectGmail(fallbackEmail = "") {
  if (!REAL_AUTH) return { token: "demo", email: fallbackEmail } // simulated sign-in: tests answer Gmail's address
  const { auth, a } = await load()
  await a.authStateReady?.()
  const provider = new auth.GoogleAuthProvider()
  provider.addScope(GMAIL_SCOPE)
  if (a.currentUser?.email) provider.setCustomParameters({ login_hint: a.currentUser.email })
  let result
  try {
    result = a.currentUser ? await auth.reauthenticateWithPopup(a.currentUser, provider) : await auth.signInWithPopup(a, provider)
  } catch (e) {
    if (e?.code === "auth/user-mismatch") throw new Error("Pick the same Google account you signed in to Certis with.")
    throw new Error(authMessage(e))
  }
  const cred = auth.GoogleAuthProvider.credentialFromResult(result)
  if (!cred?.accessToken) throw new Error("Google did not give access to Gmail. Try again, and tick the Gmail box.")
  return { token: cred.accessToken, email: result.user.email }
}
