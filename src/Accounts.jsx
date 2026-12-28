import { useMemo, useRef, useState } from 'react'
import { dispatch, go, toast, useClickOutside, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { OppsSwitch, PageHero, shortINR } from './Flair.jsx'
import { OppsActions } from './RecordModal.jsx'
import {
  ACCOUNT_COLUMNS, FUNDING_STAGES, HEADCOUNT_BANDS, OPP_COUNT_OPTIONS, REVENUE_BANDS, TIME_OPTIONS,
  filterLabel, parseCSV, relTime, uid, visibleAccounts,
} from './lib/store.js'

const FILTER_FIELDS = [
  { field: 'industry', label: 'Industry', icon: 'tag', kind: 'multi' },
  { field: 'lastInteraction', label: 'Last interaction', icon: 'clock', kind: 'time' },
  { field: 'createdAt', label: 'Created at', icon: 'calendar', kind: 'time' },
  { field: 'revenue', label: 'Revenue', icon: 'rupee', kind: 'multi', options: REVENUE_BANDS },
  { field: 'headcount', label: 'Headcount', icon: 'people', kind: 'multi', options: HEADCOUNT_BANDS },
  { field: 'lastFunding', label: 'Last funding', icon: 'chart', kind: 'multi', options: FUNDING_STAGES },
  { field: 'owner', label: 'Owner', icon: 'person', kind: 'multi' },
  { field: 'opportunityCount', label: 'Opportunity count', icon: 'rings', kind: 'single', options: OPP_COUNT_OPTIONS.map((o) => o.label) },
]
const COL_ICON = { industry: 'tag', lastInteraction: 'clock', revenue: 'rupee', headcount: 'people', lastFunding: 'chart', linkedin: 'at', website: 'globe', owner: 'person' }

function optionsFor(state, def) {
  if (def.options) return def.options
  if (def.field === 'industry') return [...new Set(state.accounts.flatMap((a) => a.industry))].sort()
  if (def.field === 'owner') return [...new Set(state.accounts.map((a) => a.owner))].sort()
  return []
}

export function AccountsView() {
  const state = useStore()
  const now = useNow()
  const { filters, sort, hidden } = state.accountsView
  const rows = visibleAccounts(state, now)
  const [filterOpen, setFilterOpen] = useState(false)
  const [focusField, setFocusField] = useState(null)
  const [displayOpen, setDisplayOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const csvRef = useRef(null)
  const displayRef = useClickOutside(() => setDisplayOpen(false))
  const cols = ACCOUNT_COLUMNS.filter((c) => !hidden.includes(c.key))

  const setFilters = (f) => dispatch({ type: 'setAccountsView', patch: { filters: f } })
  const toggleSort = (key) => dispatch({ type: 'setAccountsView', patch: { sort: { key, dir: sort.key === key && sort.dir === 'desc' ? 'asc' : 'desc' } } })

  const importCSV = async (file) => {
    if (!file) return
    const rowsIn = parseCSV(await file.text())
    const valid = rowsIn.filter((r) => r.name)
    if (!valid.length) { toast('No rows with a "name" column found'); return }
    dispatch({ type: 'importAccounts', rows: valid })
    toast(`Imported ${valid.length} account${valid.length === 1 ? '' : 's'}`)
  }

  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap"><Icon name="rings" /> <h1 className="title-sm">Opportunities</h1> <span className="view-chip">Companies</span></div>
        <OppsActions>
          <input ref={csvRef} type="file" accept=".csv,text/csv" hidden data-testid="csv-input" onChange={(e) => { importCSV(e.target.files[0]); e.target.value = '' }} />
          <button className="btn" onClick={() => csvRef.current.click()}><Icon name="upload" /> Import CSV</button>
          <a className="link-btn sample-csv" href="/sample-accounts.csv" download title="Download a sample accounts file to try Import CSV">Sample CSV</a>
          <button className="btn" onClick={() => setCreating(true)}><Icon name="building" /> Create company</button>
        </OppsActions>
      </header>
      <OppsHero active="companies" />

      <div className="toolbar">
        <div className="row gap wrap">
          {filters.length === 0
            ? <button className="btn btn-ghost" onClick={() => { setFocusField(null); setFilterOpen(true) }} aria-expanded={filterOpen}><Icon name="filter" /> Filter</button>
            : <button className="icon-btn" aria-label="Add filter" onClick={() => { setFocusField(null); setFilterOpen(true) }} aria-expanded={filterOpen}><Icon name="filter" /></button>}
          {filters.map((f) => {
            const def = FILTER_FIELDS.find((d) => d.field === f.field)
            return (
              <span className="filter-chip" key={f.field}>
                <button className="chip-part" onClick={() => { setFocusField(f.field); setFilterOpen(true) }}><Icon name={def.icon} size={12} /> {def.label}</button>
                <span className="chip-part muted">{f.op}</span>
                <button className="chip-part" onClick={() => { setFocusField(f.field); setFilterOpen(true) }}>{filterLabel(f)}</button>
                <button className="chip-part" aria-label={`Remove ${def.label} filter`} onClick={() => setFilters(filters.filter((x) => x.field !== f.field))}><Icon name="x" size={11} /></button>
              </span>
            )
          })}
          {filterOpen && <FilterMenu state={state} filters={filters} setFilters={setFilters} focusField={focusField} onClose={() => setFilterOpen(false)} />}
        </div>
        <div className="rel" ref={displayRef}>
          <button className="btn btn-ghost" onClick={() => setDisplayOpen((d) => !d)} aria-expanded={displayOpen}><Icon name="sliders" /> Display</button>
          {displayOpen && (
            <div className="menu right" role="menu" aria-label="Columns">
              <div className="nav-label">Columns</div>
              {ACCOUNT_COLUMNS.map((c) => (
                <label key={c.key} className="check-row">
                  <input type="checkbox" checked={!hidden.includes(c.key)}
                    onChange={() => dispatch({ type: 'setAccountsView', patch: { hidden: hidden.includes(c.key) ? hidden.filter((h) => h !== c.key) : [...hidden, c.key] } })} />
                  {c.label}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {rows.length === 0 && filters.length > 0 ? (
        <div className="center-empty">
          <p className="muted">No accounts matched the current filters.</p>
          <button className="btn" onClick={() => setFilters([])}><Icon name="x" size={12} /> Clear filters</button>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="grid" aria-label="Accounts">
            <thead>
              <tr>
                <th className="sticky-col"><span className="row gap-sm"><Icon name="building" size={12} /> Account</span></th>
                {cols.map((c) => (
                  <th key={c.key}>
                    <button className="th-btn" onClick={() => toggleSort(c.key)} aria-label={`Sort by ${c.label}`}>
                      <Icon name={COL_ICON[c.key]} size={12} /> {c.label}
                      {sort.key === c.key && <Icon name={sort.dir === 'desc' ? 'arrowDown' : 'arrowUp'} size={12} />}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} onClick={() => go(`/accounts/${a.id}`)} className="clickable">
                  <td className="sticky-col"><a href={`#/accounts/${a.id}`} className="row gap-sm acc-name" onClick={(e) => e.stopPropagation()}><span className="logo-dot">{a.name[0]}</span>{a.name}</a></td>
                  {cols.map((c) => <td key={c.key}><Cell a={a} k={c.key} now={now} /></td>)}
                </tr>
              ))}
              <tr className="foot"><td className="sticky-col muted">{rows.length} account{rows.length === 1 ? '' : 's'}</td>{cols.map((c) => <td key={c.key} />)}</tr>
            </tbody>
          </table>
        </div>
      )}
      {creating && <CreateAccountModal onClose={() => setCreating(false)} />}
    </div>
  )
}

function Cell({ a, k, now }) {
  const v = a[k]
  if (k === 'industry') return <span className="row gap-sm nowrap">{v.map((t) => <span key={t} className={`tag tag-${t.length % 5}`}>{t}</span>)}</span>
  if (k === 'lastInteraction') return <span className="nowrap">{relTime(v, now)}</span>
  if (!v) return null
  if (k === 'revenue' || k === 'headcount' || k === 'lastFunding') return <span className="pill nowrap">{v}</span>
  if (k === 'owner') return <span className="row gap-sm nowrap"><span className="avatar xs">{v.split(' ').map((p) => p[0]).join('')}</span>{v}</span>
  return <span className="nowrap">{v}</span>
}

function FilterMenu({ state, filters, setFilters, focusField, onClose }) {
  const [q, setQ] = useState('')
  const [active, setActive] = useState(focusField)
  const [subQ, setSubQ] = useState('')
  const ref = useClickOutside(onClose)
  const fields = FILTER_FIELDS.filter((f) => f.label.toLowerCase().includes(q.toLowerCase()))
  const def = FILTER_FIELDS.find((f) => f.field === active)
  const current = filters.find((f) => f.field === active)

  const upsert = (f) => setFilters(filters.some((x) => x.field === f.field) ? filters.map((x) => (x.field === f.field ? f : x)) : [...filters, f])
  const toggleValue = (val) => {
    const values = current?.values || []
    const next = values.includes(val) ? values.filter((v) => v !== val) : [...values, val]
    if (!next.length) setFilters(filters.filter((x) => x.field !== active))
    else upsert({ field: active, op: 'is any of', values: next })
  }
  const opts = def ? optionsFor(state, def).filter((o) => o.toLowerCase().includes(subQ.toLowerCase())) : []

  return (
    <div className="filter-menu" ref={ref}>
      <div className="menu static" role="menu" aria-label="Filter by">
        <input autoFocus placeholder="Search filters..." aria-label="Search filters" value={q} onChange={(e) => setQ(e.target.value)} className="menu-search" />
        {fields.map((f) => (
          <button key={f.field} role="menuitem" className={active === f.field ? 'hover' : ''} aria-haspopup="true" aria-expanded={active === f.field}
            onClick={() => { setActive(f.field); setSubQ('') }} onMouseEnter={() => { if (active !== f.field) { setActive(f.field); setSubQ('') } }}>
            <Icon name={f.icon} /> <span className="grow">{f.label}</span> <Icon name="chevron" size={12} />
          </button>
        ))}
        {!fields.length && <div className="empty-mini muted">No matching filters</div>}
      </div>
      {def && (
        <div className="menu static sub" role="menu" aria-label={`${def.label} options`}>
          {def.kind === 'time' && TIME_OPTIONS.map((t) => (
            <button key={t.label} role="menuitemradio" aria-checked={current?.value === t.label}
              onClick={() => { upsert({ field: def.field, op: 'after', value: t.label }); onClose() }}>{t.label}</button>
          ))}
          {def.kind === 'single' && def.options.map((o) => (
            <button key={o} role="menuitemradio" aria-checked={current?.value === o}
              onClick={() => { upsert({ field: def.field, op: 'is', value: o }); onClose() }}>{o}</button>
          ))}
          {def.kind === 'multi' && (
            <>
              <input placeholder={`Search ${def.label.toLowerCase()}...`} aria-label={`Search ${def.label}`} value={subQ} onChange={(e) => setSubQ(e.target.value)} className="menu-search" />
              <div className="scroll-list">
                {opts.map((o) => (
                  <label key={o} className="check-row">
                    <input type="checkbox" checked={current?.values?.includes(o) || false} onChange={() => toggleValue(o)} /> {o}
                  </label>
                ))}
                {!opts.length && <div className="empty-mini muted">No options</div>}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function CreateAccountModal({ onClose }) {
  const state = useStore()
  const [name, setName] = useState('')
  const matches = useMemo(() => {
    const q = name.trim().toLowerCase()
    return q ? state.accounts.filter((a) => a.name.toLowerCase().includes(q)).slice(0, 3) : []
  }, [name, state.accounts])
  const exact = matches.find((a) => a.name.toLowerCase() === name.trim().toLowerCase())
  const create = () => {
    const v = name.trim()
    if (!v) return
    if (exact) { onClose(); go(`/accounts/${exact.id}`); return }
    const id = uid('acc')
    dispatch({ type: 'createAccount', id, name: v })
    onClose()
    toast(`Created ${v}`)
    go(`/accounts/${id}`)
  }
  return (
    <Modal title="Create account" icon="building" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); create() }}>
        <label className="field-label" htmlFor="new-account-name">Name</label>
        <input id="new-account-name" autoFocus placeholder="Company name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        {name.trim() && (
          <div className="options" role="listbox" aria-label="Account options">
            {matches.map((a) => (
              <button type="button" key={a.id} role="option" aria-selected="false" onClick={() => { onClose(); go(`/accounts/${a.id}`) }}>
                <Icon name="building" size={12} /> Open existing: {a.name}
              </button>
            ))}
            {!exact && (
              <button type="submit" role="option" aria-selected="true"><Icon name="plus" size={12} /> Create '{name.trim()}' manually</button>
            )}
          </div>
        )}
        <div className="modal-foot"><button type="submit" className="btn" disabled={!name.trim()}>{exact ? 'Open' : 'Create'}</button></div>
      </form>
    </Modal>
  )
}

export function Modal({ title, icon, onClose, children }) {
  const ref = useClickOutside(onClose)
  return (
    <div className="overlay">
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="modal-head"><span className="row gap-sm">{icon && <Icon name={icon} />} {title}</span>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
        {children}
      </div>
    </div>
  )
}

// The hero shared by Companies and People: one menu tab, two views.
// The header of the Opportunities tab, shared by its three views (Deals, People, Companies).
export function OppsHero({ active }) {
  const state = useStore()
  const now = useNow()
  const open = state.opportunities.filter((o) => o.stage !== 'Won' && o.stage !== 'Lost')
  const won = state.opportunities.filter((o) => o.stage === 'Won')
  const closed = state.opportunities.filter((o) => o.stage === 'Won' || o.stage === 'Lost').length
  const week = state.interactions.filter((i) => i.at >= now - 7 * 24 * 3600 * 1000).length
  const pipeline = { label: 'Open pipeline', value: open.reduce((n, o) => n + o.value, 0), format: shortINR }
  const view = {
    deals: { art: 'funnel', color: '#059669', title: 'Your deals, from first call to signature', stats: [pipeline, { label: 'Open deals', value: open.length }, { label: 'Won so far', value: won.reduce((n, o) => n + o.value, 0), format: shortINR }, { label: 'Win rate', value: closed ? (won.length / closed) * 100 : 0, format: (n) => `${Math.round(n)}%` }] },
    people: { art: 'people', color: '#7c3aed', title: 'Everyone you sell to, in one list', stats: [{ label: 'People', value: state.contacts.length }, { label: 'Companies', value: state.accounts.length }, pipeline, { label: 'Touchpoints this week', value: week }] },
    companies: { art: 'building', color: '#2563eb', title: 'The companies you sell to', stats: [{ label: 'Companies', value: state.accounts.length }, { label: 'People', value: state.contacts.length }, pipeline, { label: 'Touchpoints this week', value: week }] },
  }[active]
  return (
    <PageHero compact art={view.art} color={view.color} kicker="Opportunities" title={view.title} stats={view.stats}>
      <OppsSwitch active={active} deals={state.opportunities.length} people={state.contacts.length} companies={state.accounts.length} />
    </PageHero>
  )
}
