// Resourcing: add the client and the project, then the people it needs.
// Employees are synthetic; costs are internal estimates from a day-rate card.
import { useMemo, useState } from 'react'
import { dispatch, go, toast, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { HeroArt } from './Flair.jsx'
import { Modal } from './Accounts.jsx'
import { formatINR, uid } from './lib/store.js'
import { ALLOCATIONS, INDUSTRIES, LEVELS, MARGIN_TARGET, RATE, ROLES, STATUS, planFor, projectSummary, resOf, rowCost, startOfDay, suggestions, teamView } from './lib/resources.js'

const DAY = 24 * 3600 * 1000
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const fmt = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const iso = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const fromIso = (s) => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime() }
const pct = (x) => `${Math.round(x * 100)}%`
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const skillsOf = (s) => s.split(',').map((x) => x.trim()).filter(Boolean)

function StatusPill({ status }) {
  return <span className={`rs-status ${status}`}>{STATUS[status]?.label || status}</span>
}

function Load({ value }) {
  const cls = value > 100 ? 'over' : value >= 75 ? 'busy' : 'ok'
  return (
    <span className={`rs-load ${cls}`}>
      <span className="rs-load-track" aria-hidden="true"><span style={{ width: `${Math.min(100, value)}%` }} /></span>
      <span>{value}%{value > 100 ? ' (over)' : ''}</span>
    </span>
  )
}

// The "Plan resources" shortcut shown on won deals. It opens the deal's project if there is one.
export function PlanResources({ opp, className = 'btn btn-sm' }) {
  const state = useStore()
  if (!opp || opp.stage !== 'Won') return null
  const plan = planFor(state, opp)
  return <a className={`${className} plan-res`} href={plan.href}><Icon name="briefcase" size={12} /> {plan.label}<span className="sr-only"> for {opp.name}</span></a>
}

// ---------- #/resources ----------
export function ResourcesPage() {
  const state = useStore()
  const now = useNow()
  const [tab, setTab] = useState('projects')
  const { projects } = resOf(state)
  const rows = projects.map((p) => ({ p, s: projectSummary(state, p, now), account: state.accounts.find((a) => a.id === p.accountId) }))
    .sort((a, b) => a.p.start - b.p.start)
  const team = teamView(state, now)
  const open = rows.reduce((a, r) => a + r.s.open, 0)
  const over = team.filter((t) => t.over)
  const thin = rows.filter((r) => r.s.margin != null && r.s.margin < MARGIN_TARGET)
  const parts = []
  if (open) parts.push(`${plural(open, 'role')} still to fill`)
  if (over.length) parts.push(`${plural(over.length, 'person', 'people')} booked over 100%`)
  const headline = !projects.length ? 'No projects yet' : parts.length ? `${plural(projects.length, 'project')}: ${parts.join(', ')}` : `All ${plural(projects.length, 'project')} fully staffed`
  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap"><Icon name="briefcase" /> <h1 className="title-sm">Resourcing</h1>
          <nav className="row gap-sm" aria-label="Resourcing views">
            <button className={`tab ${tab === 'projects' ? 'active' : ''}`} aria-pressed={tab === 'projects'} onClick={() => setTab('projects')}>Projects</button>
            <button className={`tab ${tab === 'team' ? 'active' : ''}`} aria-pressed={tab === 'team'} onClick={() => setTab('team')}>Team availability</button>
          </nav>
        </div>
        <a className="btn btn-primary btn-sm" href="#/resources/new"><Icon name="plus" size={12} /> New project</a>
      </header>
      <div className="pad rs-page">
        <section className="cy-hero fl-hero" style={{ '--hc': '#c2410c' }}>
          <HeroArt art="puzzle" />
          <h2 className="cy-title">{headline}</h2>
          <p className="muted">Add a client and its project, then the people it needs. Certis suggests who has the right role, skills and free time, and warns you before anyone is double-booked.</p>
          <div className="kpis">
            <div className="kpi"><span className="muted">Projects</span><strong>{projects.length}</strong></div>
            <div className="kpi"><span className="muted">Roles to fill</span><strong>{open}</strong></div>
            <div className="kpi"><span className="muted">Booked over 100%</span><strong>{over.length}</strong></div>
            <div className="kpi"><span className="muted">Below {pct(MARGIN_TARGET)} margin</span><strong>{thin.length}</strong></div>
          </div>
        </section>
        {tab === 'projects' ? (
          rows.length ? (
            <section className="panel" aria-label="Projects">
              <div className="table-wrap">
                <table className="cy-table">
                  <thead><tr><th>Project</th><th>Dates</th><th>Status</th><th>Roles filled</th><th>Resource cost</th><th>Deal value</th><th>Margin</th></tr></thead>
                  <tbody>
                    {rows.map(({ p, s, account }) => (
                      <tr key={p.id}>
                        <td><a href={`#/resources/${p.id}`}>{p.name}</a><div className="muted fine-inline">{account?.name || 'Client deleted'} · manager {p.manager}</div></td>
                        <td>{fmt(p.start)} to {fmt(p.end)}<div className="muted fine-inline">{plural(s.days, 'working day')}{s.live ? ' · running now' : ''}</div></td>
                        <td><StatusPill status={p.status} /></td>
                        <td>{s.filled} of {s.rows.length}{s.open ? <div className="rs-warn-inline">{s.open} open</div> : null}{s.conflicts.length ? <div className="rs-warn-inline">{plural(s.conflicts.length, 'clash', 'clashes')}</div> : null}</td>
                        <td>{formatINR(s.cost)}</td>
                        <td>{s.value ? formatINR(s.value) : <span className="muted">No deal linked</span>}</td>
                        <td>{s.margin == null ? '—' : <span className={s.margin < MARGIN_TARGET ? 'rs-thin' : ''}>{pct(s.margin)}</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : <div className="empty-block"><strong>No projects yet</strong><a className="btn btn-sm" href="#/resources/new">Add the first project</a></div>
        ) : (
          <section className="panel" aria-label="Team availability">
            <div className="table-wrap">
              <table className="cy-table">
                <thead><tr><th>Person</th><th>Role</th><th>Skills</th><th>Booked this week</th><th>Peak, next 30 days</th><th>Projects</th></tr></thead>
                <tbody>
                  {team.map((t) => (
                    <tr key={t.employee.id}>
                      <td>{t.employee.name}<div className="muted fine-inline">{t.employee.location}</div></td>
                      <td>{t.employee.role}<div className="muted fine-inline">{t.employee.level}</div></td>
                      <td className="muted">{t.employee.skills.join(', ')}</td>
                      <td><Load value={t.week} /></td>
                      <td><Load value={t.next30} /></td>
                      <td>{t.projects.length ? t.projects.map((p) => <div key={p.id}><a href={`#/resources/${p.id}`}>{p.name}</a></div>) : <span className="muted">Free</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <p className="fine">Sample data: the team is synthetic. Costs are internal estimates from day rates ({LEVELS.map((l) => `${l.key} ${formatINR(l.rate)}`).join(', ')} per working day at 100%).</p>
      </div>
    </div>
  )
}

// ---------- #/resources/new[/<account>] ----------
export function NewProjectPage({ accountId, oppId }) {
  const state = useStore()
  const now = useNow()
  const accounts = [...state.accounts].sort((a, b) => a.name.localeCompare(b.name))
  const preset = accounts.find((a) => a.id === accountId)
  const presetOpp = preset && state.opportunities.find((o) => o.id === oppId && o.accountId === preset.id)
  const [mode, setMode] = useState(preset || accounts.length ? 'existing' : 'new')
  const [f, setF] = useState(() => {
    const start = startOfDay(now) + 14 * DAY
    return { accountId: preset?.id || '', company: '', industry: '', city: '', contact: '', email: '', phone: '', oppId: presetOpp?.id || '', name: presetOpp?.name || '', start: iso(start), end: iso(start + 55 * DAY), manager: state.user?.name || '', notes: '' }
  })
  const [errors, setErrors] = useState({})
  const set = (patch) => { setF((x) => ({ ...x, ...patch })); setErrors((e) => { const n = { ...e }; Object.keys(patch).forEach((k) => delete n[k]); return n }) }
  const opps = state.opportunities.filter((o) => o.accountId === f.accountId && o.stage !== 'Lost')
  const managers = [...new Set([state.user?.name, ...resOf(state).employees.filter((e) => e.role === 'Engagement manager').map((e) => e.name)].filter(Boolean))]
  const dupe = mode === 'new' && f.company.trim() && state.accounts.find((a) => a.name.toLowerCase() === f.company.trim().toLowerCase())

  const submit = (e) => {
    e.preventDefault()
    const err = {}
    if (mode === 'existing' && !f.accountId) err.accountId = 'Choose a client'
    if (mode === 'new') {
      if (!f.company.trim()) err.company = 'Enter the company name'
      else if (dupe) err.company = `${dupe.name} is already a client. Choose “Existing client” instead.`
      if (f.email.trim() && !EMAIL_RE.test(f.email.trim())) err.email = 'Enter an email like name@company.in'
      if (f.email.trim() && !f.contact.trim()) err.contact = 'Add the contact’s name'
    }
    if (!f.name.trim()) err.name = 'Enter a project name'
    const start = fromIso(f.start), end = fromIso(f.end)
    if (!start) err.start = 'Choose a start date'
    if (!end) err.end = 'Choose an end date'
    else if (start && end < start) err.end = 'The end date must be after the start date'
    setErrors(err)
    if (Object.keys(err).length) { document.getElementById(`np-${Object.keys(err)[0]}`)?.focus(); return }
    const actions = []
    let acc = f.accountId
    if (mode === 'new') {
      acc = uid('acc')
      actions.push({ type: 'createAccount', id: acc, name: f.company.trim(), guessWebsite: false })
      const patch = {}
      if (f.industry) patch.industry = [f.industry]
      if (f.city.trim()) patch.location = f.city.trim()
      if (Object.keys(patch).length) actions.push({ type: 'updateAccount', id: acc, patch })
      if (f.contact.trim()) actions.push({ type: 'createRecord', kind: 'contact', record: { name: f.contact.trim(), email: f.email.trim(), phone: f.phone.trim(), accountId: acc, title: 'Primary contact', company: f.company.trim() } })
    }
    const id = uid('prj')
    actions.push({ type: 'createProject', id, project: { accountId: acc, oppId: f.oppId || null, name: f.name.trim(), start, end: end + DAY - 1, manager: f.manager, notes: f.notes.trim() } })
    dispatch(actions)
    toast(`Created ${f.name.trim()}. Now add the people it needs.`)
    go(`/resources/${id}`)
  }
  const Err = ({ k }) => (errors[k] ? <p id={`np-${k}-err`} className="error" role="alert">{errors[k]}</p> : null)
  const inv = (k) => ({ 'aria-invalid': !!errors[k], 'aria-describedby': errors[k] ? `np-${k}-err` : undefined })

  return (
    <div className="page">
      <header className="topbar">
        <nav className="row gap" aria-label="Breadcrumb"><Icon name="briefcase" /> <a className="link-btn plain" href="#/resources">Resourcing</a> <span className="muted">/</span> <h1 className="title-sm">New project</h1></nav>
      </header>
      <form className="pad rs-form" onSubmit={submit} noValidate>
        {presetOpp && <p className="rs-from-deal"><Icon name="check" size={12} /> Planning resources for the won deal <strong>{presetOpp.name}</strong> ({formatINR(presetOpp.value)}). Check the dates, then create the project.</p>}
        <fieldset className="panel rs-fieldset">
          <legend className="rs-legend"><span className="rs-step">1</span> Client details</legend>
          <div className="seg" role="radiogroup" aria-label="Client">
            {[['existing', 'Existing client'], ['new', 'New client']].map(([k, l]) => (
              <button type="button" key={k} role="radio" aria-checked={mode === k} className={mode === k ? 'on' : ''} onClick={() => { setMode(k); setErrors({}) }}
                onKeyDown={(e) => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); const n = mode === 'existing' ? 'new' : 'existing'; setMode(n); e.currentTarget.parentElement.querySelector(`[aria-checked="false"]`)?.focus() } }}
                tabIndex={mode === k ? 0 : -1}>{l}</button>
            ))}
          </div>
          {mode === 'existing' ? (
            <div className="rs-grid">
              <div>
                <label className="field-label" htmlFor="np-accountId">Client</label>
                <select id="np-accountId" value={f.accountId} onChange={(e) => set({ accountId: e.target.value, oppId: '' })} {...inv('accountId')}>
                  <option value="">Choose a client…</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <Err k="accountId" />
              </div>
              {f.accountId && (() => {
                const a = state.accounts.find((x) => x.id === f.accountId)
                const people = state.contacts.filter((c) => c.accountId === f.accountId)
                return (
                  <div className="rs-client-peek">
                    <span className="muted">Industry</span> {a?.industry?.join(', ') || 'Not set'}<br />
                    <span className="muted">Contacts</span> {people.length ? people.map((c) => c.name).join(', ') : 'None yet'}
                  </div>
                )
              })()}
            </div>
          ) : (
            <div className="rs-grid">
              <div><label className="field-label" htmlFor="np-company">Company name</label><input id="np-company" value={f.company} onChange={(e) => set({ company: e.target.value })} placeholder="For example, Konkan Cold Chain" autoComplete="off" {...inv('company')} /><Err k="company" /></div>
              <div><label className="field-label" htmlFor="np-industry">Industry</label><select id="np-industry" value={f.industry} onChange={(e) => set({ industry: e.target.value })}><option value="">Choose…</option>{INDUSTRIES.map((i) => <option key={i}>{i}</option>)}</select></div>
              <div><label className="field-label" htmlFor="np-city">City</label><input id="np-city" value={f.city} onChange={(e) => set({ city: e.target.value })} placeholder="For example, Ratnagiri" /></div>
              <div><label className="field-label" htmlFor="np-contact">Primary contact</label><input id="np-contact" value={f.contact} onChange={(e) => set({ contact: e.target.value })} placeholder="Full name" {...inv('contact')} /><Err k="contact" /></div>
              <div><label className="field-label" htmlFor="np-email">Email</label><input id="np-email" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} placeholder="name@company.in" {...inv('email')} /><Err k="email" /></div>
              <div><label className="field-label" htmlFor="np-phone">Phone</label><input id="np-phone" type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+91 00000 00000" /></div>
            </div>
          )}
        </fieldset>

        <fieldset className="panel rs-fieldset">
          <legend className="rs-legend"><span className="rs-step">2</span> Project details</legend>
          <div className="rs-grid">
            <div>
              <label className="field-label" htmlFor="np-oppId">Linked deal <span className="muted">(optional)</span></label>
              <select id="np-oppId" value={f.oppId} disabled={mode === 'new' || !opps.length} onChange={(e) => { const o = opps.find((x) => x.id === e.target.value); set({ oppId: e.target.value, ...(o && !f.name.trim() ? { name: o.name } : {}) }) }}>
                <option value="">{mode === 'new' ? 'A new client has no deals yet' : opps.length ? 'No linked deal' : 'This client has no open or won deals'}</option>
                {opps.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.stage}, {formatINR(o.value)})</option>)}
              </select>
              <p className="muted fine-inline">Link the deal to compare resource cost with its value.</p>
            </div>
            <div><label className="field-label" htmlFor="np-name">Project name</label><input id="np-name" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="For example, Dealer CRM rollout" {...inv('name')} /><Err k="name" /></div>
            <div><label className="field-label" htmlFor="np-start">Start date</label><input id="np-start" type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} {...inv('start')} /><Err k="start" /></div>
            <div><label className="field-label" htmlFor="np-end">End date</label><input id="np-end" type="date" value={f.end} onChange={(e) => set({ end: e.target.value })} {...inv('end')} /><Err k="end" /></div>
            <div><label className="field-label" htmlFor="np-manager">Engagement manager</label><select id="np-manager" value={f.manager} onChange={(e) => set({ manager: e.target.value })}>{managers.map((m) => <option key={m}>{m}</option>)}</select></div>
            <div className="rs-wide"><label className="field-label" htmlFor="np-notes">Scope notes <span className="muted">(optional)</span></label><textarea id="np-notes" rows={3} value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="What the client needs, where, and any constraints" /></div>
          </div>
        </fieldset>
        <div className="row gap">
          <button type="submit" className="btn btn-primary">Create project and add resources</button>
          <a className="btn" href="#/resources">Cancel</a>
        </div>
      </form>
    </div>
  )
}

// ---------- #/resources/<project> ----------
export function ProjectPage({ id }) {
  const state = useStore()
  const now = useNow()
  const { projects, employees } = resOf(state)
  const p = projects.find((x) => x.id === id)
  const [assign, setAssign] = useState(null)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  if (!p) {
    return (
      <div className="page">
        <header className="topbar"><nav className="row gap" aria-label="Breadcrumb"><Icon name="briefcase" /> <a className="link-btn plain" href="#/resources">Resourcing</a></nav></header>
        <div className="center-empty"><p>This project was deleted or doesn't exist.</p><a className="btn" href="#/resources">Back to Resourcing</a></div>
      </div>
    )
  }
  const s = projectSummary(state, p, now)
  const account = state.accounts.find((a) => a.id === p.accountId)
  const contacts = state.contacts.filter((c) => c.accountId === p.accountId)
  const st = STATUS[p.status]
  const emp = (eid) => employees.find((e) => e.id === eid)
  const canConfirm = p.status !== 'requested' || (s.open === 0 && s.rows.length > 0)
  const advance = () => {
    dispatch({ type: 'setProjectStatus', id: p.id, status: st.next })
    toast(st.next === 'requested' ? `Requested ${plural(s.rows.length, 'resource')} for ${p.name}` : `Staffing confirmed for ${p.name}`)
  }
  return (
    <div className="page">
      <header className="topbar">
        <nav className="row gap" aria-label="Breadcrumb"><Icon name="briefcase" /> <a className="link-btn plain" href="#/resources">Resourcing</a> <span className="muted">/</span> <h1 className="title-sm">{p.name}</h1> <StatusPill status={p.status} /></nav>
        <div className="row gap">
          <button className="btn btn-sm" onClick={() => setEditing(true)}><Icon name="sliders" size={12} /> Edit details</button>
          {p.status !== 'draft' && <button className="btn btn-sm" onClick={() => dispatch({ type: 'setProjectStatus', id: p.id, status: 'draft' })}>Back to draft</button>}
          {st.next && <button className="btn btn-primary btn-sm" disabled={!canConfirm || !s.rows.length} aria-describedby={!canConfirm ? 'confirm-why' : undefined} onClick={advance}>{st.action}</button>}
        </div>
      </header>
      <div className="pad rs-page">
        <section className="cy-hero">
          <h2 className="cy-title">{s.rows.length === 0 ? 'Add the people this project needs' : s.open ? `${plural(s.open, 'role')} still open, ${s.filled} of ${s.rows.length} filled` : `All ${plural(s.rows.length, 'role')} filled`}{s.conflicts.length ? `, ${plural(s.conflicts.length, 'person', 'people')} double-booked` : ''}</h2>
          <p className="muted">{fmt(p.start)} to {fmt(p.end)} · {plural(s.days, 'working day')} · engagement manager {p.manager}{s.live ? ' · running now' : ''}</p>
          {!canConfirm && <p id="confirm-why" className="muted fine-inline">Fill every role before you confirm staffing.</p>}
          <div className="kpis">
            <div className="kpi"><span className="muted">Roles filled</span><strong>{s.filled} of {s.rows.length}</strong></div>
            <div className="kpi"><span className="muted">Resource cost (estimate)</span><strong>{formatINR(s.cost)}</strong></div>
            <div className="kpi"><span className="muted">Deal value</span><strong>{s.value ? formatINR(s.value) : 'No deal linked'}</strong></div>
            <div className="kpi"><span className="muted">Margin after resources</span><strong className={s.margin != null && s.margin < MARGIN_TARGET ? 'rs-thin' : ''}>{s.margin == null ? '—' : pct(s.margin)}</strong>{s.margin != null && s.margin < MARGIN_TARGET && <span className="rs-warn-inline">Below the {pct(MARGIN_TARGET)} target</span>}</div>
          </div>
        </section>

        {s.conflicts.length > 0 && (
          <section className="rs-alert" aria-label="Double bookings">
            <strong><Icon name="clock" size={12} /> Double-booked</strong>
            <ul>
              {s.conflicts.map((c) => (
                <li key={c.employee.id}>{c.employee.name} is booked {c.peak}% from {fmt(c.overFrom)} to {fmt(c.overTo)}: {c.on.map((r) => `${r.project?.name} ${r.allocation}%`).join(', ')}. Lower an allocation, shift the dates, or assign someone else.</li>
              ))}
            </ul>
          </section>
        )}

        <div className="rs-two">
          <section className="panel" aria-labelledby="client-h">
            <h2 id="client-h" className="cy-h">Client</h2>
            {account ? (
              <dl className="kb-brief rs-dl">
                <div><dt>Company</dt><dd><a href={`#/accounts/${account.id}`}>{account.name}</a></dd></div>
                <div><dt>Industry</dt><dd>{account.industry?.join(', ') || 'Not set'}</dd></div>
                <div><dt>Linked deal</dt><dd>{s.opp ? `${s.opp.name} (${s.opp.stage})` : 'None'}</dd></div>
                <div className="rs-wide"><dt>Contacts</dt><dd>{contacts.length ? contacts.slice(0, 3).map((c) => <div key={c.id}>{c.name}{c.title ? `, ${c.title}` : ''}{c.email ? ` · ${c.email}` : ''}{c.phone ? ` · ${c.phone}` : ''}</div>) : 'None yet'}</dd></div>
              </dl>
            ) : <p className="muted">The client account was deleted.</p>}
          </section>
          <section className="panel" aria-labelledby="scope-h">
            <h2 id="scope-h" className="cy-h">Scope</h2>
            <p>{p.notes || <span className="muted">No scope notes yet. Use Edit details to add them.</span>}</p>
          </section>
        </div>

        <section className="panel" aria-labelledby="res-h">
          <div className="row between wrap gap">
            <h2 id="res-h" className="cy-h">Resources required</h2>
            <button className="btn btn-sm" onClick={() => setAdding(true)} aria-expanded={adding}><Icon name="plus" size={12} /> Add a resource</button>
          </div>
          {adding && <AddResource project={p} onDone={() => setAdding(false)} />}
          {s.rows.length ? (
            <div className="table-wrap">
              <table className="cy-table rs-table">
                <thead><tr><th>Role</th><th>Skills</th><th>Allocation</th><th>Dates</th><th>Person</th><th>Cost</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {s.rows.map((r) => {
                    const e = emp(r.employeeId)
                    const clash = e && s.conflicts.some((c) => c.employee.id === e.id)
                    return (
                      <tr key={r.id} className={!e ? 'open' : ''}>
                        <td>{r.role}<div className="muted fine-inline">{r.level}</div></td>
                        <td className="muted">{r.skills.length ? r.skills.join(', ') : '—'}</td>
                        <td>
                          <label className="sr-only" htmlFor={`alloc-${r.id}`}>Allocation for {r.role}</label>
                          <select id={`alloc-${r.id}`} className="inline-select" value={r.allocation} onChange={(ev) => dispatch({ type: 'updateResource', id: r.id, patch: { allocation: Number(ev.target.value) } })}>
                            {ALLOCATIONS.map((a) => <option key={a} value={a}>{a}%</option>)}
                          </select>
                        </td>
                        <td className="nowrap">{fmt(r.start)}<div className="muted fine-inline">to {fmt(r.end)}</div></td>
                        <td>
                          {e ? <>{e.name}{clash && <div className="rs-warn-inline">Double-booked</div>}<div className="muted fine-inline">{e.level} · {e.location}</div></> : <span className="rs-open">Open</span>}
                        </td>
                        <td>{formatINR(rowCost(state, r))}</td>
                        <td className="nowrap">
                          <button className="btn btn-sm" onClick={() => setAssign(r)}>{e ? 'Change' : 'Assign'}<span className="sr-only"> {r.role}</span></button>
                          {e && <button className="btn btn-ghost btn-sm" onClick={() => dispatch({ type: 'updateResource', id: r.id, patch: { employeeId: null } })}>Unassign<span className="sr-only"> {e.name}</span></button>}
                          <button className="icon-btn" aria-label={`Remove the ${r.role} role`} onClick={() => { dispatch({ type: 'removeResource', id: r.id }); toast(`Removed the ${r.role} role`) }}><Icon name="trash" size={12} /></button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : !adding && <div className="empty-block"><strong>No resources yet</strong><span>Add each role the project needs, then assign people to them.</span><button className="btn btn-sm" onClick={() => setAdding(true)}>Add a resource</button></div>}
        </section>
        <p className="fine">The team is synthetic. Costs are internal estimates: day rate × allocation × working days. Status changes and assignments are logged on the client's account.</p>
      </div>
      {assign && <AssignModal row={assign} project={p} onClose={() => setAssign(null)} />}
      {editing && <EditProject project={p} onClose={() => setEditing(false)} />}
    </div>
  )
}

function AddResource({ project, onDone }) {
  const [f, setF] = useState({ role: ROLES[2], level: 'Mid', skills: '', allocation: 50, count: 1, start: iso(project.start), end: iso(project.end) })
  const [err, setErr] = useState('')
  const set = (patch) => { setF((x) => ({ ...x, ...patch })); setErr('') }
  const submit = (e) => {
    e.preventDefault()
    const start = fromIso(f.start), end = fromIso(f.end)
    if (!start || !end) { setErr('Choose both dates'); return }
    if (end < start) { setErr('The end date must be after the start date'); return }
    if (start < startOfDay(project.start) || end > project.end) { setErr(`Dates must fall inside the project: ${fmt(project.start)} to ${fmt(project.end)}`); return }
    dispatch({ type: 'addResources', projectId: project.id, count: Number(f.count), row: { role: f.role, level: f.level, skills: skillsOf(f.skills), allocation: Number(f.allocation), start, end: end + DAY - 1 } })
    toast(`Added ${f.count > 1 ? `${f.count} ${f.role} roles` : `a ${f.role} role`}`)
    onDone()
  }
  return (
    <form className="rs-add" onSubmit={submit} aria-label="Add a resource" noValidate>
      <div className="rs-add-grid">
        <div><label className="field-label" htmlFor="ar-role">Role</label><select id="ar-role" value={f.role} onChange={(e) => set({ role: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div><label className="field-label" htmlFor="ar-level">Level</label><select id="ar-level" value={f.level} onChange={(e) => set({ level: e.target.value })}>{LEVELS.map((l) => <option key={l.key} value={l.key}>{l.key} ({formatINR(l.rate)}/day)</option>)}</select></div>
        <div className="rs-wide2"><label className="field-label" htmlFor="ar-skills">Skills <span className="muted">(comma separated)</span></label><input id="ar-skills" value={f.skills} onChange={(e) => set({ skills: e.target.value })} placeholder="For example, Field training, Marathi" /></div>
        <div><label className="field-label" htmlFor="ar-alloc">Allocation</label><select id="ar-alloc" value={f.allocation} onChange={(e) => set({ allocation: e.target.value })}>{ALLOCATIONS.map((a) => <option key={a} value={a}>{a}%</option>)}</select></div>
        <div><label className="field-label" htmlFor="ar-count">How many</label><select id="ar-count" value={f.count} onChange={(e) => set({ count: e.target.value })}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select></div>
        <div><label className="field-label" htmlFor="ar-start">From</label><input id="ar-start" type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} /></div>
        <div><label className="field-label" htmlFor="ar-end">To</label><input id="ar-end" type="date" value={f.end} onChange={(e) => set({ end: e.target.value })} /></div>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="row gap"><button type="submit" className="btn btn-primary btn-sm">Add to the project</button><button type="button" className="btn btn-sm" onClick={onDone}>Cancel</button><span className="muted fine-inline">Estimated {formatINR(Math.round(RATE[f.level] * (f.allocation / 100)))} per working day each.</span></div>
    </form>
  )
}

function AssignModal({ row, project, onClose }) {
  const state = useStore()
  const list = useMemo(() => suggestions(state, row), [state, row])
  const pick = (e) => {
    dispatch({ type: 'updateResource', id: row.id, patch: { employeeId: e.id } })
    toast(`${e.name} assigned as ${row.role}`)
    onClose()
  }
  return (
    <Modal title={`Assign a ${row.role}`} icon="person" onClose={onClose}>
      <p className="muted rs-modal-sub">{project.name} · {row.allocation}% from {fmt(row.start)} to {fmt(row.end)}{row.skills.length ? ` · needs ${row.skills.join(', ')}` : ''}</p>
      {list.length ? (
        <ul className="rs-sugg" aria-label="Suggested people">
          {list.map((x) => (
            <li key={x.employee.id} className={x.fits ? '' : 'busy'}>
              <div className="grow">
                <strong>{x.employee.name}</strong> <span className="muted">· {x.employee.role}, {x.employee.level} · {x.employee.location}</span>
                <div className="fine-inline">
                  {x.sameRole ? 'Same role' : 'Different role'}{x.skillHits.length ? ` · has ${x.skillHits.join(', ')}` : ''} · <span className={x.fits ? 'rs-ok' : 'rs-thin'}>{x.free}% free{x.fits ? '' : `, needs ${row.allocation}%`}</span>
                </div>
                {!x.fits && x.on.length > 0 && <div className="muted fine-inline">Busy on {x.on.map((r) => `${r.project?.name} (${r.allocation}%)`).join(', ')}</div>}
              </div>
              <button className={`btn btn-sm ${x.fits ? 'btn-primary' : ''}`} onClick={() => pick(x.employee)} aria-label={`Assign ${x.employee.name}${x.fits ? '' : ', who would be over-booked'}`}>{row.employeeId === x.employee.id ? 'Assigned' : x.fits ? 'Assign' : 'Assign anyway'}</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted">Nobody in the team has this role or these skills. Leave it open and ask your resource manager, or change the skills.</p>}
      <div className="modal-foot"><button className="btn" onClick={onClose}>Leave it open</button></div>
    </Modal>
  )
}

function EditProject({ project, onClose }) {
  const state = useStore()
  const [f, setF] = useState({ name: project.name, start: iso(project.start), end: iso(project.end), manager: project.manager, notes: project.notes || '', oppId: project.oppId || '' })
  const [err, setErr] = useState('')
  const opps = state.opportunities.filter((o) => o.accountId === project.accountId && o.stage !== 'Lost')
  const managers = [...new Set([project.manager, state.user?.name, ...resOf(state).employees.filter((e) => e.role === 'Engagement manager').map((e) => e.name)].filter(Boolean))]
  const save = (e) => {
    e.preventDefault()
    const start = fromIso(f.start), end = fromIso(f.end)
    if (!f.name.trim()) { setErr('Enter a project name'); return }
    if (!start || !end || end < start) { setErr('The end date must be after the start date'); return }
    dispatch({ type: 'updateProject', id: project.id, patch: { name: f.name.trim(), start, end: end + DAY - 1, manager: f.manager, notes: f.notes.trim(), oppId: f.oppId || null } })
    toast('Project updated')
    onClose()
  }
  return (
    <Modal title="Edit project" icon="briefcase" onClose={onClose}>
      <form onSubmit={save} className="rs-edit" noValidate>
        <label className="field-label" htmlFor="ep-name">Project name</label><input id="ep-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <div className="rs-grid">
          <div><label className="field-label" htmlFor="ep-start">Start date</label><input id="ep-start" type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></div>
          <div><label className="field-label" htmlFor="ep-end">End date</label><input id="ep-end" type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
        </div>
        <label className="field-label" htmlFor="ep-opp">Linked deal</label>
        <select id="ep-opp" value={f.oppId} onChange={(e) => setF({ ...f, oppId: e.target.value })}><option value="">No linked deal</option>{opps.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.stage})</option>)}</select>
        <label className="field-label" htmlFor="ep-manager">Engagement manager</label>
        <select id="ep-manager" value={f.manager} onChange={(e) => setF({ ...f, manager: e.target.value })}>{managers.map((m) => <option key={m}>{m}</option>)}</select>
        <label className="field-label" htmlFor="ep-notes">Scope notes</label><textarea id="ep-notes" rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        {err && <p className="error" role="alert">{err}</p>}
        <p className="muted fine-inline">Roles that ran to the old project dates move with the new ones.</p>
        <div className="modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Save</button></div>
      </form>
    </Modal>
  )
}
