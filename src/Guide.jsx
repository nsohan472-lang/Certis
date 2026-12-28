import { isNarrow, setDrawer } from './mobile.js'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { go } from './hooks.js'
import { Icon } from './icons.jsx'
import { MascotStill } from './Mascot.jsx'
import { openNavFor } from './Nav.jsx'
import { DAILY_ROUTINE, GUIDE_AREAS, GUIDE_LINK, NAV_HINTS, TOUR_STEPS, hintId } from './lib/guide.js'

// ---------- tour state (shared by the sidebar, the guide page and the tour) ----------
const SEEN_KEY = 'certis-tour-seen'
let tour = { open: false, step: 0, seen: readSeen() }
let opener = null
const subs = new Set()
const emit = () => subs.forEach((f) => f())
function readSeen() { try { return localStorage.getItem(SEEN_KEY) === '1' } catch { return true } }
function markSeen() { try { localStorage.setItem(SEEN_KEY, '1') } catch { /* private mode */ } }

export function startTour(step = 0) {
  opener = document.activeElement
  tour = { ...tour, open: true, step }
  emit()
}
export function closeTour() {
  markSeen()
  tour = { open: false, step: 0, seen: true }
  emit()
  const el = opener
  opener = null
  if (el && document.contains(el)) el.focus()
}
export function dismissTourPrompt() { markSeen(); tour = { ...tour, seen: true }; emit() }
const setStep = (step) => { tour = { ...tour, step }; emit() }
export function useTour() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => tour)
}

// ---------- sidebar hover / focus descriptions ----------
// The tip sits outside the scrolling sidebar (position: fixed) so it is never
// clipped. Screen readers get the same text through aria-describedby.
export function useNavTip() {
  const [tip, setTip] = useState(null)
  const timer = useRef()
  useEffect(() => {
    if (!tip) return
    const hide = () => { clearTimeout(timer.current); setTip(null) }
    const onKey = (e) => { if (e.key === 'Escape') hide() }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', hide)
    window.addEventListener('hashchange', hide)
    window.addEventListener('scroll', hide, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', hide)
      window.removeEventListener('hashchange', hide)
      window.removeEventListener('scroll', hide, true)
    }
  }, [tip])
  useEffect(() => () => clearTimeout(timer.current), [])
  const show = (el, text, delay) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (!el.isConnected) return
      const r = el.getBoundingClientRect()
      const top = Math.min(Math.max(r.top + r.height / 2, 40), window.innerHeight - 40)
      setTip({ text, top, left: r.right + 10 })
    }, delay)
  }
  const hide = () => { clearTimeout(timer.current); setTip(null) }
  const bind = (path) => {
    const text = NAV_HINTS[path]
    if (!text) return {}
    return {
      'aria-describedby': hintId(path),
      onMouseEnter: (e) => show(e.currentTarget, text, 400),
      onMouseLeave: hide,
      onFocus: (e) => { if (e.currentTarget.matches(':focus-visible')) show(e.currentTarget, text, 0) },
      onBlur: hide,
    }
  }
  const node = (
    <>
      <div hidden>{Object.entries(NAV_HINTS).map(([k, v]) => <span key={k} id={hintId(k)}>{v}</span>)}</div>
      {tip && <div className="nav-tip" aria-hidden="true" style={{ top: tip.top, left: tip.left }}>{tip.text}</div>}
    </>
  )
  return { bind, node }
}

// First-visit prompt at the bottom of the sidebar. It never blocks the page.
export function TourPrompt() {
  const { seen, open } = useTour()
  if (seen || open) return null
  return (
    <div className="tour-prompt" role="region" aria-label="Getting started">
      <strong>New to Certis?</strong>
      <span className="muted">Take a two-minute tour of what each area does.</span>
      <div className="row gap">
        <button className="btn btn-primary btn-sm" onClick={() => startTour(0)}>Start the tour</button>
        <button className="btn btn-ghost btn-sm" onClick={dismissTourPrompt}>Not now</button>
      </div>
    </div>
  )
}

// ---------- the guided tour ----------
const PAD = 4
export function Tour() {
  const { open, step } = useTour()
  const [rect, setRect] = useState(null)
  const cardRef = useRef(null)
  const s = TOUR_STEPS[step]
  const n = TOUR_STEPS.length
  const last = step === n - 1

  useEffect(() => {
    if (open && s.route && window.location.hash !== `#${s.route}`) go(s.route)
  }, [open, step]) // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!open) return
    // On phones and tablets the sidebar is a slide-out menu: open it for steps that point into it.
    if (s.route) openNavFor(s.route) // a collapsed menu group opens so its item can be shown
    const inMenu = isNarrow() && !!s.target && !!document.querySelector(s.target)?.closest('.sidebar')
    setDrawer(inMenu)
    const measure = () => {
      const el = s.target ? document.querySelector(s.target) : null
      if (!el || !el.getClientRects().length) { setRect(null); return }
      el.scrollIntoView({ block: 'nearest' })
      const r = el.getBoundingClientRect()
      setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 })
    }
    measure()
    const raf = requestAnimationFrame(measure)
    const t = setTimeout(measure, 150)
    const t2 = inMenu ? setTimeout(measure, 320) : null
    window.addEventListener('resize', measure)
    return () => { cancelAnimationFrame(raf); clearTimeout(t); clearTimeout(t2); window.removeEventListener('resize', measure) }
  }, [open, step]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open) cardRef.current?.querySelector('[data-primary]')?.focus()
  }, [open, step])
  useEffect(() => { if (!open) setDrawer(false) }, [open])

  if (!open) return null
  const next = () => (last ? closeTour() : setStep(step + 1))
  const back = () => step > 0 && setStep(step - 1)
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeTour(); return }
    if (e.key === 'ArrowRight') { e.preventDefault(); next(); return }
    if (e.key === 'ArrowLeft') { e.preventDefault(); back(); return }
    if (e.key === 'Tab') {
      const f = [...cardRef.current.querySelectorAll('button')]
      const i = f.indexOf(document.activeElement)
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus() }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus() }
    }
  }
  const CARD_W = 340
  // Phones and tablets: the card sits along the bottom (or the top, when the highlighted item is low
  // on the screen), full width, so it never covers the item or runs off the screen.
  const narrowStyle = rect && isNarrow()
    ? (rect.top + rect.height / 2 > window.innerHeight / 2 ? { left: 12, right: 12, width: 'auto', top: 12 } : { left: 12, right: 12, width: 'auto', bottom: 12 })
    : null
  const style = narrowStyle || (rect ? {
    left: Math.min(rect.left + rect.width + 14, window.innerWidth - CARD_W - 12),
    top: Math.max(12, Math.min(rect.top - 12, window.innerHeight - 380)),
  } : undefined)

  return (
    <div className="tour-layer" onKeyDown={onKeyDown}>
      {rect
        ? <div className="tour-spot" aria-hidden="true" style={rect} />
        : <div className="tour-dim" aria-hidden="true" />}
      <div ref={cardRef} className={`tour-card ${rect ? '' : 'center'}`} style={style} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-what">
        <div className="tour-top">
          <span className="tour-count">Step {step + 1} of {n}</span>
          <button className="icon-btn tiny" aria-label="Close the tour" onClick={closeTour}><Icon name="x" size={12} /></button>
        </div>
        <h2 id="tour-title" className="tour-title">{s.title}</h2>
        <p id="tour-what" className="tour-what">{s.what}</p>
        <ol className="tour-steps">{s.steps.map((t) => <li key={t}>{t}</li>)}</ol>
        {s.tip && <p className="tour-tip">{s.tip}</p>}
        <div className="tour-dots" aria-hidden="true">{TOUR_STEPS.map((t, i) => <span key={t.id} className={i === step ? 'on' : i < step ? 'done' : ''} />)}</div>
        <div className="tour-foot">
          {step === 0
            ? <button className="btn btn-ghost btn-sm" onClick={closeTour}>Skip the tour</button>
            : <button className="btn btn-sm" onClick={back}>Back</button>}
          <button data-primary className="btn btn-primary btn-sm" onClick={next}>{step === 0 ? 'Start' : last ? 'Finish' : 'Next'}</button>
        </div>
      </div>
      <div className="sr-only" aria-live="polite">Step {step + 1} of {n}: {s.title}</div>
    </div>
  )
}

// ---------- #/guide: the same steps as a page you can read at your own pace ----------
export function GuidePage() {
  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap"><Icon name="help" /> <h1 className="title-sm">How to use Certis</h1></div>
        <button className="btn btn-primary btn-sm" onClick={() => startTour(0)}><Icon name="play" size={12} /> Start the guided tour</button>
      </header>
      <div className="pad guide-page">
        <section className="guide-hero guide-hero-mascot" aria-labelledby="guide-h">
          <MascotStill className="guide-mascot" />
          <div>
            <h2 id="guide-h" className="guide-h">Certis does the busywork. You make the calls.</h2>
            <p className="muted">Ask the assistant in plain words. It reads your records, drafts messages and updates deals. Every message to a customer waits for your approval, and every change is logged. Work through the areas below in order on your first day.</p>
            <p className="muted">Certis, the panda, pops up to cheer when you win a deal, pass a call readiness check or confirm a project team. You can turn it off in Settings.</p>
          </div>
        </section>

        <section aria-labelledby="routine-h">
          <h2 id="routine-h" className="h-sm">A good daily routine</h2>
          <ol className="guide-routine">{DAILY_ROUTINE.map((t) => <li key={t}>{t}</li>)}</ol>
        </section>

        <section aria-labelledby="areas-h">
          <h2 id="areas-h" className="h-sm">Every area, step by step</h2>
          <ol className="guide-areas">
            {GUIDE_AREAS.map((a, i) => {
              const [to, label] = GUIDE_LINK[a.id]
              return (
                <li key={a.id} className="guide-area">
                  <div className="guide-num" aria-hidden="true">{i + 1}</div>
                  <div className="guide-body">
                    <h3 id={`ga-${a.id}`} className="guide-title">{a.title}</h3>
                    <p className="muted">{a.what}</p>
                    <ol className="tour-steps">{a.steps.map((t) => <li key={t}>{t}</li>)}</ol>
                    {a.tip && <p className="tour-tip">{a.tip}</p>}
                    <div className="row gap guide-actions">
                      <a className="btn btn-sm" href={`#${to}`}>{label} <Icon name="arrowRight" size={12} /></a>
                      <button className="btn btn-ghost btn-sm" onClick={() => startTour(TOUR_STEPS.indexOf(a))}>Show me in the tour</button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
        </section>
        <p className="muted fine-print">This is a prototype with synthetic data. Gmail, Slack and WhatsApp are simulated, not connected.</p>
      </div>
    </div>
  )
}
