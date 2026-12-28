// Phones and tablets (900px wide or less) get a top bar and a slide-out menu instead of the
// fixed sidebar. The menu's open state lives here so the guided tour can open it too.
import { useSyncExternalStore } from 'react'

export const NARROW_QUERY = '(max-width: 900px)'
const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(NARROW_QUERY) : null
export const isNarrow = () => !!mq?.matches
export const useNarrow = () => useSyncExternalStore((l) => { mq?.addEventListener('change', l); return () => mq?.removeEventListener('change', l) }, isNarrow)

const listeners = new Set()
let open = false
export function setDrawer(v) { if (open !== v) { open = v; listeners.forEach((l) => l()) } }
export const useDrawer = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => open)

// Any media query, live: useMedia('(max-width: 860px)').
export function useMedia(query) {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches
  return useSyncExternalStore((l) => { const m = window.matchMedia?.(query); m?.addEventListener('change', l); return () => m?.removeEventListener('change', l) }, get)
}
