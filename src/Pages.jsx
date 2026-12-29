import { useEffect, useState } from 'react'
import { dispatch, go, openPerson, toast, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { STAGES, formatINR, relTime } from './lib/store.js'
import { RecordModal } from './RecordModal.jsx'
import { TaskRow } from './AccountDetail.jsx'
import { contactCompany } from './lib/people.js'
import { MascotStill, celebrate, setMascotEnabled, useMascotEnabled } from './Mascot.jsx'
import { PageHero, ViewSwitch, shortINR } from './Flair.jsx'
import { OppsHero } from './Accounts.jsx'
import { OppsActions } from './RecordModal.jsx'
import { SummaryButton } from './Summary.jsx'
import { ConnectionsSection } from './Connections.jsx'

const accName = (state, id) => state.accounts.find((a) => a.id === id)?.name

function PageHead({ icon, title, action }) {
  return (
    <header className="topbar">
      <div className="row gap"><Icon name={icon} /> <h1 className="title-sm">{title}</h1></div>
      {action}
    </header>
  )
}

function NewButton({ kind, label }) {
  const [open, setOpen] = useState(false)
  return <><button className="btn" onClick={() => setOpen(true)}><Icon name="plus" /> {label}</button>{open && <RecordModal kind={kind} onClose={() => setOpen(false)} />}</>
}

function AccLink({ id }) {
  const state = useStore()
  const name = accName(state, id)
  return name ? <a className="entity small" href={`#/accounts/${id}`}><Icon name="building" size={11} /> {name}</a> : <span className="muted">—</span>
}

const STAGE_HUE = { Discovery: '#2563eb', Demo: '#7c3aed', Proposal: '#0891b2', Negotiation: '#d97706', Won: '#059669', Lost: '#e11d48' }

export function OpportunitiesPage() {
  const state = useStore()
  const now = useNow()
  const [only, setOnly] = useState('')
  const active = state.opportunities.filter((o) => o.stage !== 'Won' && o.stage !== 'Lost')
  const total = active.reduce((s, o) => s + o.value, 0)
  const won = state.opportunities.filter((o) => o.stage === 'Won')
  const closed = state.opportunities.filter((o) => o.stage === 'Won' || o.stage === 'Lost').length
  const rows = only ? state.opportunities.filter((o) => o.stage === only) : state.opportunities
  const maxV = Math.max(1, ...state.opportunities.map((o) => o.value))
  const review = (state.imports || []).filter((m) => m.status === 'pending').length
  const [view, setView] = useState(() => { try { return localStorage.getItem('certis-deals-view') === 'cards' ? 'cards' : 'table' } catch { return 'table' } })
  const pickView = (v) => { setView(v); try { localStorage.setItem('certis-deals-view', v) } catch { /* private mode */ } }
  return (
    <div className="page">
      <PageHead icon="rings" title="Opportunities" action={<OppsActions />} />
      <div className="page-scroll">
        <OppsHero active="deals" />
        <div className="opp-toolbar pad">
          <p className="muted opp-total">Active pipeline: <strong>{formatINR(total)}</strong></p>
          {review > 0 && <a className="opp-review-chip" href="#/settings/connections"><Icon name="inbox" size={12} /> {review} imported message{review === 1 ? '' : 's'} to review</a>}
          <span className="grow" />
          <div className="seg opp-view" role="radiogroup" aria-label="Show deals as">
            <button type="button" role="radio" aria-checked={view === 'table'} className={view === 'table' ? 'on' : ''} onClick={() => pickView('table')}><Icon name="table" size={12} /> Table</button>
            <button type="button" role="radio" aria-checked={view === 'cards'} className={view === 'cards' ? 'on' : ''} onClick={() => pickView('cards')}><Icon name="kanban" size={12} /> Cards</button>
          </div>
        </div>
        <div className="stage-strip" role="group" aria-label="Show deals at one stage">
          {STAGES.map((st, i) => {
            const at = state.opportunities.filter((o) => o.stage === st)
            return (
              <button key={st} type="button" className={`stage-pill${only === st ? ' on' : ''}`} style={{ '--sc': STAGE_HUE[st] || '#4f46e5', '--i': i }} aria-pressed={only === st} onClick={() => setOnly(only === st ? '' : st)}>
                <span className="sp-name">{st}</span><span className="sp-n">{at.length}</span><span className="sp-v">{formatINR(at.reduce((n, o) => n + o.value, 0))}</span>
              </button>
            )
          })}
          {only && <button type="button" className="link-btn" onClick={() => setOnly('')}>Show all stages</button>}
        </div>
        {view === 'cards' ? (
          <div className="opp-cards-wrap">
            <ul className="opp-cards" aria-label="Opportunities">
              {rows.map((o) => (
                <li key={o.id} className={`opp-card st-${o.stage.toLowerCase()}`} style={{ '--sc': STAGE_HUE[o.stage] || '#4f46e5' }}>
                  <div className="opp-card-top">
                    <strong className="opp-card-name">{o.name}</strong>
                    <span className="opp-card-stage">{o.stage}</span>
                  </div>
                  <AccLink id={o.accountId} />
                  <div className="opp-card-val"><span className="opp-val">{formatINR(o.value)}</span><span className="opp-meter" aria-hidden="true"><span style={{ width: `${Math.round((o.value / maxV) * 100)}%` }} /></span></div>
                  <div className="opp-card-foot">
                    <StageSelect o={o} />
                    <span className="muted fine-inline">{relTime(o.lastInteraction, now) || 'No contact yet'}</span>
                  </div>
                  <SummaryButton oppId={o.id} className="opp-card-sum" />
                </li>
              ))}
            </ul>
            {only && rows.length === 0 && <p className="muted opp-empty pad">No deals at {only} right now. <button type="button" className="link-btn" onClick={() => setOnly('')}>Show all stages</button></p>}
            <p className="muted pad fine">{only ? `${rows.length} of ${state.opportunities.length} opportunities, at ${only}` : `${state.opportunities.length} opportunities`}</p>
          </div>
        ) : (
        <div className="table-wrap">
          <table className="grid opp-grid" aria-label="Opportunities">
            <thead><tr><th>Opportunity</th><th>Account</th><th>Stage</th><th>Value</th><th>Last interaction</th><th><span className="sr-only">Summary</span></th></tr></thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id} style={{ '--sc': STAGE_HUE[o.stage] || '#4f46e5' }} className={`opp-row st-${o.stage.toLowerCase()}`}>
                  <td><span className="opp-dot" aria-hidden="true" />{o.name}</td><td><AccLink id={o.accountId} /></td>
                  <td><StageSelect o={o} /></td>
                  <td><span className="opp-val">{formatINR(o.value)}</span><span className="opp-meter" aria-hidden="true"><span style={{ width: `${Math.round((o.value / maxV) * 100)}%` }} /></span></td><td>{relTime(o.lastInteraction, now)}</td>
                  <td className="opp-sum-cell"><SummaryButton oppId={o.id} /></td>
                </tr>
              ))}
              {only && rows.length === 0 && <tr><td colSpan={6} className="muted opp-empty">No deals at {only} right now. <button type="button" className="link-btn" onClick={() => setOnly('')}>Show all stages</button></td></tr>}
              <tr className="foot"><td className="muted">{only ? `${rows.length} of ${state.opportunities.length} opportunities, at ${only}` : `${state.opportunities.length} opportunities`}</td><td /><td /><td /><td /><td /></tr>
            </tbody>
          </table>
        </div>
        )}
      </div>
    </div>
  )
}

// The stage picker on a deal, in the table and on cards.
function StageSelect({ o }) {
  return (
    <>
      <label className="sr-only" htmlFor={`stage-${o.id}`}>Stage for {o.name}</label>
      <select id={`stage-${o.id}`} className="inline-select" value={o.stage}
        onChange={(e) => {
          const v = e.target.value
          dispatch({ type: 'updateRecord', kind: 'opportunity', id: o.id, patch: { stage: v }, logText: `moved "${o.name}" to ${v}` })
          toast(`${o.name}: ${v}`)
        }}>
        {STAGES.map((st) => <option key={st}>{st}</option>)}
      </select>
    </>
  )
}

export function ContactsPage() {
  const state = useStore()
  return (
    <div className="page">
      <PageHead icon="rings" title="Opportunities" action={<OppsActions person />} />
      <OppsHero active="people" />
      <div className="table-wrap">
        <table className="grid" aria-label="Contacts">
          <thead><tr><th>Name</th><th>Title</th><th>Account</th><th>Email</th></tr></thead>
          <tbody>
            {state.contacts.map((c) => (
              <tr key={c.id} className="clickable" onClick={() => openPerson(c.id)}>
                <td><button className="link-btn plain" onClick={(e) => { e.stopPropagation(); openPerson(c.id) }}>{c.name}</button></td><td>{c.title}</td>
                <td onClick={(e) => e.stopPropagation()}>{c.accountId ? <AccLink id={c.accountId} /> : <span>{contactCompany(state, c) || <span className="muted">—</span>}</span>}</td><td>{c.email}</td>
              </tr>
            ))}
            <tr className="foot"><td className="muted">{state.contacts.length} contacts</td><td /><td /><td /></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

// Tasks and meetings are one page in My work, with a switch between the two lists.
function WorkSwitch({ active }) {
  const state = useStore()
  const now = useNow()
  const openTasks = state.tasks.filter((t) => !t.done).length
  const upcoming = state.meetings.filter((m) => m.start >= now - 60 * 60 * 1000).length
  return <ViewSwitch label="Tasks and meetings views" active={active} views={[['tasks', '#/tasks', 'check', 'Tasks', openTasks], ['meetings', '#/meetings', 'calendar', 'Meetings', upcoming]]} />
}

export function TasksPage() {
  const state = useStore()
  const now = useNow()
  const open = state.tasks.filter((t) => !t.done).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity))
  const done = state.tasks.filter((t) => t.done)
  const endOfDay = new Date(now); endOfDay.setHours(23, 59, 59, 999)
  const overdue = open.filter((t) => t.due != null && t.due < now).length
  const today = open.filter((t) => t.due != null && t.due >= now && t.due <= +endOfDay).length
  const pctDone = state.tasks.length ? Math.round((done.length / state.tasks.length) * 100) : 0
  return (
    <div className="page">
      <PageHead icon="check" title="Tasks & meetings" action={<NewButton kind="task" label="Create task" />} />
      <div className="page-scroll">
      <PageHero compact art="clipboard" color="#16a34a" title={open.length ? `${open.length} thing${open.length === 1 ? '' : 's'} to do${overdue ? `, ${overdue} overdue` : ''}` : 'All clear. Nothing to do right now'}
        stats={[{ label: 'Open', value: open.length }, { label: 'Due today', value: today }, { label: 'Overdue', value: overdue }, { label: 'Done', value: done.length }]}>
        <WorkSwitch active="tasks" />
        <div className="task-progress" role="img" aria-label={`${pctDone}% of tasks done`}><span style={{ width: `${pctDone}%` }} /><b>{pctDone}% done</b></div>
      </PageHero>
      <div className="pad">
        <h2 className="h-sm">Open <span className="muted">{open.length}</span></h2>
        {open.length ? open.map((t) => <TaskRow key={t.id} t={t} now={now} showAccount />) : <p className="muted">No open tasks</p>}
        <h2 className="h-sm">Done <span className="muted">{done.length}</span></h2>
        {done.length ? done.map((t) => <TaskRow key={t.id} t={t} now={now} showAccount />) : <p className="muted">Nothing done yet</p>}
      </div>
      </div>
    </div>
  )
}

export function MeetingsPage({ focusId }) {
  const state = useStore()
  const now = useNow()
  const sorted = [...state.meetings].sort((a, b) => a.start - b.start)
  const upcoming = sorted.filter((m) => m.start >= now - 60 * 60 * 1000)
  const past = sorted.filter((m) => m.start < now - 60 * 60 * 1000).reverse()
  const focus = focusId && state.meetings.find((m) => m.id === focusId)
  const Row = ({ m }) => (
    <a className={`list-row meet-row ${focusId === m.id ? 'focused' : ''}`} href={`#/meetings/${m.id}`}>
      <span className="date-badge" aria-hidden="true"><b>{new Date(m.start).getDate()}</b>{new Date(m.start).toLocaleString('en-IN', { month: 'short' })}</span> <span className="grow">{m.title}</span>
      {m.start <= now && now - m.start < 60 * 60 * 1000 && <span className="now">● Now</span>}
      <span className="muted">{new Date(m.start).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
    </a>
  )
  return (
    <div className="page">
      <PageHead icon="check" title="Tasks & meetings" action={<NewButton kind="meeting" label="Create meeting" />} />
      <div className="page-scroll">
      <PageHero compact art="calendar" color="#0369a1" title={upcoming[0] ? `Next up: ${upcoming[0].title}` : 'No meetings coming up'}
        sub={upcoming[0] ? new Date(upcoming[0].start).toLocaleString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : undefined}
        stats={[{ label: 'Upcoming', value: upcoming.length }, { label: 'Past', value: past.length }, { label: 'With notes', value: state.meetings.filter((m) => m.notes).length }]}>
        <WorkSwitch active="meetings" />
      </PageHero>
      <div className="pad split">
        <div>
          <h2 className="h-sm">Upcoming</h2>
          {upcoming.length ? upcoming.map((m) => <Row key={m.id} m={m} />) : <p className="muted">No upcoming meetings</p>}
          <h2 className="h-sm">Past</h2>
          {past.length ? past.map((m) => <Row key={m.id} m={m} />) : <p className="muted">No past meetings</p>}
        </div>
        {focus && (
          <div className="panel" aria-label="Meeting details">
            <h2>{focus.title}</h2>
            <p className="muted">{new Date(focus.start).toLocaleString('en-IN')} · {focus.attendees.join(', ')}</p>
            {focus.accountId && <AccLink id={focus.accountId} />}
            <h3 className="h-sm">Notes</h3>
            {focus.notes ? <pre className="notes">{focus.notes}</pre> : <p className="muted">No notes yet</p>}
          </div>
        )}
      </div>
      </div>
    </div>
  )
}

export function NotificationsPage() {
  const state = useStore()
  const now = useNow()
  useEffect(() => {
    const id = setTimeout(() => dispatch({ type: 'markNotificationsRead' }), 1200)
    return () => clearTimeout(id)
  }, [])
  return (
    <div className="page">
      <PageHead icon="bell" title="Notifications" />
      <div className="pad">
        {state.notifications.length ? state.notifications.map((n) => (
          <a key={n.id} href={n.link} className={`list-row ${n.read ? '' : 'unread'}`}>
            {!n.read && <span className="dot" aria-label="Unread" />} <span className="grow">{n.text}</span> <span className="muted">{relTime(n.at, now)}</span>
          </a>
        )) : <p className="muted">You're all caught up</p>}
      </div>
    </div>
  )
}

export function SettingsPage({ focus = '' }) {
  const state = useStore()
  const [name, setName] = useState(state.user.name)
  return (
    <div className="page">
      <PageHead icon="gear" title="Settings" />
      <div className="pad narrow">
        <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) { dispatch({ type: 'login', user: { ...state.user, name: name.trim() } }); toast('Profile saved') } }}>
          <label className="field-label" htmlFor="set-name">Your name</label>
          <input id="set-name" value={name} onChange={(e) => setName(e.target.value)} />
          <label className="field-label" htmlFor="set-email">Email</label>
          <input id="set-email" className="is-readonly" value={state.user.email} readOnly aria-describedby="set-email-hint" />
          <p id="set-email-hint" className="field-hint">From your sign-in. It can’t be changed here.</p>
          <div className="modal-foot"><button className="btn btn-primary" type="submit">Save</button></div>
        </form>
        <ConnectionsSection focus={focus === 'connections'} />
        <h2 className="h-sm set-h">Certis, the mascot</h2>
        <MascotSetting />
      </div>
    </div>
  )
}

function MascotSetting() {
  const on = useMascotEnabled()
  return (
    <div className="mascot-setting">
      <MascotStill className="mascot-setting-img" />
      <div className="grow">
        <label className="check-row"><input type="checkbox" checked={on} onChange={(e) => { setMascotEnabled(e.target.checked); toast(e.target.checked ? 'Certis will celebrate your wins' : 'Certis will stay quiet') }} /> Show Certis when I win a deal</label>
        <button className="btn btn-sm" type="button" onClick={() => celebrate({ key: 'preview', kind: 'won', title: 'Deal won', body: 'This is how Certis cheers when you close a deal.', force: true })}>Show me</button>
      </div>
    </div>
  )
}
