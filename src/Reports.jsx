// Dashboards reports: the leaderboard, sources, and forecast and outcomes (sales cycles is in Cycles.jsx).
// The history is synthetic sample data, with deals in Certis joined live.
import { useMemo, useState, useSyncExternalStore } from 'react'
import { toast, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { Modal } from './Accounts.jsx'
import { FilterRow, ReportFrame, StatCards } from './ReportFrame.jsx'
import { formatINR } from './lib/store.js'
import { DOMAINS, DOMAIN_LABEL } from './lib/cycles.js'
import {
  DEFAULT_FILTERS, METRICS, PERIODS, REPS, REP, SIZES, SIZE_LABEL, SOURCES, SOURCE_LABEL, STAGE_PROB, TEAMS,
  allLeads, biggestDrop, closureRows, filterLeads, forecast, funnel, leaderboard, lossReasons, lostAtStage,
  median, monthlyCounts, quarterlyWinRate, sourceHeadline, sourceRows, toCSV, winHeat, winRate,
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

function FiltersBar({ show = ['period', 'source', 'domain', 'team', 'rep', 'size'], periodLabel = 'Came in', periods = PERIODS, children }) {
  const f = useFilters()
  const reps = REPS.filter((r) => f.team === 'all' || r.team === f.team)
  const extra = [
    show.includes('source') && { key: 'source', label: 'Source', value: f.source, all: 'all', options: [['all', 'All sources'], ...SOURCES.map((x) => [x.key, x.label]), ['unknown', 'Not recorded']], onChange: (v) => setFilters({ source: v }) },
    show.includes('domain') && { key: 'domain', label: 'Industry', value: f.domain, all: 'all', options: [['all', 'All industries'], ...DOMAINS.map((d) => [d.key, d.label])], onChange: (v) => setFilters({ domain: v }) },
    show.includes('size') && { key: 'size', label: 'Company size', value: f.size, all: 'all', options: [['all', 'All sizes'], ...SIZES.map((x) => [x.key, x.label])], onChange: (v) => setFilters({ size: v }) },
    show.includes('team') && { key: 'team', label: 'Team', value: f.team, all: 'all', options: [['all', 'All teams'], ...TEAMS.map((t) => [t, t])], onChange: (v) => setFilters({ team: v, rep: 'all' }) },
    show.includes('rep') && { key: 'rep', label: 'Salesperson', value: f.rep, all: 'all', options: [['all', 'Everyone'], ...reps.map((r) => [r.id, `${r.name}${r.you ? ' (you)' : ''}`])], onChange: (v) => setFilters({ rep: v }) },
  ].filter(Boolean)
  const period = show.includes('period') ? { label: periodLabel, value: f.period, options: periods.map((x) => [x.key, `${periodLabel}: ${x.label.toLowerCase()}`]), onChange: (v) => setFilters({ period: v }) } : null
  return <FilterRow period={period} extra={extra} onClear={() => setFilters({ ...DEFAULT_FILTERS, period: f.period })}>{children}</FilterRow>
}

function Page({ active, title, sub, actions, filters, children }) {
  return <ReportFrame active={active} title={title} sub={sub} actions={actions} filters={filters}>{children}</ReportFrame>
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

const Kpis = StatCards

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
export function SourcesPage() {
  const { leads, now } = useLeads()
  const f = useFilters()
  const [drill, setDrill] = useState(null)
  const created = filterLeads(leads, f, now)
  const rows = sourceRows(created, f, now)
  const { th, apply } = useSort('leads')
  const won = created.filter((l) => l.outcome === 'won')
  const revenue = won.reduce((a, l) => a + l.value, 0)
  // Closures for the same leads: what the leads that came in during the period went on to win.
  const cl = closureRows(created, created)
  const heat = winHeat(filterLeads(leads, { ...f, domain: 'all' }, now))
  const maxShare = Math.max(0.01, ...cl.map((r) => Math.max(r.leadShare, r.revenueShare)))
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
    <Page active="sources" title="Sources" sub={sourceHeadline(rows)} filters={<FiltersBar />} actions={<button className="btn btn-sm" onClick={exportRows} disabled={!created.length}><Icon name="upload" size={12} /> Export CSV</button>}>
      <div className="rp-page">
          <Kpis items={[
            ['Leads', created.length, `${pct(created.filter((l) => l.outcome !== 'disqualified' && l.outcome !== 'new').length / Math.max(1, created.filter((l) => l.outcome !== 'new').length))} qualified`],
            ['Won', won.length, `${pct(winRate(created))} of closed deals`],
            ['Revenue won', lakh(revenue), won.length ? `Average deal ${lakh(Math.round(revenue / won.length))}` : undefined],
            ['Cost per lead', created.length && spend ? formatINR(Math.round(spend / created.length)) : '—', `First reply in ${hrs(median(created.map((l) => l.firstResponseHrs)))} (median)`],
          ]} />
        {created.length ? (
          <>
            <Panel id="rp-src-chart" title="Leads by source" sub="What happened to them. Select a source to see its leads, or switch to Table for every figure." table={table}>
              <Legend items={[['Won', S1], ['In progress', S2], ['Lost or not qualified', S3]]} />
              <HBars rows={chartRows} onSelect={(r) => setDrill(rows.find((x) => x.key === r.key))} />
            </Panel>
            <Panel id="rp-cl-share" title="Share of leads and of revenue" sub="A longer revenue bar means bigger or more winnable deals.">
              <Legend items={[['Share of leads', S1], ['Share of revenue won', S2]]} />
              <div className="rp-pairs">
                {[...cl].sort((a, b) => b.revenueShare - a.revenueShare).map((r) => (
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
          </>
        ) : <Empty />}
        <p className="muted rp-note">Leads are counted by the date they came in; won, revenue and win rate are for those same leads, whenever they closed. {SAMPLE_NOTE} Revenue per ₹1 is revenue won divided by channel cost. Win rate is deals won out of deals won or lost. Sources with fewer than 8 closed deals are marked; treat their rates with care.</p>
      </div>
      {drill && <LeadsModal title={`${drill.label}: leads`} leads={created.filter((l) => l.source === drill.key)} onClose={() => setDrill(null)} />}
    </Page>
  )
}

function Empty() {
  return <div className="empty-block"><Icon name="filter" size={22} /><strong>No leads match these filters</strong><button className="btn btn-sm" onClick={() => setFilters(null)}>Clear all filters</button></div>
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
    <Page active="leaderboard" title="Leaderboard"
      sub={top?.value == null ? `No ${m.label.toLowerCase()} recorded in the ${label}` : metric === 'response' ? `${top.rep.name} replies to new leads fastest (median ${fmt(top.value)}) in the ${label}` : `${top.rep.name} leads on ${m.label.toLowerCase()} in the ${label} (${fmt(top.value)})`}
      filters={<FiltersBar show={['period', 'team']} periodLabel="Period" periods={LB_PERIODS}>
        <label className="chip chip-select"><Icon name="sliders" size={12} /><select aria-label="Rank by" value={metric} onChange={(e) => setMetric(e.target.value)}>{METRICS.map((x) => <option key={x.key} value={x.key}>Rank by {x.label.toLowerCase()}</option>)}</select></label>
      </FiltersBar>}>
      <div className="rp-page">
        {ranked.length > 0 && <Kpis items={ranked.slice(0, 3).map((r, i) => [`${['1st', '2nd', '3rd'][i]} · ${m.label}`, fmt(r.value), `${r.rep.name}${r.rep.you ? ' (you)' : ''} · ${r.rep.team}`])} />}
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
        <p className="muted rp-note">Arrows compare with the {label.replace('last ', 'previous ')}. {me && me.rank ? `You are number ${me.rank} of ${rows.length}. ` : ''}Sample team (synthetic); your own deals in Certis count for you. One measure never tells the whole story: someone with fewer, larger deals can rank low on deals won and high on revenue. Small numbers swing a lot over short periods.</p>
      </div>
    </Page>
  )
}

// ---------- 4. forecast and outcomes ----------
export function ForecastPage() {
  const { leads, now } = useLeads()
  const f = useFilters()
  const created = filterLeads(leads, f, now)
  const rows = funnel(created)
  const drop = biggestDrop(rows)
  const closed = filterLeads(leads, f, now, 'closed')
  const reasons = lossReasons(closed)
  const stages = lostAtStage(closed)
  const lost = closed.filter((l) => l.outcome === 'lost')
  const won = closed.filter((l) => l.outcome === 'won')
  const quarters = quarterlyWinRate(filterLeads(leads, { ...f, period: 'all' }, now, 'closed'), now, 6)
  const [which, setWhich] = useState(() => (forecast(leads, f, now).daysLeft < 21 ? 'next' : 'this'))
  const fc = forecast(leads, f, now, which)
  const fmax = Math.max(fc.target, fc.best, 1)
  const likelyPct = fc.target ? fc.likely / fc.target : null
  const top = reasons[0]
  const sub = [`${lakh(fc.likely)} likely ${which === 'this' ? 'this' : 'next'} quarter (${pct(likelyPct)} of target)`, top?.n ? `top loss reason: ${top.reason.toLowerCase()}` : null].filter(Boolean).join(' · ')
  return (
    <Page active="forecast" title="Forecast and outcomes" sub={sub} filters={<FiltersBar />}>
      <div className="rp-page">
        <Kpis items={[
          [which === 'this' ? 'Likely this quarter' : 'Likely next quarter', lakh(fc.likely), `${pct(likelyPct)} of target`],
          ['Win rate', pct(winRate(closed)), 'Deals won out of won or lost'],
          ['Deals won', won.length, `${lost.length} lost`],
          ['Value lost', lakh(lost.reduce((a, l) => a + l.value, 0)), `Across ${plural(lost.length, 'lost deal')}`],
        ]} />
        <Panel id="rp-forecast" title={`Forecast: ${fc.quarter.label}`} sub={`${fc.quarter.start > now ? `Starts in ${plural(Math.ceil((fc.quarter.start - now) / (24 * 3600 * 1000)), 'day')}` : `${plural(fc.daysLeft, 'day')} left`}. Open deals are weighted by their stage: ${Object.entries(STAGE_PROB).map(([st, p]) => `${st} ${pct(p)}`).join(', ')}.`} actions={
          <div className="seg" role="radiogroup" aria-label="Quarter">
            <button role="radio" aria-checked={which === 'this'} className={which === 'this' ? 'on' : ''} onClick={() => setWhich('this')}>This quarter</button>
            <button role="radio" aria-checked={which === 'next'} className={which === 'next' ? 'on' : ''} onClick={() => setWhich('next')}>Next quarter</button>
          </div>
        }>
          <p className="rp-fc-line">Target <strong>{lakh(fc.target)}</strong> · won so far <strong>{lakh(fc.won)}</strong> · likely <strong>{lakh(fc.likely)}</strong> (best case {lakh(fc.best)}) · {fc.gap > 0 ? 'short of target by' : 'ahead of target by'} <strong>{lakh(Math.abs(fc.gap))}</strong></p>
          <Legend items={[['Won', S1], ['Weighted open pipeline', S2], ['Target', '#191919']]} />
          <HBars max={fmax} rows={[{ key: 'fc', label: 'This forecast', text: `${pct(likelyPct)} of target`, marker: fc.target, segments: [{ label: 'Won', value: fc.won, color: S1, fmt: lakh }, { label: 'Weighted open pipeline', value: fc.weighted, color: S2, fmt: lakh }] }]} />
          <div className="table-wrap rp-gap"><table className="cy-table"><thead><tr><th>Stage now</th><th>Open deals</th><th>Value</th><th>Chance to win</th><th>Weighted</th></tr></thead>
            <tbody>{fc.byStage.map((st) => <tr key={st.stage}><td>{st.stage}</td><td>{st.n}</td><td>{lakh(st.value)}</td><td>{pct(STAGE_PROB[st.stage])}</td><td>{lakh(st.weighted)}</td></tr>)}</tbody></table></div>
          <p className="muted rp-note rp-fc-velocity">Sales velocity: <strong>{lakh(fc.velocity.perDay)} a day</strong> = {fc.velocity.openDeals} open deals × {pct(fc.velocity.winRate)} win rate × {lakh(fc.velocity.avgDeal)} average deal ÷ {Math.round(fc.velocity.cycle)} days to close.</p>
        </Panel>
        {created.length ? (
          <Panel id="rp-funnel" title="Funnel" sub={drop ? `Leads that came in during the period, by the furthest step they reached. The biggest drop is from ${rows[rows.indexOf(drop) - 1].label} to ${drop.label}: only ${pct(drop.step)} move on.` : 'Leads that came in during the period, by the furthest step they reached.'} table={
            <table className="cy-table"><thead><tr><th>Step</th><th>Leads</th><th>From the step before</th><th>From all leads</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.label}><td>{r.label}</td><td>{r.n}</td><td>{pct(r.step)}</td><td>{pct(r.overall)}</td></tr>)}</tbody></table>
          }>
            <HBars rows={rows.map((r) => ({ key: r.label, label: r.label, text: `${r.n}${r.step != null ? ` · ${pct(r.step)} of the step before` : ''}`, segments: [{ label: 'Leads', value: r.n, color: S1 }] }))} />
          </Panel>
        ) : <Empty />}
        {lost.length > 0 && (
          <div className="rp-two">
            <Panel id="rp-reasons" title="Why deals were lost" table={<table className="cy-table"><thead><tr><th>Reason</th><th>Deals</th><th>Share</th><th>Value</th><th>Usual stage</th></tr></thead><tbody>{reasons.map((r) => <tr key={r.reason}><td>{r.reason}</td><td>{r.n}</td><td>{pct(r.share)}</td><td>{lakh(r.value)}</td><td>{r.stage || '—'}</td></tr>)}</tbody></table>}>
              <HBars rows={reasons.map((r) => ({ key: r.reason, label: r.reason, text: `${r.n} · ${pct(r.share)}`, segments: [{ label: 'Deals lost', value: r.n, color: S1 }] }))} />
            </Panel>
            <Panel id="rp-stages" title="Where deals were lost" table={<table className="cy-table"><thead><tr><th>Stage</th><th>Deals lost</th></tr></thead><tbody>{stages.map((st) => <tr key={st.stage}><td>{st.stage}</td><td>{st.n}</td></tr>)}</tbody></table>}>
              <HBars rows={stages.map((st) => ({ key: st.stage, label: st.stage, text: String(st.n), segments: [{ label: 'Deals lost', value: st.n, color: S1 }] }))} />
            </Panel>
          </div>
        )}
        <Panel id="rp-wr-q" title="Win rate by quarter" sub="With your filters except the date range. The current quarter is still running (*).">
          <Columns label="Win rate by quarter" fmt={pct} items={quarters.map((q) => ({ label: q.label.replace(' to ', '–'), v: q.rate, partial: q.partial, detail: <><strong>{q.label}</strong>: {q.won} won of {q.decided} closed</> }))} />
        </Panel>
        <p className="muted rp-note">The funnel counts leads by the date they came in. Win rate, won, lost and the loss reasons count deals by the date they closed; leads that never qualified are left out. {SAMPLE_NOTE} See Sales cycles for how long each industry takes to close.</p>
      </div>
    </Page>
  )
}

// ---------- key reports, on the Dashboards overview ----------

export function KeyReports() {
  const { leads, now } = useLeads()
  const f = DEFAULT_FILTERS
  const created = filterLeads(leads, f, now)
  const src = sourceRows(created, f, now)
  const best = [...src].filter((r) => !r.thin && r.winRate != null).sort((a, b) => b.winRate - a.winRate)[0]
  const lb = leaderboard(leads, { period: '365', metric: 'revenue' }, now)
  const me = lb.find((r) => r.rep.you)
  const fc = forecast(leads, DEFAULT_FILTERS, now)
  const cards = [
    ['/dashboards', 'Leaderboard', 'The sales team ranked by revenue, deals, win rate, target and response time.', me?.rank ? `You are number ${me.rank} of ${lb.length}` : `${lb.length} people`],
    ['/dashboards/sources', 'Sources', 'Where leads come from, what they go on to win, and what each channel costs.', best ? `${best.label}: ${pct(best.winRate)} win rate` : `${created.length} leads`],
    ['/dashboards/forecast', 'Forecast and outcomes', 'The quarter’s forecast, where leads drop off, and why deals are won or lost.', `${pct(fc.target ? fc.likely / fc.target : null)} of this quarter’s target likely`],
    ['/dashboards/cycles', 'Sales cycles', 'How long deals take to close in each industry, and which open deals are running long.', '8 industries'],
  ]
  return (
    <section className="panel rp-list" aria-labelledby="rp-list-h">
      <div className="rp-list-head"><h2 id="rp-list-h" className="h-sm">Reports</h2><span className="muted fine-inline">Figures for the last 12 months. Open a report to filter it.</span></div>
      <ul>
        {cards.map(([to, title, what, fig]) => (
          <li key={to}><a href={`#${to}`} className="rp-row"><span className="rp-row-text"><strong>{title}</strong><span className="muted">{what}</span></span><span className="rp-row-fig">{fig}</span><Icon name="chevron" size={14} /></a></li>
        ))}
      </ul>
    </section>
  )
}

export const REPORT_PAGES = { sources: SourcesPage, leaderboard: LeaderboardPage, forecast: ForecastPage }
// Old report links, sent to the tab that holds them now.
export const REPORT_MOVED = { closures: '/dashboards/sources', funnel: '/dashboards/forecast', winloss: '/dashboards/forecast', 'sales-cost': '/dashboards' }
