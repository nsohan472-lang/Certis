// Shared by the server functions (files starting with _ are not deployed as functions of their own).
// Every call must come from someone signed in to Certis with Google: the browser sends its Firebase ID token,
// checked here against Google's public keys. Telegram and Slack use the owner's bot tokens, so only the emails in
// CONNECTOR_OWNER_EMAILS may sync them. Keys live only in Vercel environment variables.
import { createRemoteJWKSet, jwtVerify } from 'jose'

const PROJECT = 'certis-crm-bco45'
const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))

export async function verifyToken(token) {
  if (!token || token === 'demo') return null
  try {
    const { payload } = await jwtVerify(token, JWKS, { issuer: `https://securetoken.google.com/${PROJECT}`, audience: PROJECT })
    return { uid: payload.sub, email: String(payload.email || '').toLowerCase() }
  } catch {
    return null
  }
}

// Swappable in tests.
export const deps = { verifyToken }

export function send(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

export function isOwner(user, env = process.env) {
  const list = String(env.CONNECTOR_OWNER_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
  return !!user?.email && list.includes(user.email)
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body
  if (typeof req.body === 'string') { try { return JSON.parse(req.body) } catch { return null } }
  let raw = ''
  for await (const chunk of req) { raw += chunk; if (raw.length > 2_000_000) return null }
  try { return raw ? JSON.parse(raw) : {} } catch { return null }
}

// POST only, a signed-in user, and a JSON body. Returns { user, body } or null after answering.
export async function guard(req, res) {
  if (req.method !== 'POST') { send(res, 405, { error: 'Use POST.' }); return null }
  const h = String(req.headers?.authorization || '')
  const user = await deps.verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '')
  if (!user) { send(res, 401, { error: 'Sign in with Google on the live app to use this.' }); return null }
  const body = await readBody(req)
  if (!body || typeof body !== 'object') { send(res, 400, { error: 'The request was not valid JSON.' }); return null }
  return { user, body }
}
