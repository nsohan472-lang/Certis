import { useEffect, useState } from 'react'
import { dispatch, go, openPerson, toast, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { STAGES, formatINR, relTime } from './lib/store.js'
import { RecordModal } from './RecordModal.jsx'
import { TaskRow } from './AccountDetail.jsx'
import { CreatePersonModal } from './Person.jsx'
import { contactCompany, groupsOf } from './lib/people.js'
import { PlanResources } from './Resources.jsx'
import { planFor } from './lib/resources.js'
import { MascotStill, celebrate, setMascotEnabled, useMascotEnabled } from './Mascot.jsx'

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

export function OpportunitiesPage() {
  const state = useStore()
  const now = useNow()
  const total = state.opportunities.filter((o) => o.stage !== 'Won' && o.stage !== 'Lost').reduce((s, o) => s + o.value, 0)
  return (
    <div className="page">
      <PageHead icon="rings" title="Opportunities" action={<NewButton kind="opportunity" label="Create opportunity" />} />
      <p className="muted pad">Active pipeline: <strong>{formatINR(total)}</strong></p>
      <div className="table-wrap">
        <table className="grid" aria-label="Opportunities">
          <thead><tr><th>Opportunity</th><th>Account</th><th>Stage</th><th>Value</th><th>Last interaction</th></tr></thead>
          <tbody>
            {state.opportunities.map((o) => (
              <tr key={o.id}>
                <td>{o.name}</td><td><AccLink id={o.accountId} /></td>
                <td>
                  <label className="sr-only" htmlFor={`stage-${o.id}`}>Stage for {o.name}</label>
                  <select id={`stage-${o.id}`} className="inline-select" value={o.stage}
                    onChange={(e) => {
                      const v = e.target.value
                      dispatch({ type: 'updateRecord', kind: 'opportunity', id: o.id, patch: { stage: v }, logText: `moved "${o.name}" to ${v}` })
                      const plan = v === 'Won' ? planFor(state, { ...o, stage: v }) : null
                      toast(`${o.name}: ${v}`, plan ? { label: plan.label, onClick: () => go(plan.href.slice(1)) } : undefined)
                    }}>
                    {STAGES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                  <PlanResources opp={o} className="btn btn-sm btn-ghost" />
                </td>
                <td>{formatINR(o.value)}</td><td>{relTime(o.lastInteraction, now)}</td>
              </tr>
            ))}
            <tr className="foot"><td className="muted">{state.opportunities.length} opportunities</td><td /><td /><td /><td /></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function ContactsPage() {
  const state = useStore()
  const [creating, setCreating] = useState(false)
  return (
    <div className="page">
      <PageHead icon="person" title="Contacts" action={<div className="row gap"><button className="btn" onClick={() => setCreating(true)}><Icon name="person" /> Create person</button><NewButton kind="contact" label="Create contact" /></div>} />
      <div className="table-wrap">
        <table className="grid" aria-label="Contacts">
          <thead><tr><th>Name</th><th>Title</th><th>Account</th><th>Email</th><th>Groups</th></tr></thead>
          <tbody>
            {state.contacts.map((c) => (
              <tr key={c.id} className="clickable" onClick={() => openPerson(c.id)}>
                <td><button className="link-btn plain" onClick={(e) => { e.stopPropagation(); openPerson(c.id) }}>{c.name}</button></td><td>{c.title}</td>
                <td onClick={(e) => e.stopPropagation()}>{c.accountId ? <AccLink id={c.accountId} /> : <span>{contactCompany(state, c) || <span className="muted">—</span>}</span>}</td><td>{c.email}</td>
                <td>{groupsOf(state, c.id).map((g) => <span key={g.id} className="group-chip">{g.emoji} {g.name}</span>)}</td>
              </tr>
            ))}
            <tr className="foot"><td className="muted">{state.contacts.length} contacts</td><td /><td /><td /><td /></tr>
          </tbody>
        </table>
      </div>
      {creating && <CreatePersonModal onClose={() => setCreating(false)} />}
    </div>
  )
}

export function TasksPage() {
  const state = useStore()
  const now = useNow()
  const open = state.tasks.filter((t) => !t.done).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity))
  const done = state.tasks.filter((t) => t.done)
  return (
    <div className="page">
      <PageHead icon="check" title="Tasks" action={<NewButton kind="task" label="Create task" />} />
      <div className="pad">
        <h2 className="h-sm">Open <span className="muted">{open.length}</span></h2>
        {open.length ? open.map((t) => <TaskRow key={t.id} t={t} now={now} showAccount />) : <p className="muted">No open tasks</p>}
        <h2 className="h-sm">Done <span className="muted">{done.length}</span></h2>
        {done.length ? done.map((t) => <TaskRow key={t.id} t={t} now={now} showAccount />) : <p className="muted">Nothing done yet</p>}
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
    <a className={`list-row ${focusId === m.id ? 'focused' : ''}`} href={`#/meetings/${m.id}`}>
      <Icon name="calendar" size={12} /> <span className="grow">{m.title}</span>
      {m.start <= now && now - m.start < 60 * 60 * 1000 && <span className="now">● Now</span>}
      <span className="muted">{new Date(m.start).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
    </a>
  )
  return (
    <div className="page">
      <PageHead icon="calendar" title="Meetings" action={<NewButton kind="meeting" label="Create meeting" />} />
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
  )
}

export function NotesPage({ focusId }) {
  const state = useStore()
  const focus = focusId && state.notes.find((n) => n.id === focusId)
  return (
    <div className="page">
      <PageHead icon="note" title="Notes" action={<NewButton kind="note" label="Create note" />} />
      <div className="pad split">
        <div>
          {state.notes.length ? state.notes.map((n) => (
            <a key={n.id} className={`list-row ${focusId === n.id ? 'focused' : ''}`} href={`#/notes/${n.id}`}><Icon name="note" size={12} /> <span className="grow">{n.title}</span> <span className="muted">{accName(state, n.accountId)}</span></a>
          )) : <p className="muted">No notes yet</p>}
        </div>
        {focus && <div className="panel"><h2>{focus.title}</h2>{focus.accountId && <AccLink id={focus.accountId} />}<pre className="notes">{focus.body || 'Empty note'}</pre></div>}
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

export function SettingsPage() {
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
          <input id="set-email" value={state.user.email} disabled />
          <div className="modal-foot"><button className="btn btn-primary" type="submit">Save</button></div>
        </form>
        <h2 className="h-sm">Certis, the mascot</h2>
        <MascotSetting />
        <h2 className="h-sm">Demo data</h2>
        <p className="muted">All companies and people here are synthetic. Resetting restores the sample data and clears chats.</p>
        <button className="btn" onClick={() => { if (window.confirm('Reset all demo data? Your chats and changes will be lost.')) { dispatch({ type: 'reset' }); toast('Demo data reset'); go('/chat') } }}>Reset demo data</button>
      </div>
    </div>
  )
}

export function DeletedPage() {
  const state = useStore()
  const now = useNow()
  return (
    <div className="page">
      <PageHead icon="trash" title="Deleted items" />
      <div className="pad">
        {state.deleted.length ? state.deleted.map((d) => (
          <div key={d.record.id} className="list-row">
            <span className="pill">{d.kind}</span> <span className="grow">{d.record.emoji ? `${d.record.emoji} ` : ''}{d.record.name || d.record.title}{d.reason && <span className="muted"> · {d.reason}</span>}</span>
            <span className="muted">deleted {relTime(d.at, now)}</span>
            <button className="btn btn-sm" onClick={() => { dispatch({ type: 'restoreRecord', id: d.record.id }); toast(`Restored ${d.record.name || d.record.title}`) }}>Restore</button>
          </div>
        )) : <p className="muted">Nothing has been deleted</p>}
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
        <label className="check-row"><input type="checkbox" checked={on} onChange={(e) => { setMascotEnabled(e.target.checked); toast(e.target.checked ? 'Certis will celebrate your wins' : 'Certis will stay quiet') }} /> Show Certis when I win a deal, pass a call readiness check or confirm a project team</label>
        <button className="btn btn-sm" type="button" onClick={() => celebrate({ key: 'preview', kind: 'won', title: 'Deal won!', body: 'This is how Certis cheers when you close a deal.', force: true })}>Show me</button>
      </div>
    </div>
  )
}
