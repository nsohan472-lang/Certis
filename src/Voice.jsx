// Voice, through Sarvam AI. The browser records up to 30 seconds, and the app's own server (api/voice.js) sends it
// to Sarvam, which returns English text from any Indian language. The Sarvam key never reaches the browser.
// Whatever is heard goes into a text box or a form first, so a person checks it before anything happens.
import { useEffect, useRef, useState } from 'react'
import { getIdToken } from './auth.js'
import { track } from './lib/track.js'
import { Icon } from './icons.jsx'

export const MAX_SECONDS = 30

// Calls one of the app's server functions with the sign-in token. Throws an Error with a message a person can act on.
export async function callApi(path, body) {
  const token = await getIdToken()
  let r
  try {
    r = await fetch(`/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
  } catch {
    throw new Error('No connection. Check your internet and try again.')
  }
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    throw new Error(data.error || (r.status === 401 ? 'Sign in with Google on the live app to use this.' : r.status === 404 || r.status === 405 ? 'This works on the live app (certis-beta.vercel.app).' : 'That did not work. Try again.'))
  }
  return data
}

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const fr = new FileReader()
  fr.onload = () => resolve(String(fr.result).split(',')[1] || '')
  fr.onerror = () => reject(new Error('Could not read the recording.'))
  fr.readAsDataURL(blob)
})

export const voiceSupported = () => typeof window !== 'undefined' && !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)

// Records, then turns speech into text. onText gets the English transcript.
export function useVoice({ onText, max = MAX_SECONDS }) {
  const [phase, setPhase] = useState('idle') // idle | rec | busy
  const [secs, setSecs] = useState(0)
  const [level, setLevel] = useState(0)
  const [error, setError] = useState('')
  const r = useRef({})
  const cb = useRef(onText)
  cb.current = onText

  const cleanup = () => {
    const x = r.current
    clearInterval(x.timer)
    cancelAnimationFrame(x.raf)
    x.stream?.getTracks().forEach((t) => t.stop())
    x.ctx?.close?.().catch(() => {})
    r.current = { cancelled: x.cancelled }
    setLevel(0)
  }
  useEffect(() => () => { r.current.cancelled = true; try { r.current.rec?.state === 'recording' && r.current.rec.stop() } catch { /* gone */ } cleanup() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const stop = () => { const rec = r.current.rec; if (rec && rec.state === 'recording') rec.stop() }
  const cancel = () => { r.current.cancelled = true; stop() }

  const start = async () => {
    setError('')
    if (!voiceSupported()) { setError('This browser cannot record audio. Try Chrome, Edge or Safari.'); return }
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (e) {
      setError(e?.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it from the icon in the address bar, then try again.' : 'No microphone was found.')
      return
    }
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => window.MediaRecorder.isTypeSupported?.(m)) || ''
    const rec = new window.MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    const chunks = []
    rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data) }
    rec.onstop = async () => {
      const keep = !r.current.cancelled
      const type = (rec.mimeType || mime || 'audio/webm').split(';')[0]
      cleanup()
      r.current.cancelled = false
      if (!keep || !chunks.length) { setPhase('idle'); return }
      setPhase('busy')
      try {
        const audio = await toBase64(new Blob(chunks, { type }))
        const { text } = await callApi('voice', { action: 'stt', audio, mime: type })
        if (!text?.trim()) throw new Error('I did not catch that. Try again, a little closer to the microphone.')
        track('Voice used')
        cb.current(text.trim())
      } catch (e) {
        setError(e.message)
      }
      setPhase('idle')
    }
    const x = { stream, rec, cancelled: false }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      const ctx = new Ctx()
      const an = ctx.createAnalyser()
      an.fftSize = 256
      ctx.createMediaStreamSource(stream).connect(an)
      const buf = new Uint8Array(an.frequencyBinCount)
      const tick = () => {
        an.getByteTimeDomainData(buf)
        let m = 0
        for (const v of buf) m = Math.max(m, Math.abs(v - 128))
        setLevel(m / 128)
        r.current.raf = requestAnimationFrame(tick)
      }
      x.ctx = ctx
      x.raf = requestAnimationFrame(tick)
    } catch { /* the level ring is only decoration */ }
    const t0 = Date.now()
    x.timer = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); setSecs(s); if (s >= max) stop() }, 250)
    r.current = x
    setSecs(0)
    setPhase('rec')
    rec.start()
  }
  return { phase, secs, level, error, start, stop, cancel, clearError: () => setError('') }
}

// Reads text aloud with Sarvam's text-to-speech. One voice at a time.
let playing = null
export async function speak(text) {
  const clean = String(text || '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 600)
  if (!clean) return
  const { audio } = await callApi('voice', { action: 'tts', text: clean })
  if (!audio) return
  stopSpeaking()
  playing = new Audio(`data:audio/wav;base64,${audio}`)
  await playing.play().catch(() => {})
}
export function stopSpeaking() { try { playing?.pause() } catch { /* nothing playing */ } playing = null }

// The microphone button. While recording it turns into a stop button with a timer and a ring that follows your voice.
export function MicButton({ onText, label = 'Speak', className = '', showLabel = false }) {
  const v = useVoice({ onText })
  const rec = v.phase === 'rec'
  const busy = v.phase === 'busy'
  return (
    <span className={`mic-wrap ${className}`}>
      <span className="mic-row">
        <button type="button" className={`mic-btn${rec ? ' rec' : ''}${busy ? ' busy' : ''}`} style={{ '--lvl': v.level }}
          onClick={rec ? v.stop : v.start} disabled={busy}
          aria-label={rec ? `Stop recording (${v.secs} of ${MAX_SECONDS} seconds)` : busy ? 'Working out what you said' : label}
          title={rec ? 'Stop' : label}>
          <Icon name={rec ? 'stop' : 'mic'} size={14} />
          {showLabel && <span>{rec ? `Stop · 0:${String(v.secs).padStart(2, '0')}` : busy ? 'Listening…' : label}</span>}
        </button>
        {rec && !showLabel && <span className="mic-time" aria-hidden="true">0:{String(v.secs).padStart(2, '0')}</span>}
        {rec && <button type="button" className="link-btn mic-cancel" onClick={v.cancel}>Cancel</button>}
      </span>
      <span className="sr-only" aria-live="polite">{rec ? 'Recording. Speak now.' : busy ? 'Working out what you said.' : ''}</span>
      {v.error && <span className="mic-error" role="alert">{v.error} <button type="button" className="link-btn" onClick={v.clearError}>OK</button></span>}
    </span>
  )
}
