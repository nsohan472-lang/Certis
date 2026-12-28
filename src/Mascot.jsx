// Certis, the panda mascot. It pops up when the user makes a winning move: a deal marked Won,
// a call readiness check passed, or a project team confirmed. The watcher compares each new
// store state with the previous one, so it fires the same way from every screen (and from chat).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { go, useStore } from './hooks.js'
import { planFor } from './lib/resources.js'
import { winsBetween } from './lib/mascot.js'
import { fireConfetti } from './Flair.jsx'

const PREF_KEY = 'certis-mascot'
export const MASCOT_IMG = '/mascot/certis.png'
const MASCOT_VIDEO = '/mascot/certis-win.mp4'
export const HELLO_VIDEO = '/mascot/certis-hello.mp4'
const SHOW_MS = 8000

// --- tiny external store: the queue of celebrations, and the on/off preference
const listeners = new Set()
let queue = []
let enabled = (() => { try { return localStorage.getItem(PREF_KEY) !== 'off' } catch { return true } })()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l) }

export function celebrate(c) {
  if (!enabled && !c.force) return
  queue = [...queue.filter((x) => x.key !== c.key), { ...c, id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}` }].slice(-3)
  emit()
}
export const dismissCelebration = (id) => { queue = queue.filter((x) => x.id !== id); emit() }
export function setMascotEnabled(on) {
  enabled = on
  try { localStorage.setItem(PREF_KEY, on ? 'on' : 'off') } catch { /* private mode */ }
  if (!on) queue = []
  emit()
}
export const useMascotEnabled = () => useSyncExternalStore(subscribe, () => enabled)
const useQueue = () => useSyncExternalStore(subscribe, () => queue)

export function CelebrationWatcher() {
  const state = useStore()
  const prev = useRef(state)
  useEffect(() => {
    const wins = winsBetween(prev.current, state)
    prev.current = state
    wins.forEach((w) => {
      if (w.kind === 'won') {
        const o = state.opportunities.find((x) => x.id === w.oppId)
        const plan = o ? planFor(state, o) : null
        if (plan) w.action = { label: plan.label, href: plan.href.slice(1) }
      } else if (w.href) w.action = { label: w.kind === 'team' ? 'Open the project' : 'Open call prep', href: w.href }
      celebrate(w)
    })
  }, [state])
  return null
}

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function Celebration({ c, onClose }) {
  const [paused, setPaused] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const still = reducedMotion()
  // A won deal gets a full-screen confetti burst; readiness and team wins get a smaller one.
  useEffect(() => { if (c.kind === 'won') fireConfetti(); else if (c.kind !== 'hello') fireConfetti({ pieces: 70 }) }, [c.kind])
  useEffect(() => {
    if (paused) return
    const t = setTimeout(() => setLeaving(true), SHOW_MS)
    return () => clearTimeout(t)
  }, [paused])
  useEffect(() => {
    if (!leaving) return
    const t = setTimeout(onClose, still ? 0 : 220)
    return () => clearTimeout(t)
  }, [leaving, onClose, still])
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') setLeaving(true) }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  return (
    <div className={`mascot-pop${leaving ? ' leaving' : ''}`} data-kind={c.kind}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="mascot-stage" aria-hidden="true">
        {still
          ? <img src={MASCOT_IMG} alt="" />
          : <video src={c.kind === 'hello' ? HELLO_VIDEO : MASCOT_VIDEO} poster={MASCOT_IMG} autoPlay muted playsInline preload="auto" />}
      </div>
      <div className="mascot-copy">
        <p className="mascot-name">{c.kind === 'won' ? '🎉 Certis' : 'Certis'}</p>
        <p className="mascot-title">{c.title}</p>
        <p className="mascot-body">{c.body}</p>
        {c.action && (
          <button className="btn btn-primary btn-sm" onClick={() => { go(c.action.href); setLeaving(true) }}>{c.action.label}</button>
        )}
      </div>
      <button className="mascot-close" aria-label="Close Certis" onClick={() => setLeaving(true)}>×</button>
    </div>
  )
}

export function MascotLayer() {
  const q = useQueue()
  const c = q[0]
  return (
    <div className="mascot-layer" role="status" aria-live="polite">
      {c && <Celebration key={c.id} c={c} onClose={() => dismissCelebration(c.id)} />}
    </div>
  )
}

// A static Certis for friendly spots (login, guide, empty states). Size follows its container.
export function MascotStill({ className = '' }) {
  return <img className={`mascot-still ${className}`} src={MASCOT_IMG} alt="Certis, the panda" />
}

// Certis is always in the sidebar, so the user can see the mascot before the first win.
// Clicking it says hello in the same pop-up the wins use.
const HELLO = { key: 'hello', kind: 'hello', title: 'Hi, I’m Certis!', body: 'I cheer when you win a deal, pass a call readiness check or confirm a project team. Mark a deal as Won to see me celebrate.', force: true }
export function CertisBuddy({ compact = false }) {
  const on = useMascotEnabled()
  if (compact) {
    return (
      <button type="button" className="icon-btn certis-buddy-rail" aria-label="Say hi to Certis" onClick={() => celebrate(HELLO)}>
        <img src={MASCOT_IMG} alt="" />
      </button>
    )
  }
  return (
    <button type="button" className="certis-buddy" onClick={() => celebrate(HELLO)} aria-label="Certis, the mascot. Say hi">
      <img src={MASCOT_IMG} alt="" />
      <span className="certis-buddy-text">
        <strong>Certis</strong>
        <span>{on ? 'Watching for your wins' : 'Cheers are off in Settings'}</span>
      </span>
    </button>
  )
}

// A friendly hello right after a real Google sign-in ("Welcome, Asha!"). Respects the Settings switch.
export function welcome(name) {
  const first = (name || '').trim().split(/\s+/)[0]
  celebrate({ key: 'welcome', kind: 'hello', title: first ? `Welcome, ${first}!` : 'Welcome to Certis!', body: 'Good to see you. Ask me anything with the Certis button at the bottom right, and I will cheer right here when you win a deal.' })
}

// The waving Certis on the login page: waves once when the page opens, and again when you
// point at, tap or focus it. Under reduced motion it stays a still picture.
export function LoginMascot({ compact = false }) {
  const ref = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [waves, setWaves] = useState(0)
  const still = reducedMotion()
  const wave = () => { const v = ref.current; if (!v || still) return; v.currentTime = 0; v.play().catch(() => {}) }
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') wave() }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`login-stage${compact ? ' compact' : ''}${playing ? ' is-playing' : ''}`} onMouseEnter={wave} onClick={wave}>
      <img className="login-mascot" src={MASCOT_IMG} alt={compact ? '' : 'Certis, the panda'} />
      {!still && (
        <video ref={ref} className="login-wave" src={HELLO_VIDEO} autoPlay muted playsInline preload="auto" aria-hidden="true"
          onPlaying={() => setPlaying(true)} onPlay={() => setWaves((n) => n + 1)} />
      )}
      {waves > 0 && !compact && <span key={waves} className="login-bubble" aria-hidden="true">Hi there! 👋</span>}
    </div>
  )
}
