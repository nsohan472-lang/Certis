// Key reports: lead sources, closures by source, leaderboard, funnel and forecast, win and loss, and the
// private sales-cost report. The history is synthetic sample data, with deals in Certis joined live.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { dispatch, toast, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { HeroArt } from './Flair.jsx'
import { Modal } from './Accounts.jsx'
import { DashTabs } from './Cycles.jsx'
import { formatINR } from './lib/store.js'
import { DOMAINS, DOMAIN_LABEL } from './lib/cycles.js'
import {
  ACCESS_DAYS, COST_SCOPE, DEFAULT_FILTERS, METRICS, PERIODS, PRIVATE_REPORTS, REPS, REP, SIZES, SIZE_LABEL, SOURCES, SOURCE_LABEL, STAGE_PROB, TEAMS,
  accessOf, activeFilterCount, allLeads, biggestDrop, closureHeadline, closureRows, filterLeads, forecast, funnel, leaderboard, lossReasons, lostAtStage,
  median, monthlyCounts, quarterlyCost, quarterlyWinRate, salesCost, sourceHeadline, sourceRows, startOfDay, toCSV, winHeat, winRate,
} from './lib/reports.js'

// Categorical slots 1 to 3 of the validated default palette, in fixed order. Slots 2 and 3 sit below 3:1 on
// white, so every chart also has figures beside the bars, a legend and a table view.
const S1 = '#257de0'; const S2 = '#f47230'; const S3 = '#00b894'
// Sequential blue ramp (steps 100 to 700) for the heatmap.
const SEQ = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e']
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`)
const pct1 = (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`)
const lakh = (n) => (n == null ? '—' : n >= 10000000 ? `₹${(n / 10000000).toFixed(2)} Cr` : n >= 100000 ? `₹${(n / 100000).toFixed(1)} L` : formatINR(n))
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const hrs = (h) => (h == null ? '—' : h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(h < 10 ? 1 : 0)} h`)
const fmtDay = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const OUTCOME = { won: 'Won', lost: 'Lost', open: 'In progress', new: 'New', disqualified: 'Not qualified' }

// ---------- shared filters (kept while moving between reports) ----------
let filters = { ...DEFAULT_FILTERS }
const fl = new Set()
const setFilters = (patch) => { filters = patch === null ? { ...DEFAULT_FILTERS } : { ...filters, ...patch }; fl.forEach((l) => l()) }
function useFilters() { return useSyncExternalStore((l) => { fl.add(l); return () => fl.delete(l) }, () => filters) }

function useLeads() {
  const state = useStore()
  const now = useNow()
  const minute = Math.floor(now / 60000)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return { leads: useMemo(() => allLeads(state, now), [state, minute]), now, state }
}

function FiltersBar({ show = ['period', 'source', 'domain', 'team', 'rep', 'size'], periodLabel = 'Came in', periods = PERIODS }) {
  const f = useFilters()
  const reps = REPS.filter((r) => f.team === 'all' || r.team === f.team)
  const n = activeFilterCount(f)
  return (
    <div className="story-filters rp-filters" role="search" aria-label="Report filters">
      {show.includes('period') && (
        <label className="rp-f"><span className="muted">{periodLabel}</span>
          <select className="inline-select" value={f.period} onChange={(e) => setFilters({ period: e.target.value })}>{periods.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
        </label>
      )}
      {show.includes('source') && (
        <label className="rp-f"><span className="muted">Source</span>
          <select className="inline-select" value={f.source} onChange={(e) => setFilters({ source: e.target.value })}><option value="all">All sources</option>{SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}<option value="unknown">Not recorded</option></select>
        </label>
      )}
      {show.includes('domain') && (
        <label className="rp-f"><span className="muted">Industry</span>
          <select className="inline-select" value={f.domain} onChange={(e) => setFilters({ domain: e.target.value })}><option value="all">All industries</option>{DOMAINS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}</select>
        </label>
      )}
      {show.includes('size') && (
        <label className="rp-f"><span className="muted">Company size</span>
          <select className="inline-select" value={f.size} onChange={(e) => setFilters({ size: e.target.value })}><option value="all">All sizes</option>{SIZES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        </label>
      )}
      {show.includes('team') && (
        <label className="rp-f"><span className="muted">Team</span>
          <select className="inline-select" value={f.team} onChange={(e) => setFilters({ team: e.target.value, rep: 'all' })}><option value="all">All teams</option>{TEAMS.map((t) => <option key={t} value={t}>{t}</option>)}</select>
        </label>
      )}
      {show.includes('rep') && (
        <label className="rp-f"><span className="muted">Salesperson</span>
          <select className="inline-select" value={f.rep} onChange={(e) => setFilters({ rep: e.target.value })}><option value="all">Everyone</option>{reps.map((r) => <option key={r.id} value={r.id}>{r.name}{r.you ? ' (you)' : ''}</option>)}</select>
        </label>
      )}
      {n > 0 && <button className="btn btn-sm btn-ghost" onClick={() => setFilters({ ...DEFAULT_FILTERS, period: f.period })}>Clear {plural(n, 'filter')}</button>}
    </div>
  )
}

function Page({ active, children, actions }) {
  return (
    <div className="page">
      <header className="topbar"><div className="row gap rp-top"><Icon name="chart" /> <h1 className="title-sm">Dashboards</h1><DashTabs active={active} /></div>{actions}</header>
      {children}
    </div>
  )
}

function Panel({ title, sub, children, table, id, actions }) {
  const [view, setView] = useState('chart')
  return (
    <section className="panel rp-panel" aria-labelledby={`${id}-h`}>
      <div className="row gap rp-panel-head">
        <div className="grow"><h2 id={`${id}-h`} className="h-sm">{title}</h2>{sub && <p className="muted rp-sub">{sub}</p>}</div>
        {actions}
        {table && (
          <div className="seg" role="group" aria-label={`${title}: view`}>
            <button className={view === 'chart' ? 'on' : ''} aria-pressed={view === 'chart'} onClick={() => setView('chart')}>Chart</button>
            <button className={view === 'table' ? 'on' : ''} aria-pressed={view === 'table'} onClick={() => setView('table')}>Table</button>
          </div>
        )}
      </div>
      {view === 'chart' || !table ? children : <div className="table-wrap">{table}</div>}
    </section>
  )
}

function Legend({ items }) {
  return <ul className="cy-legend" aria-label="Legend">{items.map(([label, color]) => <li key={label}><span className="sw" style={{ background: color }} /> {label}</li>)}</ul>
}

function Kpis({ items }) {
  return <div className="kpis rp-kpis">{items.map(([label, value, hint]) => <div key={label} className="kpi"><span className="muted">{label}</span><strong>{value}</strong>{hint && <span className="muted fine-inline">{hint}</span>}</div>)}</div>
}

// Horizontal bars: one row per item, optional stacked segments, figures beside every bar.
function HBars({ rows, max, onSelect, selectLabel = 'Show the leads' }) {
  const [tip, setTip] = useState(null)
  const top = max ?? Math.max(1, ...rows.map((r) => r.segments.reduce((a, s) => a + s.value, 0)))
  return (
    <div className="rp-hbars" onMouseLeave={() => setTip(null)}>
      {rows.map((r) => {
        let left = 0
        return (
          <div key={r.key} className="rp-hrow">
            {onSelect ? <button className="rp-hlabel link-btn" onClick={() => onSelect(r)} aria-label={`${r.label}: ${r.text}. ${selectLabel}`}>{r.label}</button> : <span className="rp-hlabel">{r.label}</span>}
            <div className="rp-htrack" aria-hidden="true">
              {r.segments.map((s, i) => {
                const w = (s.value / top) * 100
                const el = s.value > 0 ? <span key={i} className="rp-hseg" style={{ left: `${left}%`, width: `calc(${w}% - ${r.segments.length > 1 ? 2 : 0}px)`, background: s.color }} onMouseEnter={() => setTip({ key: r.key, at: left + w / 2 })} /> : null
                left += w
                return el
              })}
              {r.marker != null && <span className="rp-marker" style={{ left: `${(r.marker / top) * 100}%` }} />}
              {tip?.key === r.key && (
                <span className="cy-tip" role="tooltip" style={{ left: `${Math.min(80, Math.max(10, tip.at))}%` }}>
                  <strong>{r.label}</strong><br />{r.segments.map((s) => <span key={s.label}>{s.label}: {s.fmt ? s.fmt(s.value) : s.value}<br /></span>)}
                </span>
              )}
            </div>
            <span className="rp-hval">{r.text}</span>
          </div>
        )
      })}
    </div>
  )
}

// Vertical columns over time, one series, with a hover detail.
function Columns({ items, fmt = (v) => v, label = 'Value', color = S1 }) {
  const [tip, setTip] = useState(null)
  const top = Math.max(1e-9, ...items.map((i) => i.v ?? 0))
  return (
    <div className="rp-cols" onMouseLeave={() => setTip(null)} role="img" aria-label={`${label}: ${items.map((i) => `${i.label} ${i.v == null ? 'no data' : fmt(i.v)}`).join(', ')}`}>
      {items.map((it, i) => (
        <div key={it.label} className="rp-col" onMouseEnter={() => setTip(i)}>
          <span className="rp-col-val">{it.v == null ? '—' : fmt(it.v)}</span>
          <span className="rp-col-track"><span className={`rp-col-bar ${it.partial ? 'partial' : ''}`} style={{ height: `${((it.v ?? 0) / top) * 100}%`, background: color }} /></span>
          <span className="rp-col-label">{it.label}{it.partial ? '*' : ''}</span>
          {tip === i && it.detail && <span className="cy-tip rp-col-tip" role="tooltip">{it.detail}</span>}
        </div>
      ))}
    </div>
  )
}

function Spark({ values, label }) {
  const top = Math.max(1, ...values)
  const w = 72; const h = 20
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * w},${h - 2 - (v / top) * (h - 4)}`).join(' ')
  return <svg className="rp-spark" width={w} height={h} role="img" aria-label={label}><polyline points={pts} fill="none" stroke={S1} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /></svg>
}

function useSort(initial, dir = 'desc') {
  const [sort, setSort] = useState({ key: initial, dir })
  const th = (key, label, cls = '') => (
    <th className={cls} aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button className="rp-sort" onClick={() => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))}>{label}{sort.key === key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}</button>
    </th>
  )
  const apply = (rows) => [...rows].sort((a, b) => {
    const x = a[sort.key]; const y = b[sort.key]
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    const c = typeof x === 'string' ? x.localeCompare(y) : x - y
    return sort.dir === 'asc' ? c : -c
  })
  return { th, apply }
}

function download(name, rows) {
  const blob = new Blob([toCSV(rows)], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  toast(`Downloaded ${name}`)
}

function LeadsModal({ title, leads, onClose }) {
  const shown = leads.slice(0, 60)
  return (
    <Modal title={title} icon="table" onClose={onClose}>
      <p className="muted">{plural(leads.length, 'lead')}{leads.length > shown.length ? `, newest ${shown.length} shown` : ''}. Sample leads are synthetic; deals from Certis link to their account.</p>
      <div className="table-wrap rp-modal-table">
        <table className="cy-table">
          <thead><tr><th>Came in</th><th>Lead</th><th>Salesperson</th><th>Industry</th><th>Size</th><th>Value</th><th>Status</th></tr></thead>
          <tbody>{shown.map((l) => (
            <tr key={l.id}>
              <td>{fmtDay(l.createdAt)}</td>
              <td>{l.accountId ? <a href={`#/accounts/${l.accountId}`} onClick={onClose}>{l.name}</a> : <span className="muted">Sample lead {l.id.slice(3)}</span>}</td>
              <td>{REP[l.repId]?.name}</td><td>{DOMAIN_LABEL[l.domain] || '—'}</td><td>{SIZE_LABEL[l.size]}</td><td>{lakh(l.value)}</td>
              <td>{OUTCOME[l.outcome]}{l.lossReason && l.outcome === 'lost' ? <div className="muted fine-inline">{l.lossReason}</div> : null}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="modal-foot"><button className="btn btn-primary" onClick={onClose}>Close</button></div>
    </Modal>
  )
}

const SAMPLE_NOTE = 'Sample history (synthetic) plus the deals in Certis, which join live.'

// ---------- 1. lead sources ----------
export function LeadSourcesPage() {
  const { leads, now } = useLeads()
  const f = useFilters()
  const [drill, setDrill] = useState(null)
  const created = filterLeads(leads, f, now)
  const rows = sourceRows(created, f, now)
  const { th, apply } = useSort('leads')
  const won = created.filter((l) => l.outcome === 'won')
  const spend = rows.reduce((a, r) => a + r.spend, 0)
  const trend = useMemo(() => {
    const base = filterLeads(leads, { ...f, period: 'all' }, now)
    return Object.fromEntries(rows.map((r) => [r.key, monthlyCounts(base.filter((l) => l.source === r.key), now, 12).map((m) => m.n)]))
  }, [leads, f, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const chartRows = [...rows].sort((a, b) => b.leads - a.leads).map((r) => ({
    key: r.key, label: r.label, text: `${r.leads} leads · ${r.thin ? 'few closed' : `${pct(r.winRate)} won`}`,
    segments: [
      { label: 'Won', value: r.won, color: S1 },
      { label: 'In progress', value: r.open, color: S2 },
      { label: 'Lost or not qualified', value: r.lost, color: S3 },
    ],
  }))
  const exportRows = () => download(`lead-sources-${f.period}.csv`, [
    ['Source', 'Leads', 'Share of leads', 'Qualified', 'Qualified rate', 'Won', 'Win rate', 'Revenue won (INR)', 'Average deal (INR)', 'Median days to close', 'Median first reply (hours)', 'Channel cost (INR)', 'Cost per lead (INR)', 'Cost per win (INR)', 'Revenue per rupee spent'],
    ...rows.map((r) => [r.label, r.leads, pct1(r.share), r.qualified, pct1(r.qualRate), r.won, pct1(r.winRate), r.revenue, r.avgDeal ?? '', r.daysToClose ?? '', r.response ?? '', r.spend, r.cpl ?? '', r.cpw ?? '', r.roi == null ? '' : r.roi.toFixed(1)]),
  ])
  const table = (
    <table className="cy-table rp-table">
      <thead><tr>{th('label', 'Source')}{th('leads', 'Leads')}{th('share', 'Share')}{th('qualRate', 'Qualified')}{th('won', 'Won')}{th('winRate', 'Win rate')}{th('revenue', 'Revenue won')}{th('avgDeal', 'Average deal')}{th('daysToClose', 'Days to close')}{th('response', 'First reply')}{th('spend', 'Channel cost')}{th('cpl', 'Cost per lead')}{th('cpw', 'Cost per win')}{th('roi', 'Revenue per ₹1')}<th>Last 12 months</th></tr></thead>
      <tbody>{apply(rows).map((r) => (
        <tr key={r.key}>
          <td><button className="link-btn" onClick={() => setDrill(r)}>{r.label}</button>{r.thin && <div className="muted fine-inline">Few closed deals</div>}</td>
          <td>{r.leads}</td><td>{pct(r.share)}</td><td>{pct(r.qualRate)}</td><td>{r.won}</td><td>{pct(r.winRate)}</td><td>{lakh(r.revenue)}</td><td>{lakh(r.avgDeal)}</td>
          <td>{r.daysToClose == null ? '—' : `${Math.round(r.daysToClose)} days`}</td><td>{hrs(r.response)}</td><td>{r.spend ? lakh(r.spend) : '—'}</td><td>{r.cpl ? formatINR(r.cpl) : '—'}</td><td>{r.cpw ? lakh(r.cpw) : '—'}</td>
          <td>{r.roi == null ? '—' : `₹${r.roi.toFixed(1)}`}</td>
          <td><Spark values={trend[r.key] || []} label={`${r.label}: leads per month over the last 12 months`} /></td>
        </tr>
      ))}</tbody>
    </table>
  )
  return (
    <Page active="sources" actions={<button className="btn btn-sm" onClick={exportRows} disabled={!created.length}><Icon name="upload" size={12} /> Export CSV</button>}>
      <FiltersBar />
      <div className="pad rp-page">
        <section className="cy-hero fl-hero" style={{ '--hc': '#4f46e5' }}>
          <HeroArt art="chart" />
          <h2 className="cy-title">{sourceHeadline(rows)}</h2>
          <p className="muted">Where leads come from, how many qualify and close, how fast, and what each channel costs. Leads are counted by the date they came in. {SAMPLE_NOTE}</p>
          <Kpis items={[
            ['Leads', created.length],
            ['Qualified', pct(created.filter((l) => l.outcome !== 'disqualified' && l.outcome !== 'new').length / Math.max(1, created.filter((l) => l.outcome !== 'new').length))],
            ['Won', won.length, `${pct(winRate(created))} of closed deals`],
            ['Revenue won', lakh(won.reduce((a, l) => a + l.value, 0))],
            ['Cost per lead', created.length && spend ? formatINR(Math.round(spend / created.length)) : '—', 'Channel cost, not salaries'],
            ['First reply', hrs(median(created.map((l) => l.firstResponseHrs))), 'Median time to first contact'],
          ]} />
        </section>
        {created.length ? (
          <>
            <Panel id="rp-src-chart" title="Leads by source, and what happened to them" sub="Select a source to see its leads." table={table}>
              <Legend items={[['Won', S1], ['In progress', S2], ['Lost or not qualified', S3]]} />
              <HBars rows={chartRows} onSelect={(r) => setDrill(rows.find((x) => x.key === r.key))} />
            </Panel>
            <Panel id="rp-src-table" title="Source report" sub="Select a column to sort. Channel cost covers ads, events, tools and referral rewards for the period.">
              <div className="table-wrap">{table}</div>
            </Panel>
          </>
        ) : <Empty />}
        <p className="muted rp-note">Revenue per ₹1 is revenue won divided by channel cost. Win rate is deals won out of deals won or lost. Sources with fewer than 8 closed deals are marked; treat their rates with care.</p>
      </div>
      {drill && <LeadsModal title={`${drill.label}: leads`} leads={created.filter((l) => l.source === drill.key)} onClose={() => setDrill(null)} />}
    </Page>
  )
}

function Empty() {
  return <div className="empty-block"><Icon name="filter" size={22} /><strong>No leads match these filters</strong><button className="btn btn-sm" onClick={() => setFilters(null)}>Clear all filters</button></div>
}

// ---------- 2. closures by source ----------
export function ClosuresPage() {
  const { leads, now } = useLeads()
  const f = useFilters()
  const [drill, setDrill] = useState(null)
  const closed = filterLeads(leads, f, now, 'closed')
  const created = filterLeads(leads, f, now)
  const rows = closureRows(closed, created)
  const won = closed.filter((l) => l.outcome === 'won')
  const revenue = won.reduce((a, l) => a + l.value, 0)
  const { th, apply } = useSort('revenue')
  const base = filterLeads(leads, { ...f, period: 'all' }, now, 'closed').filter((l) => l.outcome === 'won')
  const months = monthlyCounts(base, now, 12, (l) => l.closedAt, (l) => l.value)
  const heat = winHeat(filterLeads(leads, { ...f, domain: 'all' }, now, 'closed'))
  const maxShare = Math.max(0.01, ...rows.map((r) => Math.max(r.leadShare, r.revenueShare)))
  const table = (
    <table className="cy-table rp-table">
      <thead><tr>{th('label', 'Source')}{th('won', 'Deals won')}{th('revenue', 'Revenue won')}{th('revenueShare', 'Share of revenue')}{th('leadShare', 'Share of leads')}{th('winRate', 'Win rate')}{th('avgDeal', 'Average deal')}{th('cycle', 'Days to close')}</tr></thead>
      <tbody>{apply(rows).map((r) => (
        <tr key={r.key}><td><button className="link-btn" onClick={() => setDrill(r)}>{r.label}</button>{r.thin && <div className="muted fine-inline">Few closed deals</div>}</td><td>{r.won}</td><td>{lakh(r.revenue)}</td><td>{pct(r.revenueShare)}</td><td>{pct(r.leadShare)}</td><td>{pct(r.winRate)}</td><td>{lakh(r.avgDeal)}</td><td>{r.cycle == null ? '—' : `${Math.round(r.cycle)} days`}</td></tr>
      ))}</tbody>
    </table>
  )
  const exportRows = () => download(`closures-by-source-${f.period}.csv`, [
    ['Source', 'Deals won', 'Revenue won (INR)', 'Share of revenue', 'Share of leads', 'Win rate', 'Average deal (INR)', 'Median days to close'],
    ...rows.map((r) => [r.label, r.won, r.revenue, pct1(r.revenueShare), pct1(r.leadShare), pct1(r.winRate), r.avgDeal ?? '', r.cycle ?? '']),
  ])
  return (
    <Page active="closures" actions={<button className="btn btn-sm" onClick={exportRows} disabled={!closed.length}><Icon name="upload" size={12} /> Export CSV</button>}>
      <FiltersBar periodLabel="Closed in" />
      <div className="pad rp-page">
        <section className="cy-hero fl-hero" style={{ '--hc': '#4f46e5' }}>
          <HeroArt art="trophy" />
          <h2 className="cy-title">{closureHeadline(rows)}</h2>
          <p className="muted">Deals won, counted by the date they closed, traced back to where each lead came from. {SAMPLE_NOTE}</p>
          <Kpis items={[
            ['Deals won', won.length], ['Revenue won', lakh(revenue)], ['Average deal', won.length ? lakh(Math.round(revenue / won.length)) : '—'],
            ['Win rate', pct(winRate(closed))], ['Days to close', won.length ? `${Math.round(median(won.map((l) => l.cycleDays)))} days` : '—', 'Median, won deals'],
          ]} />
        </section>
        {closed.length ? (
          <>
            <Panel id="rp-cl-share" title="Share of leads compared with share of revenue won" sub="A source whose revenue bar is longer than its lead bar brings bigger or more winnable deals." table={table}>
              <Legend items={[['Share of leads', S1], ['Share of revenue won', S2]]} />
              <div className="rp-pairs">
                {[...rows].sort((a, b) => b.revenueShare - a.revenueShare).map((r) => (
                  <div key={r.key} className="rp-pair">
                    <button className="rp-hlabel link-btn" onClick={() => setDrill(r)} aria-label={`${r.label}: ${pct(r.leadShare)} of leads, ${pct(r.revenueShare)} of revenue won. Show the deals`}>{r.label}</button>
                    <div className="rp-pair-bars" aria-hidden="true">
                      <span className="rp-pair-bar" style={{ width: `${(r.leadShare / maxShare) * 100}%`, background: S1 }} />
                      <span className="rp-pair-bar" style={{ width: `${(r.revenueShare / maxShare) * 100}%`, background: S2 }} />
                    </div>
                    <span className="rp-hval">{pct(r.leadShare)} of leads<br />{pct(r.revenueShare)} of revenue</span>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel id="rp-cl-months" title="Deals won each month" sub="Last 12 months, with your filters except the date range. The current month is still running (*).">
              <Columns label="Deals won each month" items={months.map((m, i) => {
                const by = SOURCES.map((s) => [s.label, m.leads.filter((l) => l.source === s.key).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])
                return { label: m.label, v: m.n, partial: i === months.length - 1, detail: <><strong>{m.label}</strong>: {plural(m.n, 'deal')} won, {lakh(m.value)}<br />{by.slice(0, 3).map(([l, n]) => `${l} ${n}`).join(' · ')}</> }
              })} />
            </Panel>
            <Panel id="rp-cl-heat" title="Win rate by source and industry" sub="Each cell is deals won out of deals won or lost. Darker means a higher win rate. Cells with fewer than 5 closed deals are left grey.">
              <div className="table-wrap">
                <table className="rp-heat">
                  <thead><tr><th scope="col">Source</th>{heat.domains.map((d) => <th key={d} scope="col">{DOMAIN_LABEL[d]}</th>)}</tr></thead>
                  <tbody>{heat.rows.map((r) => (
                    <tr key={r.key}><th scope="row">{r.label}</th>{r.cells.map((c) => {
                      const thin = c.n < 5
                      const step = thin || c.rate == null ? -1 : Math.min(6, Math.floor(c.rate * 10))
                      return <td key={c.domain} className={thin ? 'thin' : ''} style={step >= 0 ? { background: SEQ[step], color: step >= 3 ? '#fff' : '#191919' } : undefined} title={`${r.label}, ${DOMAIN_LABEL[c.domain]}: ${thin ? `${c.n} closed, too few` : `${pct(c.rate)} of ${c.n}`}`}>{thin ? (c.n ? `${c.n} only` : '—') : pct(c.rate)}</td>
                    })}</tr>
                  ))}</tbody>
                </table>
              </div>
              <div className="rp-heat-key" aria-hidden="true"><span>0%</span>{SEQ.map((c) => <span key={c} className="sw" style={{ background: c }} />)}<span>60%+</span></div>
            </Panel>
            <Panel id="rp-cl-recent" title="Latest wins">
              <div className="table-wrap">
                <table className="cy-table">
                  <thead><tr><th>Closed</th><th>Deal</th><th>Source</th><th>Salesperson</th><th>Industry</th><th>Value</th><th>Days to close</th></tr></thead>
                  <tbody>{won.sort((a, b) => b.closedAt - a.closedAt).slice(0, 10).map((l) => (
                    <tr key={l.id}><td>{fmtDay(l.closedAt)}</td><td>{l.accountId ? <a href={`#/accounts/${l.accountId}`}>{l.name}</a> : <span className="muted">Sample deal {l.id.slice(3)}</span>}</td><td>{SOURCE_LABEL[l.source]}</td><td>{REP[l.repId]?.name}</td><td>{DOMAIN_LABEL[l.domain] || '—'}</td><td>{lakh(l.value)}</td><td>{l.cycleDays ?? '—'}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </Panel>
          </>
        ) : <Empty />}
      </div>
      {drill && <LeadsModal title={`${drill.label}: deals closed`} leads={closed.filter((l) => l.source === drill.key)} onClose={() => setDrill(null)} />}
    </Page>
  )
}

// ---------- 3. leaderboard ----------
const LB_PERIODS = PERIODS.filter((p) => p.key !== 'all')
export function LeaderboardPage() {
  const { leads, now } = useLeads()
  const f = useFilters()
  const [metric, setMetric] = useState('revenue')
  const period = f.period === 'all' ? '365' : f.period
  const rows = leaderboard(leads, { period, metric, team: f.team }, now)
  const m = METRICS.find((x) => x.key === metric)
  const fmt = (v) => (v == null ? '—' : metric === 'revenue' ? lakh(v) : metric === 'quota' || metric === 'winRate' ? pct(v) : metric === 'response' ? hrs(v) : String(v))
  const top = rows[0]
  const me = rows.find((r) => r.rep.you)
  const ranked = rows.filter((r) => r.value != null)
  const max = Math.max(1e-9, ...ranked.map((r) => (m.higher ? r.value : 1 / Math.max(0.1, r.value))))
  const teams = TEAMS.filter((t) => f.team === 'all' || t === f.team).map((t) => {
    const rs = rows.filter((r) => r.rep.team === t)
    const rev = rs.reduce((a, r) => a + r.revenue, 0); const target = rs.reduce((a, r) => a + r.target, 0)
    return { t, n: rs.length, rev, won: rs.reduce((a, r) => a + r.won, 0), quota: target ? rev / target : null }
  }).filter((x) => x.n)
  const label = LB_PERIODS.find((p) => p.key === period)?.label.toLowerCase()
  // The other measures, beside the one ranked on.
  const extra = [['revenue', 'Revenue won'], ['won', 'Deals won'], ['winRate', 'Win rate'], ['quota', 'Target reached'], ['response', 'First reply']].filter(([k]) => k !== metric)
  const cell = (r, k) => (k === 'revenue' ? lakh(r.revenue) : k === 'won' ? r.won : k === 'winRate' ? pct(r.winRate) : k === 'response' ? hrs(r.response)
    : <><span className={r.quota != null && r.quota >= 1 ? 'rp-hit' : ''}>{pct(r.quota)}</span>{r.quota != null && r.quota >= 1 && <span className="sr-only"> (target met)</span>}</>)
  return (
    <Page active="leaderboard">
      <FiltersBar show={['period', 'team']} periodLabel="Period" periods={LB_PERIODS} />
      <div className="pad rp-page">
        <section className="cy-hero fl-hero" style={{ '--hc': '#4f46e5' }}>
          <HeroArt art="trophy" />
          <h2 className="cy-title">{top?.value == null ? `No ${m.label.toLowerCase()} recorded in the ${label}` : metric === 'response' ? `${top.rep.name} replies to new leads fastest (median ${fmt(top.value)}) in the ${label}` : `${top.rep.name} leads on ${m.label.toLowerCase()} in the ${label} (${fmt(top.value)})`}</h2>
          <p className="muted">How the sales team is doing, one measure at a time. Arrows compare with the {label.replace('last ', 'previous ')}. {me && me.rank ? `You are number ${me.rank} of ${rows.length}.` : ''} Sample team (synthetic); your own deals in Certis count for you.</p>
          <div className="seg rp-metrics" role="radiogroup" aria-label="Rank by">
            {METRICS.map((x) => <button key={x.key} role="radio" aria-checked={metric === x.key} className={metric === x.key ? 'on' : ''} onClick={() => setMetric(x.key)}>{x.label}</button>)}
          </div>
        </section>
        {ranked.length >= 3 && <Podium rows={ranked.slice(0, 3)} fmt={fmt} metric={m.label} />}
        <Panel id="rp-lb" title={`Ranked by ${m.label.toLowerCase()}`} sub={metric === 'response' ? 'Lower is better: median hours from a lead coming in to the first contact.' : metric === 'quota' ? 'Revenue won against the target for the period (quarterly target, scaled to the period).' : 'Equal values share a rank.'}>
          <div className="table-wrap">
            <table className="cy-table rp-lb">
              <thead><tr><th>Rank</th><th>Salesperson</th><th className="rp-lb-barcol">{m.label}</th>{extra.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
              <tbody>{rows.map((r) => {
                const move = r.rank && r.prevRank ? r.prevRank - r.rank : null
                const w = r.value == null ? 0 : ((m.higher ? r.value : 1 / Math.max(0.1, r.value)) / max) * 100
                return (
                  <tr key={r.rep.id} className={r.rep.you ? 'rp-you' : ''}>
                    <td><strong>{r.rank ?? '—'}</strong> {move ? <span className={`rp-move ${move > 0 ? 'up' : 'down'}`}><span aria-hidden="true">{move > 0 ? '▲' : '▼'}</span>{Math.abs(move)}<span className="sr-only">{move > 0 ? ' places up' : ' places down'}</span></span> : <span className="muted" aria-label="No change">–</span>}</td>
                    <td>{r.rep.name}{r.rep.you && <span className="pill rp-you-pill">You</span>}<div className="muted fine-inline">{r.rep.team} · {r.rep.city} · {r.rep.level}</div></td>
                    <td className="rp-lb-barcol"><span className="rp-lb-bar" aria-hidden="true"><span style={{ width: `${w}%` }} /></span><span className="rp-lb-v">{fmt(r.value)}</span></td>
                    {extra.map(([k]) => <td key={k}>{cell(r, k)}</td>)}
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
        </Panel>
        <Panel id="rp-teams" title="By team">
          <div className="table-wrap"><table className="cy-table"><thead><tr><th>Team</th><th>People</th><th>Revenue won</th><th>Deals won</th><th>Target reached</th></tr></thead>
            <tbody>{teams.map((t) => <tr key={t.t}><td>{t.t}</td><td>{t.n}</td><td>{lakh(t.rev)}</td><td>{t.won}</td><td>{pct(t.quota)}</td></tr>)}</tbody></table></div>
        </Panel>
        <p className="muted rp-note">One measure never tells the whole story: someone with fewer, larger deals can rank low on deals won and high on revenue. Small numbers swing a lot over short periods.</p>
      </div>
    </Page>
  )
}

// The top three on a podium: second, first, third, rising in turn.
function Podium({ rows, fmt, metric }) {
  const order = [rows[1], rows[0], rows[2]]
  const place = [2, 1, 3]
  return (
    <section className="lb-podium" aria-label={`Top three by ${metric.toLowerCase()}`}>
      {order.map((r, i) => {
        const initials = r.rep.name.split(' ').map((p) => p[0]).join('').slice(0, 2)
        return (
          <div key={r.rep.id} className={`lb-step p${place[i]}${r.rep.you ? ' you' : ''}`} style={{ '--i': i }}>
            {place[i] === 1 && <img className="lb-trophy" src="/art/trophy.jpg" alt="" aria-hidden="true" />}
            <span className="lb-ava" aria-hidden="true">{initials}</span>
            <strong className="lb-name">{r.rep.name}{r.rep.you ? ' (you)' : ''}</strong>
            <span className="lb-val">{fmt(r.value)}</span>
            <span className="lb-block" aria-hidden="true"><b>{place[i]}</b></span>
          </div>
        )
      })}
    </section>
  )
}

// ---------- 4. funnel and forecast ----------
export function FunnelPage() {
  const { leads, now } = useLeads()
  const f = useFilters()
  const created = filterLeads(leads, f, now)
  const rows = funnel(created)
  const drop = biggestDrop(rows)
  const [which, setWhich] = useState(() => (forecast(leads, f, now).daysLeft < 21 ? 'next' : 'this'))
  const fc = forecast(leads, f, now, which)
  const fmax = Math.max(fc.target, fc.best, 1)
  return (
    <Page active="funnel">
      <FiltersBar />
      <div className="pad rp-page">
        <section className="cy-hero fl-hero" style={{ '--hc': '#4f46e5' }}>
          <HeroArt art="funnel" />
          <h2 className="cy-title">{drop ? `The biggest drop is from ${rows[rows.indexOf(drop) - 1].label} to ${drop.label}: only ${pct(drop.step)} move on` : 'No leads match these filters'}</h2>
          <p className="muted">How leads move from first contact to a win, and what the open pipeline is likely to bring in. {SAMPLE_NOTE}</p>
        </section>
        {created.length ? (
          <Panel id="rp-funnel" title="Funnel: leads that came in during the period" sub="Each bar counts the leads that reached that step. Deals still in progress count up to the step they are in." table={
            <table className="cy-table"><thead><tr><th>Step</th><th>Leads</th><th>From the step before</th><th>From all leads</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.label}><td>{r.label}</td><td>{r.n}</td><td>{pct(r.step)}</td><td>{pct(r.overall)}</td></tr>)}</tbody></table>
          }>
            <HBars rows={rows.map((r) => ({ key: r.label, label: r.label, text: `${r.n}${r.step != null ? ` · ${pct(r.step)} of the step before` : ''}`, segments: [{ label: 'Leads', value: r.n, color: S1 }] }))} />
          </Panel>
        ) : <Empty />}
        <Panel id="rp-forecast" title={`Forecast: ${fc.quarter.label}`} sub={`${fc.quarter.start > now ? `Starts in ${plural(Math.ceil((fc.quarter.start - now) / (24 * 3600 * 1000)), 'day')}` : `${plural(fc.daysLeft, 'day')} left`}. Open deals are weighted by their stage: ${Object.entries(STAGE_PROB).map(([s, p]) => `${s} ${pct(p)}`).join(', ')}.`} actions={
          <div className="seg" role="radiogroup" aria-label="Quarter">
            <button role="radio" aria-checked={which === 'this'} className={which === 'this' ? 'on' : ''} onClick={() => setWhich('this')}>This quarter</button>
            <button role="radio" aria-checked={which === 'next'} className={which === 'next' ? 'on' : ''} onClick={() => setWhich('next')}>Next quarter</button>
          </div>
        }>
          <Kpis items={[
            ['Target', lakh(fc.target), 'Sum of quarterly targets'], ['Won so far', lakh(fc.won)], ['Likely', lakh(fc.likely), 'Won plus weighted pipeline'],
            ['Best case', lakh(fc.best), 'Won plus every open deal'], [fc.gap > 0 ? 'Short of target' : 'Ahead of target', lakh(Math.abs(fc.gap)), 'Target against likely'],
          ]} />
          <Legend items={[['Won', S1], ['Weighted open pipeline', S2], ['Target', '#191919']]} />
          <HBars max={fmax} rows={[{ key: 'fc', label: 'This forecast', text: `${pct(fc.target ? fc.likely / fc.target : null)} of target`, marker: fc.target, segments: [{ label: 'Won', value: fc.won, color: S1, fmt: lakh }, { label: 'Weighted open pipeline', value: fc.weighted, color: S2, fmt: lakh }] }]} />
          <div className="table-wrap rp-gap"><table className="cy-table"><thead><tr><th>Stage now</th><th>Open deals</th><th>Value</th><th>Chance to win</th><th>Weighted</th></tr></thead>
            <tbody>{fc.byStage.map((s) => <tr key={s.stage}><td>{s.stage}</td><td>{s.n}</td><td>{lakh(s.value)}</td><td>{pct(STAGE_PROB[s.stage])}</td><td>{lakh(s.weighted)}</td></tr>)}</tbody></table></div>
        </Panel>
        <Panel id="rp-velocity" title="Sales velocity" sub="How much revenue the pipeline is producing per day, from the last 12 months of closed deals.">
          <p className="rp-velocity"><strong>{lakh(fc.velocity.perDay)} a day</strong> = {fc.velocity.openDeals} open deals × {pct(fc.velocity.winRate)} win rate × {lakh(fc.velocity.avgDeal)} average deal ÷ {Math.round(fc.velocity.cycle)} days to close</p>
          <p className="muted rp-note">Raise it by adding qualified deals, winning more of them, closing bigger deals or closing them sooner.</p>
        </Panel>
      </div>
    </Page>
  )
}

// ---------- 5. win and loss ----------
export function WinLossPage() {
  const { leads, now } = useLeads()
  const f = useFilters()
  const closed = filterLeads(leads, f, now, 'closed')
  const reasons = lossReasons(closed)
  const stages = lostAtStage(closed)
  const lost = closed.filter((l) => l.outcome === 'lost')
  const won = closed.filter((l) => l.outcome === 'won')
  const quarters = quarterlyWinRate(filterLeads(leads, { ...f, period: 'all' }, now, 'closed'), now, 6)
  const top = reasons[0]
  return (
    <Page active="winloss">
      <FiltersBar periodLabel="Closed in" />
      <div className="pad rp-page">
        <section className="cy-hero fl-hero" style={{ '--hc': '#4f46e5' }}>
          <HeroArt art="chess" />
          <h2 className="cy-title">{top?.n ? `${top.reason} is the top reason deals are lost (${pct(top.share)} of losses)` : 'No lost deals with these filters'}</h2>
          <p className="muted">Why deals are won or lost, and at which stage. Leads that never qualified are left out. {SAMPLE_NOTE}</p>
          <Kpis items={[['Win rate', pct(winRate(closed))], ['Won', won.length], ['Lost', lost.length], ['Value lost', lakh(lost.reduce((a, l) => a + l.value, 0))]]} />
        </section>
        {lost.length ? (
          <div className="rp-two">
            <Panel id="rp-reasons" title="Why deals were lost" table={<table className="cy-table"><thead><tr><th>Reason</th><th>Deals</th><th>Share</th><th>Value</th><th>Usual stage</th></tr></thead><tbody>{reasons.map((r) => <tr key={r.reason}><td>{r.reason}</td><td>{r.n}</td><td>{pct(r.share)}</td><td>{lakh(r.value)}</td><td>{r.stage || '—'}</td></tr>)}</tbody></table>}>
              <HBars rows={reasons.map((r) => ({ key: r.reason, label: r.reason, text: `${r.n} · ${pct(r.share)}`, segments: [{ label: 'Deals lost', value: r.n, color: S1 }] }))} />
            </Panel>
            <Panel id="rp-stages" title="Where deals were lost" table={<table className="cy-table"><thead><tr><th>Stage</th><th>Deals lost</th></tr></thead><tbody>{stages.map((s) => <tr key={s.stage}><td>{s.stage}</td><td>{s.n}</td></tr>)}</tbody></table>}>
              <HBars rows={stages.map((s) => ({ key: s.stage, label: s.stage, text: String(s.n), segments: [{ label: 'Deals lost', value: s.n, color: S1 }] }))} />
            </Panel>
          </div>
        ) : <Empty />}
        <Panel id="rp-wr-q" title="Win rate by quarter" sub="With your filters except the date range. The current quarter is still running (*).">
          <Columns label="Win rate by quarter" fmt={pct} items={quarters.map((q) => ({ label: q.label.replace(' to ', '–'), v: q.rate, partial: q.partial, detail: <><strong>{q.label}</strong>: {q.won} won of {q.decided} closed</> }))} />
        </Panel>
        <p className="muted rp-note">See the Rival playbook for how rivals win deals like these, and Sales cycles for how long each industry takes.</p>
      </div>
    </Page>
  )
}

// ---------- 6. sales cost to closures (private) ----------
const COST_PERIODS = PERIODS.filter((p) => ['180', '365', 'all'].includes(p.key))
export function SalesCostPage() {
  const { leads, now, state } = useLeads()
  const access = accessOf(state, 'salesCost', now)
  const meta = PRIVATE_REPORTS.salesCost
  return (
    <Page active="sales-cost">
      <div className="pad rp-page">
        {access.status === 'granted' ? <SalesCostReport leads={leads} now={now} access={access} meta={meta} /> : <AccessGate access={access} meta={meta} />}
      </div>
    </Page>
  )
}

function AccessGate({ access, meta }) {
  const [reason, setReason] = useState('')
  const [days, setDays] = useState(1)
  const [err, setErr] = useState('')
  const submit = (e) => {
    e.preventDefault()
    if (reason.trim().length < 15) { setErr('Say in a sentence why you need it (at least 15 characters).'); return }
    dispatch({ type: 'requestReportAccess', report: 'salesCost', reason, days })
    toast(`Request sent to ${meta.approver}`)
    setReason(''); setErr('')
  }
  return (
    <section className="cy-hero rp-gate" aria-labelledby="rp-gate-h">
      <div className="rp-lock" aria-hidden="true"><Icon name="lock" size={22} /></div>
      <h2 id="rp-gate-h" className="cy-title">{meta.label} is a private report</h2>
      <p className="muted">It compares what the sales team is paid with the business they close, for {COST_SCOPE.toLowerCase()}. Because it shows individual salaries, it opens only after {meta.approver} approves a request, for a limited time, and every view is logged.</p>
      {access.status === 'requested' ? (
        <div className="rp-req" role="status">
          <p><strong>Request sent</strong> on {fmtDay(access.requestedAt)} for {plural(access.days, 'day')}. Reason: “{access.reason}”. {meta.approver} will review it, and you will see the answer in Notifications.</p>
          <div className="rp-proto">
            <p className="muted"><Icon name="eye" size={11} /> Prototype only: there is no separate approver account here, so you can act as {meta.approver} to try the flow.</p>
            <div className="row gap">
              <button className="btn btn-primary btn-sm" onClick={() => { dispatch({ type: 'decideReportAccess', report: 'salesCost', approve: true }); toast('Access granted') }}>Approve as Finance and HR</button>
              <button className="btn btn-sm" onClick={() => { dispatch({ type: 'decideReportAccess', report: 'salesCost', approve: false }); toast('Request declined') }}>Decline</button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {access.status === 'declined' && <p className="warn" role="status">Your last request was declined by {access.decidedBy} on {fmtDay(access.decidedAt)}. You can ask again with more detail.</p>}
          {access.status === 'expired' && <p className="warn" role="status">Your access ended on {fmtDay(access.expiresAt)}. Ask again if you still need it.</p>}
          <form className="rp-req-form" onSubmit={submit} noValidate>
            <label className="field-label" htmlFor="rp-reason">Why do you need it?</label>
            <textarea id="rp-reason" rows={3} value={reason} onChange={(e) => { setReason(e.target.value); setErr('') }} placeholder="For example: quarterly review of incentive plans for the manufacturing desk" aria-invalid={!!err} aria-describedby={err ? 'rp-reason-err' : undefined} />
            {err && <p id="rp-reason-err" className="error" role="alert">{err}</p>}
            <div className="row gap wrap">
              <span className="muted">For</span>
              <div className="seg" role="radiogroup" aria-label="How long">
                {ACCESS_DAYS.map((d) => <button type="button" key={d} role="radio" aria-checked={days === d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{plural(d, 'day')}</button>)}
              </div>
              <button type="submit" className="btn btn-primary">Request access</button>
            </div>
          </form>
        </>
      )}
    </section>
  )
}

function SalesCostReport({ leads, now, access, meta }) {
  const [period, setPeriod] = useState('365')
  const logged = useRef(false)
  useEffect(() => { if (!logged.current) { logged.current = true; dispatch({ type: 'logReportView', report: 'salesCost' }) } }, [])
  const sc = salesCost(leads, period, now)
  const qs = quarterlyCost(leads, now, 4)
  const { th, apply } = useSort('ratio', 'asc')
  const rows = sc.rows.map((r) => ({ ...r, name: r.rep.name }))
  const until = new Date(access.expiresAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  return (
    <>
      <p className="info-bar rp-private" role="note"><Icon name="lock" size={12} /> Private report. Access granted by {access.decidedBy} until {until}. Every view is logged on the activity log. Salaries are synthetic sample data. <button className="link-btn" onClick={() => { dispatch({ type: 'endReportAccess', report: 'salesCost' }); toast('Access ended') }}>End my access now</button></p>
      <section className="cy-hero fl-hero" style={{ '--hc': '#4f46e5' }}>
          <HeroArt art="chart" />
        <h2 className="cy-title">{sc.ratio == null ? 'No closures in this segment for the period' : `Every ₹1 of sales salary brought in ₹${sc.perRupee.toFixed(1)} of revenue: salary is ${pct1(sc.ratio)} of revenue won`}</h2>
        <p className="muted">Scope: {COST_SCOPE}, under India’s MSME limits revised from 1 April 2025. Salary cost is fixed monthly pay for the period plus incentives on revenue won. People outside the manufacturing desk count only the share of pay that matches their revenue from this segment.</p>
        <div className="row gap"><label className="rp-f"><span className="muted">Closed in</span><select className="inline-select" value={period} onChange={(e) => setPeriod(e.target.value)}>{COST_PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select></label></div>
        <Kpis items={[
          ['Sales salary cost', lakh(sc.cost)], ['Revenue won', lakh(sc.revenue)], ['Salary to revenue', pct1(sc.ratio), 'Lower is better'],
          ['Closures', sc.won], ['Salary cost per closure', lakh(sc.perClosure)], ['Revenue per ₹1 of salary', sc.perRupee == null ? '—' : `₹${sc.perRupee.toFixed(1)}`],
        ]} />
      </section>
      <Panel id="rp-cost-q" title="Salary to revenue by quarter: manufacturing desk" sub="Lower is better. Quarters with few closures swing a lot. The current quarter is still running (*).">
        <Columns label="Salary as a share of revenue by quarter" fmt={pct1} items={qs.map((q) => ({ label: q.label.replace(' to ', '–'), v: q.ratio, partial: q.partial, detail: <><strong>{q.label}</strong>: {lakh(q.cost)} salary, {lakh(q.revenue)} won, {plural(q.won, 'closure')}</> }))} />
      </Panel>
      <Panel id="rp-cost-people" title="By salesperson" sub="Sorted by salary to revenue, lowest first. Select a column to sort.">
        <div className="table-wrap">
          <table className="cy-table rp-table">
            <thead><tr>{th('name', 'Salesperson')}<th>Monthly pay</th>{th('fixed', 'Fixed pay in period')}{th('incentives', 'Incentives')}{th('cost', 'Salary cost')}{th('won', 'Closures')}{th('revenue', 'Revenue won')}{th('perClosure', 'Cost per closure')}{th('ratio', 'Salary to revenue')}</tr></thead>
            <tbody>{apply(rows).map((r) => (
              <tr key={r.rep.id}>
                <td>{r.rep.name}<div className="muted fine-inline">{r.rep.team} · {r.rep.level}{r.share < 1 ? ` · ${pct(r.share)} of pay counted` : ''}</div></td>
                <td>{formatINR(r.rep.monthly)}</td><td>{lakh(r.fixed)}</td><td>{lakh(r.incentives)}</td><td>{lakh(r.cost)}</td><td>{r.won}</td><td>{lakh(r.revenue)}</td><td>{lakh(r.perClosure)}</td>
                <td><span className={sc.medianRatio != null && r.ratio > sc.medianRatio * 1.3 ? 'rp-high' : ''}>{pct1(r.ratio)}</span>{sc.medianRatio != null && r.ratio > sc.medianRatio * 1.3 && <div className="fine-inline rp-high">Well above the team median</div>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Panel>
      <p className="muted rp-note">This report can’t be exported, to keep salaries inside Certis. A high ratio is a question to discuss, not a verdict: new joiners, long cycles and large deals in progress all raise it for a while. Approver: {meta.approver}.</p>
    </>
  )
}

// ---------- key reports, on the Dashboards overview ----------
const CARD_ART = { '/dashboards/sources': 'people', '/dashboards/closures': 'chart', '/dashboards/leaderboard': 'trophy', '/dashboards/funnel': 'funnel', '/dashboards/winloss': 'chess', '/dashboards/cycles': 'hourglass' }

export function KeyReports() {
  const { leads, now, state } = useLeads()
  const f = DEFAULT_FILTERS
  const created = filterLeads(leads, f, now)
  const closed = filterLeads(leads, f, now, 'closed')
  const src = sourceRows(created, f, now)
  const best = [...src].filter((r) => !r.thin && r.winRate != null).sort((a, b) => b.winRate - a.winRate)[0]
  const cl = closureRows(closed, created).sort((a, b) => b.revenue - a.revenue)[0]
  const lb = leaderboard(leads, { period: '365', metric: 'revenue' }, now)
  const me = lb.find((r) => r.rep.you)
  const fc = forecast(leads, DEFAULT_FILTERS, now)
  const reasons = lossReasons(closed)
  const access = accessOf(state, 'salesCost', now)
  const cards = [
    ['/dashboards/sources', 'Lead sources', 'Where leads come from, how they convert and what each channel costs.', best ? `${best.label}: ${pct(best.winRate)} win rate` : `${created.length} leads`],
    ['/dashboards/closures', 'Closures by source', 'Deals won and revenue traced back to each lead source.', cl?.revenue ? `${cl.label}: ${lakh(cl.revenue)} won` : 'No wins yet'],
    ['/dashboards/leaderboard', 'Leaderboard', 'The sales team ranked by revenue, deals, win rate, target and response time.', me?.rank ? `You are number ${me.rank} of ${lb.length}` : `${lb.length} people`],
    ['/dashboards/funnel', 'Funnel and forecast', 'Where leads drop off, the quarter’s forecast against target, and sales velocity.', `${pct(fc.target ? fc.likely / fc.target : null)} of this quarter’s target likely`],
    ['/dashboards/winloss', 'Win and loss', 'Why deals are lost, at which stage, and the win rate by quarter.', reasons[0]?.n ? `Top loss reason: ${reasons[0].reason}` : 'No losses'],
    ['/dashboards/cycles', 'Sales cycles', 'How long deals take to close in each industry, stage by stage.', '8 industries'],
  ]
  return (
    <section className="rp-key" aria-labelledby="rp-key-h">
      <h2 id="rp-key-h" className="h-sm">Key reports</h2>
      <p className="muted rp-sub">Figures for the last 12 months. Open a report to filter it.</p>
      <div className="rp-cards">
        {cards.map(([to, title, what, fig], i) => (
          <a key={to} href={`#${to}`} className="rp-card" style={{ '--i': i }}><img className="rp-card-art" src={`/art/${CARD_ART[to]}.jpg`} alt="" aria-hidden="true" /><strong>{title}</strong><span className="muted">{what}</span><span className="rp-card-fig">{fig} <Icon name="arrowRight" size={12} /></span></a>
        ))}
        <a href="#/dashboards/sales-cost" className="rp-card private" style={{ '--i': 6 }}><img className="rp-card-art" src="/art/clipboard.jpg" alt="" aria-hidden="true" /><strong><Icon name="lock" size={12} /> Sales cost to closures</strong><span className="muted">Sales salary against closures for medium manufacturing companies. Private.</span>
          <span className="rp-card-fig">{access.status === 'granted' ? 'Access open' : access.status === 'requested' ? 'Request waiting for approval' : 'Request access'}</span></a>
      </div>
    </section>
  )
}

export const REPORT_PAGES = { sources: LeadSourcesPage, closures: ClosuresPage, leaderboard: LeaderboardPage, funnel: FunnelPage, winloss: WinLossPage, 'sales-cost': SalesCostPage }
