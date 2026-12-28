// Voice and writing help through Sarvam AI (https://docs.sarvam.ai). The key stays here, on the server.
//   stt      speech to English text (saaras:v4, mode translate): up to 30 seconds of audio
//   tts      text to speech (bulbul:v4-flash, en-IN): up to 600 characters
//   extract  picks Create opportunity fields out of a sentence (sarvam-105b, JSON schema)
//   summary  rewrites a deal's summary facts as a short paragraph (sarvam-105b)
import { guard, send } from './_auth.js'

const BASE = 'https://api.sarvam.ai'
const MAX_AUDIO_B64 = 1_400_000 // about 1 MB of audio: far more than 30 seconds of Opus
const STAGES = ['Discovery', 'Demo', 'Proposal', 'Negotiation', 'Won', 'Lost']

export class SarvamError extends Error { constructor(status, message) { super(message); this.status = status } }

async function sarvam(path, init, key) {
  let r
  try { r = await fetch(`${BASE}${path}`, { ...init, headers: { 'api-subscription-key': key, ...(init.headers || {}) } }) } catch { throw new SarvamError(502, 'Could not reach Sarvam. Try again.') }
  const data = await r.json().catch(() => ({}))
  if (r.ok) return data
  if (r.status === 402) throw new SarvamError(402, 'Voice is out of Sarvam credits. Add credits in the Sarvam dashboard.')
  if (r.status === 401 || r.status === 403) throw new SarvamError(503, 'Voice is not set up: the Sarvam key was refused. Check SARVAM_API_KEY in Vercel.')
  if (r.status === 429) throw new SarvamError(429, 'Sarvam is busy. Wait a moment and try again.')
  const msg = data?.error?.message || data?.message || ''
  throw new SarvamError(r.status >= 500 ? 502 : 400, msg ? `Sarvam: ${String(msg).slice(0, 160)}` : 'Sarvam could not do that. Try again.')
}

// sarvam-105b may think out loud before answering; keep only the answer.
export function answerText(data) {
  const raw = String(data?.choices?.[0]?.message?.content || '')
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
}
export function firstJson(text) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try { return JSON.parse(text.slice(start, end + 1)) } catch { return null }
}

const DEAL_SCHEMA = {
  name: 'deal', strict: true,
  schema: {
    type: 'object', additionalProperties: false,
    required: ['name', 'company', 'stage', 'value', 'contact'],
    properties: {
      name: { type: 'string', description: 'Short deal name, without the company name' },
      company: { type: 'string', description: 'Customer company; use the exact existing name if it matches one' },
      stage: { type: 'string', enum: [...STAGES, ''] },
      value: { type: 'number', description: 'Deal value in Indian rupees (1 lakh = 100000, 1 crore = 10000000); 0 if not said' },
      contact: {
        type: 'object', additionalProperties: false, required: ['name', 'email', 'phone', 'title'],
        properties: { name: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, title: { type: 'string' } },
      },
    },
  },
}

export function cleanDeal(d) {
  if (!d || typeof d !== 'object') return null
  const s = (x, n = 120) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
  const c = d.contact && typeof d.contact === 'object' ? d.contact : {}
  return {
    name: s(d.name), company: s(d.company), stage: STAGES.includes(d.stage) ? d.stage : '',
    value: Number.isFinite(Number(d.value)) && Number(d.value) > 0 ? Math.round(Number(d.value)) : 0,
    contact: { name: s(c.name, 80), email: s(c.email, 120).toLowerCase(), phone: s(c.phone, 30), title: s(c.title, 60) },
  }
}

export default async function handler(req, res, env = process.env) {
  const ok = await guard(req, res)
  if (!ok) return
  const { body } = ok
  const key = env.SARVAM_API_KEY
  if (!key) return send(res, 503, { error: 'Voice is not set up yet: add SARVAM_API_KEY in Vercel.' })
  try {
    if (body.action === 'stt') {
      const audio = String(body.audio || '')
      if (!audio) return send(res, 400, { error: 'No recording was sent.' })
      if (audio.length > MAX_AUDIO_B64) return send(res, 413, { error: 'That recording is too long. Keep it under 30 seconds.' })
      const mime = /^audio\/[a-z0-9.+-]+$/i.test(body.mime || '') ? body.mime : 'audio/webm'
      const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : mime.includes('wav') ? 'wav' : 'webm'
      const form = new FormData()
      form.append('file', new Blob([Buffer.from(audio, 'base64')], { type: mime }), `speech.${ext}`)
      form.append('model', 'saaras:v4')
      form.append('mode', 'translate')
      const data = await sarvam('/speech-to-text', { method: 'POST', body: form }, key)
      return send(res, 200, { text: String(data.transcript || '').trim(), language: data.language_code || null })
    }
    if (body.action === 'tts') {
      const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 600)
      if (!text) return send(res, 400, { error: 'Nothing to read aloud.' })
      const req1 = { text, language_code: 'en-IN', model: 'bulbul:v4-flash', speaker: env.SARVAM_TTS_SPEAKER || 'simran_en_customer' }
      let data
      try { data = await sarvam('/text-to-speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req1) }, key) } catch (e) {
        if (e.status !== 400) throw e
        // An unknown voice name: fall back to the model's default voice.
        const { speaker, ...rest } = req1 // eslint-disable-line no-unused-vars
        data = await sarvam('/text-to-speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rest) }, key)
      }
      return send(res, 200, { audio: data.audios?.[0] || '' })
    }
    if (body.action === 'extract') {
      const text = String(body.text || '').slice(0, 2000)
      if (!text.trim()) return send(res, 400, { error: 'Nothing was said.' })
      const companies = (Array.isArray(body.companies) ? body.companies : []).map((c) => String(c).slice(0, 80)).slice(0, 80)
      const data = await sarvam('/v1/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'sarvam-105b', temperature: 0, max_tokens: 700,
          response_format: { type: 'json_schema', json_schema: DEAL_SCHEMA },
          messages: [
            { role: 'system', content: `You fill a CRM "Create opportunity" form from what a salesperson said. Use only what was said; leave a field empty ("" or 0) if it was not said. Stages: ${STAGES.join(', ')}. Existing companies: ${companies.join('; ') || 'none'}. Reply with the JSON object only.` },
            { role: 'user', content: text },
          ],
        }),
      }, key)
      return send(res, 200, { deal: cleanDeal(firstJson(answerText(data))) })
    }
    if (body.action === 'summary') {
      const facts = String(body.facts || '').slice(0, 3000)
      if (!facts.trim()) return send(res, 400, { error: 'No deal facts were sent.' })
      const data = await sarvam('/v1/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'sarvam-105b', temperature: 0.2, max_tokens: 500,
          messages: [
            { role: 'system', content: 'Write a short summary of a sales deal for the salesperson who owns it: 3 or 4 plain sentences in Indian English. Use only the facts given; do not invent names, numbers or dates. End with the most useful next step.' },
            { role: 'user', content: facts },
          ],
        }),
      }, key)
      return send(res, 200, { text: answerText(data).slice(0, 1200) })
    }
    return send(res, 400, { error: 'Unknown action.' })
  } catch (e) {
    return send(res, e.status || 500, { error: e.message || 'Something went wrong.' })
  }
}
