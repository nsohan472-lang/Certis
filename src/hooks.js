import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { reduce, seedState } from './lib/store.js'
import { seedResources } from './lib/resources.js'
import { seedOutreach } from './lib/outreach.js'
import { eventsFor, track } from './lib/track.js'

const KEY = 'certis-crm-v1'

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      // Saved before Resourcing existed: add its sample team and projects.
      if (parsed.version === 3) {
        let s = parsed.employees ? parsed : { ...parsed, ...seedResources(Date.now()) }
        // Saved before Outreach existed: add its settings and the sample meeting.
        if (!s.outreach) { const o = seedOutreach(Date.now()); s = { ...s, outreach: o.outreach, meetings: [...s.meetings, ...o.meetings] } }
        return s
      }
    }
  } catch { /* fall through to seed */ }
  return seedState()
}

let state = load()
const listeners = new Set()

export function dispatch(action) {
  const actions = Array.isArray(action) ? action : [action]
  for (const a of actions) {
    for (const [event, props] of eventsFor(a, state)) track(event, props)
    state = reduce(state, a)
  }
  try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* storage full or blocked */ }
  listeners.forEach((l) => l())
}

export function getState() { return state }

export function useStore() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => state)
}

function readHash() { return window.location.hash.replace(/^#/, '') || '/opportunities' }

// The pages visited in this tab, so the Back button can go back inside Certis (and never off the site).
let trail = typeof window !== 'undefined' ? [readHash()] : []
const trailL = new Set()
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    const h = readHash()
    if (h === trail[trail.length - 1]) return
    if (h === trail[trail.length - 2]) trail = trail.slice(0, -1)
    else trail = [...trail, h].slice(-50)
    trailL.forEach((l) => l())
  })
}
export const useTrail = () => useSyncExternalStore((l) => { trailL.add(l); return () => trailL.delete(l) }, () => trail)

export function useRoute() {
  const [route, setRoute] = useState(readHash)
  useEffect(() => {
    const on = () => setRoute(readHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export function go(path) { window.location.hash = path }

export function useClickOutside(onOutside) {
  const ref = useRef(null)
  useEffect(() => {
    const on = (e) => { if (ref.current && !ref.current.contains(e.target)) onOutside() }
    const key = (e) => { if (e.key === 'Escape') onOutside() }
    document.addEventListener('mousedown', on)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', on); document.removeEventListener('keydown', key) }
  }, [onOutside])
  return ref
}

// Toasts
const toastListeners = new Set()
let toasts = []
// action: optional { label, onClick } shown as a button in the toast (for Undo, Open, Review).
export function toast(text, action) {
  const t = { id: Math.random().toString(36).slice(2), text, action }
  toasts = [...toasts, t]
  toastListeners.forEach((l) => l())
  setTimeout(() => dismissToast(t.id), action ? 5000 : 2600)
}
export function dismissToast(id) {
  toasts = toasts.filter((x) => x.id !== id)
  toastListeners.forEach((l) => l())
}
export function useToasts() {
  return useSyncExternalStore((l) => { toastListeners.add(l); return () => toastListeners.delete(l) }, () => toasts)
}

export function useNow(interval = 30000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), interval); return () => clearInterval(id) }, [interval])
  return now
}

export function useToggle(initial = false) {
  const [on, setOn] = useState(initial)
  const close = useCallback(() => setOn(false), [])
  return [on, setOn, close]
}

// The person side panel: UI-only state, not persisted.
let ui = { personId: null, groupId: null }
const uiListeners = new Set()
export function openPerson(personId, groupId = null) {
  ui = { personId, groupId }
  uiListeners.forEach((l) => l())
}
export function closePerson() { openPerson(null) }
export function useUI() {
  return useSyncExternalStore((l) => { uiListeners.add(l); return () => uiListeners.delete(l) }, () => ui)
}
