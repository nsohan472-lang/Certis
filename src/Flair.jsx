// Shared visual pieces: a colourful page hero with a 3D illustration, numbers that count up, the Back
// button every page gets, the Companies / People switch, and a confetti burst for wins.
// All motion stops under reduced motion.
import { useEffect, useState } from 'react'
import { go, useTrail } from './hooks.js'
import { Icon } from './icons.jsx'

export const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// ---------- numbers that count up when they first appear ----------
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString('en-IN'), duration = 900 }) {
  const [v, setV] = useState(() => (reduced() ? value : 0))
  useEffect(() => {
    if (reduced() || !Number.isFinite(value)) { setV(value); return }
    let raf
    const start = performance.now()
    const tick = (t) => {
      const k = Math.min(1, (t - start) / duration)
      setV(value * (1 - Math.pow(1 - k, 3)))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, duration])
  return <span className="count-up">{Number.isFinite(value) ? format(v) : '–'}</span>
}

// ---------- the page hero ----------
// art: one of the sticker names in /public/art; image: a full scene picture for the right side.
// stats: [{ label, value (number), format?, hint?, href? }]
export function PageHero({ art, image, color = '#4f46e5', kicker, title, sub, stats = [], children, compact = false }) {
  return (
    <section className={`page-hero${compact ? ' compact' : ''}${image ? ' with-image' : ''}`} style={{ '--hc': color }}>
      <span className="ph-blob a" aria-hidden="true" /><span className="ph-blob b" aria-hidden="true" />
      {image && <img className="ph-image" src={image} alt="" />}
      <div className="ph-text">
        {kicker && <p className="ph-kicker">{kicker}</p>}
        <h2 className="ph-title">{title}</h2>
        {sub && <p className="ph-sub">{sub}</p>}
        {stats.length > 0 && (
          <div className="ph-stats">
            {stats.map((s, i) => {
              const body = <><span className="ph-stat-v"><CountUp value={s.value} format={s.format} /></span><span className="ph-stat-l">{s.label}</span>{s.hint && <span className="ph-stat-h">{s.hint}</span>}</>
              return s.href
                ? <a key={s.label} href={s.href} className="ph-stat" style={{ '--i': i }}>{body}</a>
                : <div key={s.label} className="ph-stat" style={{ '--i': i }}>{body}</div>
            })}
          </div>
        )}
        {children}
      </div>
      {art && <img className="ph-art" src={`/art/${art}.jpg`} alt="" aria-hidden="true" />}
    </section>
  )
}

// ---------- Back ----------
// Goes back inside Certis when there is somewhere to go back to; otherwise up to the parent page.
export function parentOf(route) {
  const [, section, id, sub] = route.split('/')
  if (!section || section === 'opportunities' && !id) return null
  if (section === 'people') return '/contacts'
  if (section === 'stories' && sub === 'play') return `/stories/${id}`
  if (section === 'outreach' && id === 'festivals' && sub) return '/outreach/festivals'
  if (id) return `/${section}`
  return '/opportunities'
}
export function useBack(route) {
  const trail = useTrail()
  const canBack = trail.length > 1
  const parent = parentOf(route)
  if (route === '/opportunities' || (!canBack && !parent)) return null
  return () => { if (canBack) window.history.back(); else go(parent) }
}
export function BackButton({ onBack }) {
  return (
    <button type="button" className="back-btn" onClick={onBack} aria-label="Go back to the previous page" title="Back">
      <Icon name="arrowLeft" size={14} /><span>Back</span>
    </button>
  )
}

// ---------- Companies / People: one tab, two views ----------
// Deals | People | Companies: the three views of the Opportunities tab.
export function OppsSwitch({ active, deals, people, companies }) {
  return <ViewSwitch label="Opportunities views" active={active} views={[['deals', '#/opportunities', 'rings', 'Deals', deals], ['people', '#/contacts', 'person', 'People', people], ['companies', '#/accounts', 'building', 'Companies', companies]]} />
}

// A row of view links inside a page hero. Each view: [key, href, icon, label, count].
export function ViewSwitch({ label, active, views }) {
  return (
    <nav className="rec-switch" aria-label={label}>
      {views.map(([k, href, ic, label, n]) => (
        <a key={k} href={href} className={active === k ? 'on' : ''} aria-current={active === k ? 'page' : undefined}><Icon name={ic} size={13} /> {label} <span className="rec-n">{n}</span></a>
      ))}
    </nav>
  )
}

// ---------- confetti ----------
const COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#ec4899', '#0ea5e9', '#f97316', '#a855f7', '#22c55e']
export function fireConfetti({ pieces = 170, origin } = {}) {
  if (typeof document === 'undefined' || reduced()) return
  const c = document.createElement('canvas')
  c.className = 'confetti-canvas'
  c.setAttribute('aria-hidden', 'true')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const W = window.innerWidth, H = window.innerHeight
  c.width = W * dpr; c.height = H * dpr
  document.body.appendChild(c)
  const ctx = c.getContext('2d')
  if (!ctx) { c.remove(); return }
  ctx.scale(dpr, dpr)
  // Two cannons from the bottom corners plus a shower from the top, like a stage finale.
  const parts = Array.from({ length: pieces }, (_, i) => {
    const side = i % 3
    const fromTop = side === 2
    const x = origin ? origin.x : fromTop ? Math.random() * W : side === 0 ? -10 : W + 10
    const y = origin ? origin.y : fromTop ? -20 - Math.random() * H * 0.3 : H * 0.75
    const ang = fromTop ? Math.PI / 2 : side === 0 ? -Math.PI / 3 - Math.random() * 0.5 : -Math.PI * 2 / 3 + Math.random() * 0.5
    const sp = fromTop ? 1 + Math.random() * 2 : 9 + Math.random() * 9
    return { x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, color: COLORS[i % COLORS.length], shape: i % 4 === 0 ? 'circle' : 'rect', wob: Math.random() * 10 }
  })
  const start = performance.now()
  const step = (t) => {
    const age = t - start
    ctx.clearRect(0, 0, W, H)
    for (const p of parts) {
      p.vy += 0.22; p.vx *= 0.985; p.vy *= 0.985
      p.x += p.vx + Math.sin((age / 300) + p.wob) * 0.6; p.y += p.vy; p.r += p.vr
      ctx.save()
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, age - 2200) / 900)
      ctx.translate(p.x, p.y); ctx.rotate(p.r)
      ctx.fillStyle = p.color
      if (p.shape === 'circle') { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill() }
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(age / 160 + p.wob)))
      ctx.restore()
    }
    if (age < 3200) requestAnimationFrame(step); else c.remove()
  }
  requestAnimationFrame(step)
}

// ₹ in lakh or crore, short enough for a hero stat.
export const shortINR = (n) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)}L` : `₹${Math.round(n).toLocaleString('en-IN')}`)
export const pctOf = (n) => `${Math.round(n)}%`

// The floating 3D picture used inside an existing headline block (class fl-hero).
export function HeroArt({ art }) {
  return <img className="ph-art fl-art" src={`/art/${art}.jpg`} alt="" aria-hidden="true" />
}

// A progress ring, e.g. articles read.
export function ReadRing({ done, total, label = 'read' }) {
  const p = total ? done / total : 0
  const r = 22, c = 2 * Math.PI * r
  return (
    <div className="read-ring" role="img" aria-label={`${done} of ${total} ${label}`}>
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" stroke="rgba(13,148,136,.15)" strokeWidth="6" />
        <circle className="rr-arc" cx="28" cy="28" r={r} fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} style={{ '--off': c * (1 - p), '--c0': c }} transform="rotate(-90 28 28)" />
      </svg>
      <span aria-hidden="true"><b>{done}</b>/{total}<small>{label}</small></span>
    </div>
  )
}
