// Sales cycles: how long deals take to close in each domain, stage by stage, an estimate for any deal,
// and a check of today's open deals against that history. The history is synthetic sample data.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { HeroArt } from './Flair.jsx'
import { formatINR } from './lib/store.js'
import { CYCLE_STAGES, DOMAINS, DOMAIN_LABEL, SIZE_BANDS, STATUS_TEXT, THIN, allDeals, bandOf, cycleStats, domainOf, estimateClose, filterDeals, headlineOf, openDealsCheck, reliable } from './lib/cycles.js'

// Categorical slots 1-4 of the validated default palette (adjacent-pair CVD ΔE ≥ 11.8). Three sit below
// 3:1 on white, so every bar also has its figures beside it, a legend, hover details and a table view.
const STAGE_COLOR = ['#257de0', '#f47230', '#00b894', '#f2a600']
const STATUS_ICON = { ok: 'check', long: 'clock', stuck: 'stop', unknown: 'help' }
const day = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const pct = (x) => `${Math.round(x * 100)}%`

const DASH_TABS = [
  ['overview', '#/dashboards', 'Overview'], ['sources', '#/dashboards/sources', 'Lead sources'], ['closures', '#/dashboards/closures', 'Closures by source'],
  ['leaderboard', '#/dashboards/leaderboard', 'Leaderboard'], ['funnel', '#/dashboards/funnel', 'Funnel and forecast'], ['winloss', '#/dashboards/winloss', 'Win and loss'],
  ['cycles', '#/dashboards/cycles', 'Sales cycles'], ['sales-cost', '#/dashboards/sales-cost', 'Sales cost'],
]
export function DashTabs({ active }) {
  return (
    <nav className="tabs dash-tabs" aria-label="Dashboard views">
      {DASH_TABS.map(([k, href, label]) => (
        <a key={k} href={href} className={`tab ${active === k ? 'active' : ''}`} aria-current={active === k ? 'page' : undefined}>
          {k === 'sales-cost' && <Icon name="lock" size={11} />}{label}{k === 'sales-cost' && <span className="sr-only"> (private)</span>}
        </a>
      ))}
    </nav>
  )
}

function Legend() {
  return (
    <ul className="cy-legend" aria-label="Stages">
      {CYCLE_STAGES.map((s, i) => <li key={s}><span className="sw" style={{ background: STAGE_COLOR[i] }} /> {s}</li>)}
      <li><span className="sw range" /> Middle half of won deals</li>
    </ul>
  )
}

function CycleChart({ rows, selected, onSelect, race = null }) {
  const [tip, setTip] = useState(null)
  const max = Math.max(30, ...rows.map((r) => r.p75)) * 1.04
  const ticks = []
  const stepDays = max > 180 ? 60 : 30
  for (let t = 0; t <= max; t += stepDays) ticks.push(t)
  const x = (d) => `${(d / max) * 100}%`
  // During a race, each bar grows day by day and finishers get their place.
  const order = [...rows].sort((a, b) => a.median - b.median).map((r) => r.key)
  return (
    <div className={`cy-chart${race != null ? ' racing' : ''}`} onMouseLeave={() => setTip(null)}>
      <div className="cy-rows">
        {rows.map((r, ri) => {
          const done = race != null && race >= r.median
          // Each stage keeps its share of the cycle; the bar ends at the median of whole won deals.
          const sum = r.stage.reduce((n, d) => n + d, 0) || 1
          const k = r.median / sum
          let left = 0
          return (
            <div key={r.key} className={`cy-row ${selected === r.key ? 'on' : ''}${done ? ' done' : ''}`} style={{ '--i': ri }}>
              <button className="cy-name" onClick={() => onSelect(r.key)} aria-pressed={selected === r.key} aria-label={`${r.label}: median ${r.median} days, typical ${r.p25} to ${r.p75} days. Show details`}>
                <span className="truncate">{r.label}</span>
                <span className="muted fine-inline">{r.nWon} won of {r.n}{r.thin ? ' · too few to rely on' : ''}</span>
              </button>
              <div className="cy-track" onClick={() => onSelect(r.key)}>
                {ticks.map((t) => <span key={t} className="cy-grid" style={{ left: x(t) }} />)}
                <div className="cy-bar" style={race != null ? { '--reveal': x(Math.min(race, r.median)) } : undefined}>
                  {r.stage.map((d, i) => {
                    const w = d * k
                    const seg = <span key={i} className="cy-seg" style={{ left: x(left), width: `calc(${x(w)} - 2px)`, background: STAGE_COLOR[i] }}
                      onMouseEnter={() => setTip({ key: r.key, i, at: left + w / 2 })} />
                    left += w
                    return seg
                  })}
                </div>
                <span className="cy-range" style={{ left: x(r.p25), width: x(r.p75 - r.p25) }} />
                <span className="cy-med" style={{ left: x(r.median) }} />
                {tip?.key === r.key && (
                  <span className="cy-tip" role="tooltip" style={{ left: x(tip.at) }}>
                    <strong>{CYCLE_STAGES[tip.i]}</strong> median {r.stage[tip.i]} days<br />
                    <span className="muted">middle half {r.stage25[tip.i]} to {r.stage75[tip.i]} days</span>
                  </span>
                )}
              </div>
              <div className="cy-val">{done && <span className="cy-place" aria-hidden="true">{['🥇', '🥈', '🥉'][order.indexOf(r.key)] || `#${order.indexOf(r.key) + 1}`}</span>}<strong>{r.median} days</strong><span className="muted fine-inline">{r.p25} to {r.p75}</span></div>
            </div>
          )
        })}
      </div>
      <div className="cy-axis" aria-hidden="true">
        <span />
        <div className="cy-ticks">{ticks.map((t) => <span key={t} style={{ left: x(t) }}>{t}</span>)}</div>
        <span className="muted fine-inline">days</span>
      </div>
    </div>
  )
}

function CycleTable({ rows }) {
  return (
    <div className="table-wrap">
      <table className="cy-table" aria-label="Sales cycle by domain">
        <thead><tr><th>Domain</th><th>Won / closed</th><th>Win rate</th>{CYCLE_STAGES.map((s) => <th key={s}>{s}</th>)}<th>Median</th><th>Middle half</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}><td>{r.label}</td><td>{r.nWon} / {r.n}</td><td>{pct(r.winRate)}</td>{r.stage.map((d, i) => <td key={i}>{d} d</td>)}<td><strong>{r.median} d</strong></td><td>{r.p25} to {r.p75} d</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DomainDetail({ r, open }) {
  const total = r.stage.reduce((a, b) => a + b, 0) || 1
  const sizes = r.bySize.filter((b) => b.n > 0)
  const maxSize = Math.max(1, ...sizes.map((b) => b.median))
  return (
    <section className="panel cy-detail" aria-label={`${r.label} details`}>
      <h2 className="cy-h">{r.label}: about {r.median} days to close</h2>
      <p className="muted">Most of the time goes to <strong className="ink">{r.longest}</strong>, {r.longestShare}% of a typical won deal.</p>
      <ol className="cy-steps" aria-label={`${r.label} stages`}>
        {r.stage.map((d, i) => (
          <li key={i} className={CYCLE_STAGES[i] === r.longest ? 'long' : ''} style={{ flexGrow: Math.max(d, total * 0.12) }}>
            <span className="sw" style={{ background: STAGE_COLOR[i] }} />
            <span className="cy-step-name">{CYCLE_STAGES[i]}</span>
            <strong>{d} days</strong>
            <span className="muted fine-inline">{r.stage25[i]} to {r.stage75[i]}</span>
          </li>
        ))}
      </ol>
      <div className="cy-facts">
        <div><span className="muted">Win rate</span><strong>{pct(r.winRate)}</strong></div>
        <div><span className="muted">Average won deal</span><strong>{formatINR(r.avgValue)}</strong></div>
        <div><span className="muted">Buying group</span><strong>{r.buyers} people</strong></div>
        <div><span className="muted">Closed deals</span><strong>{r.n}</strong></div>
      </div>
      {sizes.length > 0 && (
        <>
          <h3 className="h-sm">Bigger deals take longer</h3>
          {sizes.map((b) => (
            <div key={b.key} className="bar-row">
              <span className="bar-label">{b.label}</span>
              <span className="bar-track"><span className="bar-fill" style={{ width: `${Math.round((b.median / maxSize) * 100)}%` }} /></span>
              <span className="bar-val">{b.median} days <span className="muted">({b.n} won)</span></span>
            </div>
          ))}
        </>
      )}
      {r.delays.length > 0 && (
        <>
          <h3 className="h-sm">What held these deals up</h3>
          <ul className="cy-delays">{r.delays.slice(0, 3).map((d) => <li key={d.text}>{d.text} <span className="muted">{d.count} deals</span></li>)}</ul>
        </>
      )}
      {open.length > 0 && (
        <>
          <h3 className="h-sm">Your open deals here</h3>
          <ul className="cy-delays">{open.map((o) => <li key={o.accountId}><a href={`#/stories/${o.accountId}`}>{o.account}</a> <span className="muted">day {o.daysOpen}, {o.opp.stage}</span></li>)}</ul>
        </>
      )}
    </section>
  )
}

function Estimator({ deals, open, now }) {
  const [f, setF] = useState({ opp: '', domain: 'pharma', band: 'mid', stage: 'Proposal', days: 10 })
  const set = (p) => setF((x) => ({ ...x, ...p }))
  const est = estimateClose(deals, { domain: f.domain, band: f.band, stage: f.stage, daysInStage: Math.max(0, Number(f.days) || 0), now })
  const pick = (accountId) => {
    const o = open.find((x) => x.accountId === accountId)
    if (!o) return set({ opp: '' })
    set({ opp: accountId, domain: o.domain || f.domain, band: bandOf(o.opp.value), stage: o.opp.stage, days: o.daysInStage })
  }
  return (
    <section className="panel cy-est" aria-label="Close date estimate">
      <h2 className="cy-h">When will this deal close?</h2>
      <div className="cy-form">
        <label>Start from an open deal
          <select id="est-opp" value={f.opp} onChange={(e) => pick(e.target.value)}>
            <option value="">Enter details yourself</option>
            {open.map((o) => <option key={o.accountId} value={o.accountId}>{o.account} ({o.opp.stage})</option>)}
          </select>
        </label>
        <label>Domain
          <select id="est-domain" value={f.domain} onChange={(e) => set({ domain: e.target.value, opp: '' })}>{DOMAINS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}</select>
        </label>
        <label>Deal size
          <select id="est-band" value={f.band} onChange={(e) => set({ band: e.target.value, opp: '' })}>{SIZE_BANDS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}</select>
        </label>
        <label>Current stage
          <select id="est-stage" value={f.stage} onChange={(e) => set({ stage: e.target.value, opp: '' })}>{CYCLE_STAGES.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <label>Days in this stage
          <input id="est-days" type="number" min="0" max="999" inputMode="numeric" value={f.days} onChange={(e) => { const v = e.target.value.replace(/[^0-9]/g, '').slice(0, 3); set({ days: v === '' ? '' : String(Number(v)), opp: '' }) }} />
        </label>
      </div>
      {est ? (
        <div className="cy-answer" aria-live="polite">
          <span className="muted">Likely close</span>
          <strong className="cy-date">{day(est.likely)}</strong>
          <span>Between {day(est.early)} and {day(est.late)}, about {est.p50} more days.</span>
          <span className="muted fine-inline">Based on {est.n} won {DOMAIN_LABEL[f.domain]} deals{est.usedBand === 'all' && f.band !== 'all' ? ' of every size (too few of this size)' : ` sized ${SIZE_BANDS.find((b) => b.key === f.band)?.label}`}.</span>
          {est.overStage && <p className="cy-warn"><Icon name="clock" size={12} /> Already longer in {f.stage} than 3 in 4 won deals ({est.stage75} days). Deals that stall here often need a new reason to move.</p>}
        </div>
      ) : <p className="muted">Not enough won deals in this domain to estimate.</p>}
    </section>
  )
}

function OpenDeals({ open }) {
  if (!open.length) return null
  return (
    <section className="panel" aria-label="Open deals against the typical cycle">
      <h2 className="cy-h">Open deals against the typical cycle</h2>
      <div className="table-wrap">
        <table className="cy-table">
          <thead><tr><th>Deal</th><th>Domain</th><th>Stage</th><th>Days open</th><th>In stage</th><th>Likely close</th><th>Status</th></tr></thead>
          <tbody>
            {open.map((o) => (
              <tr key={o.accountId}>
                <td><a href={`#/stories/${o.accountId}`}>{o.account}</a><div className="muted fine-inline">{o.opp.name} · {formatINR(o.opp.value)}</div></td>
                <td>{o.domain ? DOMAIN_LABEL[o.domain] : '–'}</td>
                <td>{o.opp.stage}</td>
                <td>{o.daysOpen}</td>
                <td>{o.daysInStage}{o.est ? <span className="muted"> / {o.est.stageMedian} typical</span> : null}</td>
                <td>{o.est ? day(o.est.likely) : '–'}</td>
                <td><span className={`cy-status ${o.status}`}><Icon name={STATUS_ICON[o.status]} size={11} /> {STATUS_TEXT[o.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function CyclesPage() {
  const state = useStore()
  const now = useNow()
  const [band, setBand] = useState('all')
  const [months, setMonths] = useState(0)
  const [sort, setSort] = useState('fast')
  const [view, setView] = useState('chart')
  const [selected, setSelected] = useState(null)
  const [race, setRace] = useState(null)
  const raf = useRef(0)
  const deals = useMemo(() => allDeals(state, now), [state, now])
  const shown = filterDeals(deals, { band, months, now })
  const rows = cycleStats(shown).sort((a, b) => (sort === 'win' ? b.winRate - a.winRate : sort === 'slow' ? b.median - a.median : a.median - b.median))
  const open = useMemo(() => openDealsCheck(state, deals, now), [state, deals, now])
  const byMedian = [...reliable(rows)].sort((a, b) => a.median - b.median)
  const totalWon = rows.reduce((n, r) => n + r.nWon, 0), totalClosed = rows.reduce((n, r) => n + r.n, 0)
  const thin = rows.filter((r) => r.thin)
  const fast = byMedian[0], slow = byMedian[byMedian.length - 1]
  const sel = rows.find((r) => r.key === selected) || slow
  const live = shown.filter((d) => !d.sample).length
  const raceEnd = Math.max(30, ...rows.map((r) => r.median))
  const startRace = () => {
    cancelAnimationFrame(raf.current)
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setRace(raceEnd); return }
    const t0 = performance.now(), ms = 4200
    const tick = (t) => { const k = Math.min(1, (t - t0) / ms); setRace(raceEnd * k); if (k < 1) raf.current = requestAnimationFrame(tick) }
    raf.current = requestAnimationFrame(tick)
  }
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  return (
    <div className="page">
      <header className="topbar"><div className="row gap"><Icon name="chart" /> <h1 className="title-sm">Dashboards</h1><DashTabs active="cycles" /></div></header>
      <div className="story-filters" role="search" aria-label="Filter sales cycles">
        <div className="seg" role="radiogroup" aria-label="Deal size" onKeyDown={(e) => {
          const order = ['all', ...SIZE_BANDS.map((b) => b.key)]
          const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
          if (!d) return
          e.preventDefault()
          const next = order[(order.indexOf(band) + d + order.length) % order.length]
          setBand(next)
          e.currentTarget.querySelector(`[data-b="${next}"]`)?.focus()
        }}>
          {[{ key: 'all', label: 'All sizes' }, ...SIZE_BANDS].map((b) => (
            <button key={b.key} data-b={b.key} role="radio" aria-checked={band === b.key} tabIndex={band === b.key ? 0 : -1} className={band === b.key ? 'on' : ''} onClick={() => setBand(b.key)}>{b.label}</button>
          ))}
        </div>
        <select className="inline-select" aria-label="Closed in" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
          <option value={0}>Closed any time</option><option value={12}>Closed in the last 12 months</option><option value={6}>Closed in the last 6 months</option>
        </select>
        <select className="inline-select" aria-label="Sort domains" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="fast">Fastest first</option><option value="slow">Slowest first</option><option value="win">Highest win rate first</option>
        </select>
        <button className="btn btn-sm" aria-pressed={view === 'table'} onClick={() => setView(view === 'table' ? 'chart' : 'table')}><Icon name={view === 'table' ? 'chart' : 'table'} size={12} /> {view === 'table' ? 'Chart view' : 'Table view'}</button>
      </div>
      <div className="pad cy-page">
        {rows.length ? (
          <>
            <section className="cy-hero fl-hero" style={{ '--hc': '#0891b2' }}>
              <HeroArt art="hourglass" />
              <h2 className="cy-title">{headlineOf(rows)}</h2>
              <p className="muted">Median days from first contact to a won deal, by domain. Built from {totalClosed} closed deals{band !== 'all' ? `, ${SIZE_BANDS.find((b) => b.key === band).label}` : ''}{months ? `, closed in the last ${months} months` : ''}.</p>
              <div className="kpis">
                <div className="kpi"><span className="muted">Fastest to close</span><strong>{fast.median} days</strong><span className="fine-inline">{fast.label}</span></div>
                <div className="kpi"><span className="muted">Slowest to close</span><strong>{slow.median} days</strong><span className="fine-inline">{slow.label}</span></div>
                <div className="kpi"><span className="muted">Stage that takes longest</span><strong>{mode(rows.map((r) => r.longest))}</strong><span className="fine-inline">in {rows.filter((r) => r.longest === mode(rows.map((x) => x.longest))).length} of {rows.length} domains</span></div>
                <div className="kpi"><span className="muted">Win rate across domains</span><strong>{pct(totalWon / Math.max(1, totalClosed))}</strong><span className="fine-inline">{totalWon} won of {totalClosed} closed deals</span></div>
              </div>
            </section>
            <section className="panel" aria-label="Sales cycle by domain">
              <div className="row between wrap gap"><h2 className="cy-h">Days to close, stage by stage</h2>
                <div className="row gap wrap"><Legend />{view === 'chart' && race != null && <span className="cy-race-clock" aria-live="off"><span>Day</span> <b>{Math.round(race)}</b></span>}{view === 'chart' && (
                  <button type="button" className="btn btn-sm cy-race-btn" onClick={race != null && race < raceEnd ? () => { cancelAnimationFrame(raf.current); setRace(null) } : startRace}>
                    <Icon name={race != null && race < raceEnd ? 'stop' : 'play'} size={11} /> {race != null && race < raceEnd ? 'Stop the race' : race != null ? 'Race again' : 'Race the industries'}
                  </button>)}</div></div>
              {race != null && race >= raceEnd && <p className="cy-race-done" role="status">{fast.label} closes first, in {fast.median} days. {slow.label} takes {slow.median} days, {(slow.median / Math.max(1, fast.median)).toFixed(1)}× as long. <button type="button" className="link-btn" onClick={() => setRace(null)}>Show the full chart</button></p>}
              {view === 'chart' ? <CycleChart rows={rows} selected={sel.key} onSelect={setSelected} race={race} /> : <CycleTable rows={rows} />}
              {thin.length > 0 && <p className="cy-warn"><Icon name="help" size={12} /> {thin.map((r) => r.label).join(', ')} {thin.length === 1 ? 'has' : 'have'} fewer than {THIN} won deals under these filters, so {thin.length === 1 ? 'its figures are' : 'their figures are'} shown but left out of the headline.</p>}
              <p className="fine">Select a domain to see its detail. Bar length is the median won deal, split by each stage's share of the time. The thin line under it spans the middle half of won deals.</p>
            </section>
            <div className="cy-grid2">
              <DomainDetail r={sel} open={open.filter((o) => o.domain === sel.key)} />
              <Estimator deals={deals} open={open} now={now} />
            </div>
            <OpenDeals open={open} />
          </>
        ) : (
          <div className="empty-block"><Icon name="chart" size={24} /><strong>No closed deals match these filters</strong><button className="btn btn-sm" onClick={() => { setBand('all'); setMonths(0) }}>Show all deals</button></div>
        )}
        <p className="fine">Sample data: the deal history is synthetic, generated for this prototype, and is not an industry benchmark{live ? `. ${live} deal${live === 1 ? '' : 's'} closed in Certis ${live === 1 ? 'is' : 'are'} included` : ''}. Domains come from each account's industry.</p>
      </div>
    </div>
  )
}

function mode(xs) {
  const c = {}
  for (const x of xs) c[x] = (c[x] || 0) + 1
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || '–'
}

// A one-line summary for an open deal, used on its case story.
export function cycleHint(state, accountId, now) {
  const a = state.accounts.find((x) => x.id === accountId)
  const domain = domainOf(a)
  if (!domain) return null
  const deals = allDeals(state, now)
  const o = openDealsCheck(state, deals, now).find((x) => x.accountId === accountId)
  if (!o?.est) return null
  const r = cycleStats(deals.filter((d) => d.domain === domain))[0]
  return { domain: DOMAIN_LABEL[domain], median: r?.median, daysOpen: o.daysOpen, likely: o.est.likely, status: o.status }
}
