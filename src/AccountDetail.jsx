import { useState } from 'react'
import { dispatch, go, openPerson, toast, useClickOutside, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { FUNDING_STAGES, HEADCOUNT_BANDS, REVENUE_BANDS, formatINR, relTime } from './lib/store.js'
import { Composer, sendMessage } from './Chat.jsx'
import { RecordModal } from './RecordModal.jsx'
import { prepPlan } from './lib/learn.js'
import { PlanResources } from './Resources.jsx'

const TABS = ['Overview', 'Contacts', 'Meetings', 'Tasks', 'Notes']

export function AccountDetail({ id }) {
  const state = useStore()
  const now = useNow()
  const a = state.accounts.find((x) => x.id === id)
  const [tab, setTab] = useState('Overview')
  const [createMenu, setCreateMenu] = useState(false)
  const [moreMenu, setMoreMenu] = useState(false)
  const [modal, setModal] = useState(null)
  const [seeMore, setSeeMore] = useState(false)
  const createRef = useClickOutside(() => setCreateMenu(false))
  const moreRef = useClickOutside(() => setMoreMenu(false))

  if (!a) return <div className="center-empty"><p>This account was deleted or doesn't exist.</p><a className="btn" href="#/accounts">Back to accounts</a></div>

  const opps = state.opportunities.filter((o) => o.accountId === id)
  const contacts = state.contacts.filter((c) => c.accountId === id)
  const meetings = state.meetings.filter((m) => m.accountId === id).sort((x, y) => x.start - y.start)
  const upcoming = meetings.filter((m) => m.start >= now - 60 * 60 * 1000)
  const tasks = state.tasks.filter((t) => t.accountId === id)
  const openTasks = tasks.filter((t) => !t.done)
  const notes = state.notes.filter((n) => n.accountId === id)
  const activity = state.activity.filter((e) => e.accountId === id)

  const copyLink = async () => { try { await navigator.clipboard.writeText(window.location.href) } catch { /* blocked */ } toast('Link copied') }
  const del = () => { dispatch({ type: 'deleteRecord', kind: 'account', id }); toast(`${a.name} moved to Deleted items`); go('/accounts') }

  return (
    <div className="detail">
      <div className="detail-main">
        <header className="topbar">
          <div className="row gap" ref={moreRef}>
            <Icon name="building" /> <span className="title-sm">{a.name}</span>
            <button className="icon-btn" aria-label="Account options" aria-expanded={moreMenu} onClick={() => setMoreMenu((m) => !m)}><Icon name="dots" /></button>
            {moreMenu && (
              <div className="menu" role="menu" style={{ top: 30, left: 40 }}>
                <button role="menuitem" className="danger" onClick={del}><Icon name="trash" /> Delete account</button>
              </div>
            )}
            <div className="tabs" role="tablist">
              {TABS.map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>{t}</button>
              ))}
            </div>
          </div>
          <div className="row gap" ref={createRef}>
            <a className="btn" href={`#/stories/${a.id}`}><Icon name="film" /> Case story</a>
            {prepPlan(state, a.id, now) && <a className="btn" href={`#/learn/prep/${a.id}`}><Icon name="book" /> Call prep</a>}
            <button className="icon-btn" aria-label="Copy link" onClick={copyLink}><Icon name="link" /></button>
            <button className="btn" aria-haspopup="menu" aria-expanded={createMenu} onClick={() => setCreateMenu((c) => !c)}><Icon name="plus" /> Create</button>
            {createMenu && (
              <div className="menu right" role="menu" style={{ top: 34 }}>
                {['contact', 'opportunity', 'task', 'note', 'meeting'].map((k) => (
                  <button key={k} role="menuitem" onClick={() => { setCreateMenu(false); setModal(k) }}>{k[0].toUpperCase() + k.slice(1)}</button>
                ))}
              </div>
            )}
          </div>
        </header>

        <div className="detail-body">
          {tab === 'Overview' && (
            <>
              <div className="acc-hero"><span className="logo-dot big">{a.name[0]}</span><h1>{a.name}</h1></div>
              <Section title="Account summary">
                {a.summary ? <p>{a.summary}</p> : (
                  <p className="muted">Account summary not generated yet. <button className="link-btn" onClick={() => sendMessage({ text: `Summarize ${a.name}`, scopeAccountId: id })}>Ask Certis to write it</button></p>
                )}
              </Section>
              <Section title="About their business">{a.about ? <p>{a.about}</p> : <p className="muted">About their business not generated yet</p>}</Section>
              <Section title="Upcoming meetings" onAll={() => setTab('Meetings')}>
                {upcoming.length ? upcoming.map((m) => <a key={m.id} className="list-row" href={`#/meetings/${m.id}`}><Icon name="calendar" size={12} /> {m.title} {m.start <= now ? <span className="now">● Now</span> : <span className="muted">{relTime(m.start, now)}</span>}</a>) : <p className="muted">No upcoming meetings</p>}
              </Section>
              <Section title="Open tasks" onAll={() => setTab('Tasks')}>
                {openTasks.length ? <>{openTasks.slice(0, 6).map((t) => <TaskRow key={t.id} t={t} now={now} />)}{openTasks.length > 6 && <button className="link-btn" onClick={() => setTab('Tasks')}>+{openTasks.length - 6} more</button>}</> : <p className="muted">No open tasks</p>}
              </Section>
              <Section title="Activity">
                {activity.map((e) => (
                  <div key={e.id} className={`activity ${e.undone ? 'undone' : ''}`}>
                    <Icon name={e.actor === 'Certis' ? 'spark' : 'person'} size={12} />
                    <span><strong>{e.actor}</strong> {e.text} <span className="muted">· {relTime(e.at, now)}</span></span>
                    {e.undo && !e.undone && <button className="link-btn" onClick={() => { dispatch({ type: 'undoActivity', id: e.id }); toast('Change undone') }}>Undo</button>}
                    {e.undone && <span className="pill">Undone</span>}
                  </div>
                ))}
              </Section>
            </>
          )}
          {tab === 'Contacts' && (
            <>
              <AddExistingPerson account={a} />
              <TabList items={contacts} empty="No contacts" onNew={() => setModal('contact')} render={(c) => <button className="list-row row-btn" key={c.id} onClick={() => openPerson(c.id)}><Icon name="person" size={12} /> {c.name} <span className="muted">{c.title} · {c.email}</span></button>} />
            </>
          )}
          {tab === 'Meetings' && <TabList items={meetings} empty="No meetings" onNew={() => setModal('meeting')} render={(m) => <a className="list-row" key={m.id} href={`#/meetings/${m.id}`}><Icon name="calendar" size={12} /> {m.title} <span className="muted">{new Date(m.start).toLocaleString('en-IN')}</span></a>} />}
          {tab === 'Tasks' && <TabList items={tasks} empty="No tasks" onNew={() => setModal('task')} render={(t) => <TaskRow key={t.id} t={t} now={now} />} />}
          {tab === 'Notes' && <TabList items={notes} empty="No notes" onNew={() => setModal('note')} render={(n) => <a className="list-row" key={n.id} href={`#/notes/${n.id}`}><Icon name="note" size={12} /> {n.title}</a>} />}
        </div>

        <div className="detail-composer">
          <Composer compact scope={a} onSend={(text, attachment) => sendMessage({ text, attachment, scopeAccountId: id })} />
        </div>
      </div>

      <aside className="detail-side" aria-label="Account details">
        <h2 className="side-h">Account details</h2>
        <Field label="Name" icon="building" value={a.name} onSave={(v) => v && dispatch({ type: 'updateAccount', id, patch: { name: v }, logText: `renamed the account to ${v}` })} />
        <div className="field"><span className="field-k"><Icon name="rings" size={12} /> Opportunities</span><span className="field-v">{opps.length ? opps.map((o) => o.name).join(', ') : <button className="link-btn muted" onClick={() => setModal('opportunity')}>Set opportunities</button>}</span></div>
        <div className="field"><span className="field-k"><Icon name="person" size={12} /> Owner</span><span className="field-v">{a.owner}</span></div>
        <Field label="Industry" icon="tag" value={a.industry.join(', ')} placeholder="Set industry" onSave={(v) => dispatch({ type: 'updateAccount', id, patch: { industry: v.split(',').map((s) => s.trim()).filter(Boolean) }, logText: `set Industry to ${v || 'empty'}` })} />
        <Field label="Headcount" icon="people" value={a.headcount} placeholder="Set headcount" options={HEADCOUNT_BANDS} onSave={(v) => dispatch({ type: 'updateAccount', id, patch: { headcount: v }, logText: `set Headcount to ${v || 'empty'}` })} />
        <Field label="Revenue" icon="rupee" value={a.revenue} placeholder="Set revenue" options={REVENUE_BANDS} onSave={(v) => dispatch({ type: 'updateAccount', id, patch: { revenue: v }, logText: `set Revenue to ${v || 'empty'}` })} />
        <Field label="Website" icon="globe" value={a.website} placeholder="Set website" onSave={(v) => dispatch({ type: 'updateAccount', id, patch: { website: v }, logText: `set Website to ${v || 'empty'}` })} />
        <div className="field"><span className="field-k"><Icon name="clock" size={12} /> Last interaction</span><span className="field-v">{a.lastInteraction ? relTime(a.lastInteraction, now) : <span className="muted">No past interactions</span>}</span></div>
        {seeMore && (
          <>
            <Field label="LinkedIn" icon="at" value={a.linkedin} placeholder="Set LinkedIn" onSave={(v) => dispatch({ type: 'updateAccount', id, patch: { linkedin: v }, logText: `set LinkedIn to ${v || 'empty'}` })} />
            <Field label="Last funding" icon="chart" value={a.lastFunding} placeholder="Set last funding" options={FUNDING_STAGES} onSave={(v) => dispatch({ type: 'updateAccount', id, patch: { lastFunding: v }, logText: `set Last funding to ${v || 'empty'}` })} />
            <div className="field"><span className="field-k"><Icon name="calendar" size={12} /> Created</span><span className="field-v">{relTime(a.createdAt, now)}</span></div>
          </>
        )}
        <button className="link-btn muted" onClick={() => setSeeMore((s) => !s)} aria-expanded={seeMore}>{seeMore ? 'See less' : 'See more'}</button>

        <SideList title="Opportunities" items={opps} empty="No opportunities" render={(o) => <div key={o.id} className="list-row opp-row"><Icon name="rings" size={12} /> {o.name} <span className="muted">{o.stage} · {formatINR(o.value)}</span><PlanResources opp={o} className="link-btn" /></div>} onAll={() => go('/opportunities')} />
        <SideList title="Contacts" items={contacts} empty="No contacts" render={(c) => <button key={c.id} className="list-row row-btn" onClick={() => openPerson(c.id)}><Icon name="person" size={12} /> {c.name}</button>} onAll={() => setTab('Contacts')} />
        <SideList title="Meetings" items={meetings} empty="No meetings" render={(m) => <a key={m.id} className="list-row" href={`#/meetings/${m.id}`}><Icon name="calendar" size={12} /> {m.title}</a>} onAll={() => setTab('Meetings')} />
        <SideList title="Tasks" items={tasks} empty="No tasks" render={(t) => <div key={t.id} className="list-row"><Icon name="check" size={12} /> <span className={t.done ? 'strike' : ''}>{t.title}</span></div>} onAll={() => setTab('Tasks')} />
        <SideList title="Notes" items={notes} empty="No notes" render={(n) => <a key={n.id} className="list-row" href={`#/notes/${n.id}`}><Icon name="note" size={12} /> {n.title}</a>} onAll={() => setTab('Notes')} />
      </aside>
      {modal && <RecordModal kind={modal} accountId={id} onClose={() => setModal(null)} />}
    </div>
  )
}

// Link a person who is already in Certis (but not on any account) to this account.
function AddExistingPerson({ account }) {
  const state = useStore()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useClickOutside(() => setOpen(false))
  const pool = state.contacts.filter((c) => c.accountId !== account.id && (!q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase())))
  const add = (c) => {
    dispatch({ type: 'updateContact', id: c.id, patch: { accountId: account.id, company: '' }, logText: `added ${c.name} to ${account.name}` })
    toast(`${c.name} added to ${account.name}`)
    setOpen(false); setQ('')
  }
  return (
    <div className="rel add-existing" ref={ref}>
      <button className="btn btn-sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon name="personPlus" size={12} /> Add existing person</button>
      {open && (
        <div className="menu" role="listbox" aria-label="People to add" style={{ top: 28, left: 0, width: 260 }}>
          <input className="menu-search" autoFocus aria-label="Search people" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          {pool.length ? pool.slice(0, 8).map((c) => (
            <button key={c.id} role="option" aria-selected="false" onClick={() => add(c)}>{c.name} <span className="muted truncate">{c.company || state.accounts.find((x) => x.id === c.accountId)?.name || ''}</span></button>
          )) : <div className="empty-mini muted">No one else to add</div>}
        </div>
      )}
    </div>
  )
}

function Section({ title, onAll, children }) {
  return (
    <section className="section">
      <div className="section-h"><h2>{title}</h2>{onAll && <button className="link-btn" onClick={onAll}>See all</button>}</div>
      {children}
    </section>
  )
}

function SideList({ title, items, empty, render, onAll }) {
  return (
    <section className="side-section">
      <div className="section-h"><h3>{title}</h3>{onAll && <button className="link-btn" onClick={onAll}>See all</button>}</div>
      {items.length ? items.slice(0, 4).map(render) : <p className="muted">{empty}</p>}
    </section>
  )
}

function TabList({ items, empty, onNew, render }) {
  return (
    <div className="tab-list">
      <div className="row between"><span className="muted">{items.length} item{items.length === 1 ? '' : 's'}</span><button className="btn btn-sm" onClick={onNew}><Icon name="plus" size={12} /> New</button></div>
      {items.length ? items.map(render) : <p className="muted">{empty}</p>}
    </div>
  )
}

export function TaskRow({ t, now, showAccount }) {
  const state = useStore()
  const acc = showAccount && state.accounts.find((a) => a.id === t.accountId)
  return (
    <label className="task-row">
      <input type="checkbox" checked={t.done} onChange={() => dispatch({ type: 'toggleTask', id: t.id })} aria-label={`Mark "${t.title}" ${t.done ? 'not done' : 'done'}`} />
      <span className={t.done ? 'strike' : ''}>{t.title}</span>
      {acc && <a className="entity small" href={`#/accounts/${acc.id}`}>{acc.name}</a>}
      {t.source === 'chat' && <span className="pill">from chat</span>}
      {t.due && <span className={`muted due ${!t.done && t.due < now ? 'overdue' : ''}`}>{t.due < now ? 'due ' : 'due '}{relTime(t.due, now)}</span>}
    </label>
  )
}

function Field({ label, icon, value, placeholder, options, onSave }) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(value || '')
  const save = () => { setEditing(false); if ((v || '') !== (value || '')) { onSave(v.trim()); toast(`${label} saved`) } }
  return (
    <div className="field">
      <span className="field-k"><Icon name={icon} size={12} /> {label}</span>
      {editing ? (
        options ? (
          <select autoFocus aria-label={label} value={v} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()}>
            <option value="">—</option>{options.map((o) => <option key={o}>{o}</option>)}
          </select>
        ) : (
          <input autoFocus aria-label={label} value={v} onChange={(e) => setV(e.target.value)} onBlur={save}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { setV(value || ''); setEditing(false) } }} />
        )
      ) : (
        <button className={`field-v link-btn ${value ? '' : 'muted'}`} onClick={() => { setV(value || ''); setEditing(true) }} aria-label={`Edit ${label}`}>
          {value || placeholder}
        </button>
      )}
    </div>
  )
}
