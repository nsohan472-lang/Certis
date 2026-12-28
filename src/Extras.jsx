// Full-page search, Messages (the approval queue), Duplicates, Dashboards and Invite members.
import { useState } from 'react'
import { DashTabs } from './Cycles.jsx'
import { KeyReports } from './Reports.jsx'
import { dispatch, go, openPerson, toast, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { PageHero, shortINR } from './Flair.jsx'
import { Modal } from './Accounts.jsx'
import { Avatar, CreatePersonModal } from './Person.jsx'
import { STAGES, formatINR, relTime, uid } from './lib/store.js'
import { contactCompany, findDuplicates, groupMembers, groupStats, groupsOf, searchCompanies, searchPeople } from './lib/people.js'

function Head({ icon, title, lead, children }) {
  return <header className="topbar"><div className="row gap"><Icon name={icon} /> <h1 className="title-sm">{title}</h1>{lead}</div>{children}</header>
}

// ---------- search ----------
export function SearchPage({ initial = '' }) {
  const state = useStore()
  const [q, setQ] = useState(initial)
  const [tab, setTab] = useState('People')
  const [groupId, setGroupId] = useState('')
  const [creating, setCreating] = useState(false)
  const people = searchPeople(state, q, groupId)
  const companies = searchCompanies(state, q)
  const update = (v) => { setQ(v); window.history.replaceState(null, '', `#/search/${encodeURIComponent(v)}`) }
  const createCompany = () => {
    const id = uid('acc')
    dispatch({ type: 'createAccount', id, name: q.trim() })
    toast(`Created ${q.trim()}`)
    go(`/accounts/${id}`)
  }
  const list = tab === 'People' ? people : companies
  return (
    <div className="page">
      <header className="topbar search-top">
        <Icon name="search" />
        <input className="bare-input" autoFocus aria-label="Search people and companies" placeholder="Search people and companies…" value={q} onChange={(e) => update(e.target.value)} />
        {q && <button className="icon-btn" aria-label="Clear" onClick={() => update('')}><Icon name="x" /></button>}
      </header>
      <div className="toolbar">
        <div className="tabs" role="tablist">
          {['People', 'Companies'].map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>{t} <span className="muted">{t === 'People' ? people.length : companies.length}</span></button>
          ))}
        </div>
        {tab === 'People' && (
          <select className="inline-select" aria-label="Search in" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">All contacts</option>
            {state.groups.map((g) => <option key={g.id} value={g.id}>{g.emoji} {g.name}</option>)}
          </select>
        )}
      </div>
      <div className="pad">
        {!q.trim() ? <p className="muted">Type a name, email, company or tag.</p> : list.length ? (
          tab === 'People' ? people.map((c) => (
            <button key={c.id} className="result-row" onClick={() => openPerson(c.id, groupId || null)}>
              <Avatar name={c.name} size={26} />
              <span className="grow"><strong>{c.name}</strong><br /><span className="muted">{[c.title, contactCompany(state, c), c.email].filter(Boolean).join(' · ')}</span></span>
              {groupsOf(state, c.id).map((g) => <span key={g.id} className="group-chip">{g.emoji} {g.name}</span>)}
            </button>
          )) : companies.map((a) => {
            const n = state.contacts.filter((c) => c.accountId === a.id).length
            return (
              <a key={a.id} className="result-row" href={`#/accounts/${a.id}`}>
                <span className="logo-dot big">{a.name[0]}</span>
                <span className="grow"><strong>{a.name}</strong><br /><span className="muted">{n} {n === 1 ? 'person' : 'people'}{a.website ? ` · ${a.website}` : ''}</span></span>
              </a>
            )
          })
        ) : (
          <div className="center-empty">
            <Icon name="search" size={26} />
            <strong>No results</strong>
            <p className="muted">We couldn't find any {tab === 'People' ? 'person' : 'company'} matching "{q.trim()}".</p>
            <button className="btn btn-primary" onClick={() => (tab === 'People' ? setCreating(true) : createCompany())}>Create "{q.trim()}"</button>
          </div>
        )}
      </div>
      {creating && <CreatePersonModal defaultName={q.trim()} defaultGroupId={groupId} onClose={() => setCreating(false)} />}
    </div>
  )
}

// ---------- messages (approval queue) ----------
export function MessagesPage() {
  const state = useStore()
  const now = useNow()
  const [tab, setTab] = useState('pending')
  const [confirmAll, setConfirmAll] = useState(false)
  const by = (s) => state.outbox.filter((d) => d.status === s)
  const pending = by('pending')
  const ready = pending.filter((d) => d.body.trim())
  const list = by(tab)
  const name = (id) => state.contacts.find((c) => c.id === id)?.name || 'Deleted person'
  const later = (d) => d.sendAt && d.sendAt > now
  const when = (ts) => new Date(ts).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  const approveAll = () => {
    dispatch(ready.map((d) => ({ type: 'approveDraft', id: d.id })))
    const left = pending.length - ready.length
    const sched = ready.filter(later).length
    const now_ = ready.length - sched
    const parts = [now_ && `${now_} sent (simulated)`, sched && `${sched} scheduled`].filter(Boolean).join(', ')
    toast(`${ready.length} message${ready.length === 1 ? '' : 's'} approved: ${parts}${left ? `. ${left} with an empty message stayed in the queue.` : ''}`)
    setConfirmAll(false)
  }
  return (
    <div className="page">
      <Head icon="inbox" title="Messages">
        {pending.length > 1 && <button className="btn btn-primary" disabled={!ready.length} onClick={() => setConfirmAll(true)}>Approve all ({ready.length})</button>}
      </Head>
      <div className="toolbar">
        <div className="tabs" role="tablist">
          {[['pending', 'Awaiting approval'], ['scheduled', 'Scheduled'], ['sent', 'Sent'], ['discarded', 'Discarded']].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l} <span className="muted">{by(k).length}</span></button>
          ))}
        </div>
      </div>
      <div className="pad">
        <p className="info-bar"><span className="spark">✳</span> Certis never sends a message on its own. Every draft waits here until a person approves it, and each send is logged on the person's record. Drafts with a send time go out at that time once approved; reminder rules and greetings are set in <a href="#/outreach">Outreach</a>.</p>
        {list.length ? list.map((d) => (
          <article key={d.id} className={`draft status-${d.status}`} aria-label={`${d.channel === 'email' ? 'Email' : 'WhatsApp'} to ${name(d.contactId)}`}>
            <div className="draft-head">
              <Icon name={d.channel === 'email' ? 'mail' : 'whatsapp'} size={13} />
              <button className="link-btn" onClick={() => openPerson(d.contactId, d.groupId)}>{name(d.contactId)}</button>
              <span className="muted">{d.to}</span>
              <span className="pill">{d.status === 'pending' ? `drafted by ${d.createdBy} ${relTime(d.createdAt, now)}` : d.status === 'sent' ? `sent ${relTime(d.sentAt, now)} · approved by ${d.approvedBy}` : d.status === 'scheduled' ? `goes out ${when(d.sendAt)} · approved by ${d.approvedBy}` : 'discarded'}</span>
              {d.kind === 'reminder' && <span className="pill or-kind">Automatic reminder</span>}
              {d.kind === 'festive' && <span className="pill or-kind festive">Festive greeting</span>}
            </div>
            {d.status === 'pending' && later(d) && <p className="or-sendat"><Icon name="clock" size={11} /> Goes out {when(d.sendAt)} once approved.</p>}
            {d.status === 'pending' ? (
              <>
                {d.channel === 'email' && <input aria-label={`Subject for ${name(d.contactId)}`} value={d.subject} onChange={(e) => dispatch({ type: 'updateDraft', id: d.id, patch: { subject: e.target.value } })} />}
                <textarea aria-label={`Message to ${name(d.contactId)}`} rows={5} value={d.body} onChange={(e) => dispatch({ type: 'updateDraft', id: d.id, patch: { body: e.target.value } })} />
                <div className="row gap">
                  <button className="btn btn-primary btn-sm" disabled={!d.body.trim()} onClick={() => { dispatch({ type: 'approveDraft', id: d.id }); toast(later(d) ? `Approved. It goes to ${name(d.contactId)} ${when(d.sendAt)}.` : `Sent to ${name(d.contactId)} (simulated)`) }}>{later(d) ? 'Approve & schedule' : <>Approve &amp; send</>}</button>
                  <button className="btn btn-sm" onClick={() => { dispatch({ type: 'discardDraft', id: d.id }); toast('Draft discarded') }}>Discard</button>
                </div>
              </>
            ) : (
              <>{d.subject && <div className="draft-row"><span className="muted">Subject</span> {d.subject}</div>}<pre className="draft-body">{d.body}</pre>
                {d.status === 'scheduled' && <div className="row gap"><button className="btn btn-sm" onClick={() => { dispatch({ type: 'unscheduleDraft', id: d.id }); toast('Back in Awaiting approval. It won’t go out until approved again.') }}>Cancel the schedule</button></div>}</>
            )}
          </article>
        )) : (
          <div className="empty-block"><Icon name="inbox" size={22} /><strong>{tab === 'pending' ? 'Nothing waiting for approval' : tab === 'sent' ? 'Nothing sent yet' : tab === 'scheduled' ? 'Nothing scheduled' : 'Nothing discarded'}</strong>
            {tab === 'pending' && <span className="muted">Use Email all in a group, or Email on a person, to draft messages.</span>}</div>
        )}
      </div>
      {confirmAll && (
        <Modal title={`Send ${ready.length} message${ready.length === 1 ? '' : 's'}?`} icon="mail" onClose={() => setConfirmAll(false)}>
          <p>These go to:</p>
          {pending.length > ready.length && <p className="warn">{pending.length - ready.length} draft{pending.length - ready.length === 1 ? ' has' : 's have'} an empty message and will stay in the queue.</p>}
          <ul className="compact-list">{ready.map((d) => <li key={d.id}>{name(d.contactId)} <span className="muted">{d.to}</span></li>)}</ul>
          {ready.some(later) && <p>{ready.filter(later).length} of them {ready.filter(later).length === 1 ? 'has' : 'have'} a send time and will wait under Scheduled until then.</p>}
          <p className="muted">Sending is simulated in this prototype. Each send is logged on the person.</p>
          <div className="modal-foot"><button className="btn btn-ghost" onClick={() => setConfirmAll(false)}>Cancel</button><button className="btn btn-primary" onClick={approveAll}>Approve &amp; send all</button></div>
        </Modal>
      )}
    </div>
  )
}

// ---------- duplicates ----------
export function DuplicatesPage() {
  const state = useStore()
  const now = useNow()
  const pairs = findDuplicates(state)
  const rows = (c) => [
    ['Email', [c.email, ...(c.altEmails || [])].filter(Boolean).join(', ')], ['Phone', c.phone], ['Company', contactCompany(state, c)],
    ['Job title', c.title], ['Groups', groupsOf(state, c.id).map((g) => `${g.emoji} ${g.name}`).join(', ')], ['Created', relTime(c.createdAt, now)],
  ]
  return (
    <div className="page">
      <Head icon="copy" title="Duplicates" />
      <div className="pad">
        <PageHero compact art="puzzle" color="#ea580c" kicker="Records" title={pairs.length ? `${pairs.length} possible duplicate${pairs.length === 1 ? '' : 's'} to tidy up` : 'No duplicates. Your records are clean'}
          stats={[{ label: 'To review', value: pairs.length }, { label: 'People', value: state.contacts.length }]} />
        <p className="muted">Certis flags people who share an email (in any case), or have the same name and company. Merging keeps the left record, fills its empty fields from the right one, and moves groups, notes, tasks and messages across. The merged-away record goes to Deleted items.</p>
        {pairs.length ? pairs.map(({ key, keep, drop, reason }) => (
          <section key={key} className="dup-card" aria-label={`Possible duplicate: ${keep.name} and ${drop.name}`}>
            <div className="row gap"><span className="pill">{reason}</span><span className="grow" />
              <button className="btn btn-sm" onClick={() => { dispatch({ type: 'dismissDuplicate', key }); toast('Marked as not a duplicate') }}>Not a duplicate</button>
              <button className="btn btn-primary btn-sm" onClick={() => { dispatch({ type: 'mergeContacts', keepId: keep.id, dropId: drop.id }); toast(`Merged ${drop.name} into ${keep.name}`, { label: 'Open', onClick: () => openPerson(keep.id) }) }}>Merge into {keep.name}</button>
            </div>
            <div className="dup-cols">
              {[keep, drop].map((c, i) => (
                <div key={c.id} className="dup-col">
                  <div className="row gap-sm"><Avatar name={c.name} size={22} /> <strong>{c.name}</strong> <span className="muted">{i === 0 ? '(kept)' : '(merged away)'}</span></div>
                  {rows(c).map(([k, v]) => <div key={k} className="dup-row"><span className="muted">{k}</span><span>{v || '—'}</span></div>)}
                </div>
              ))}
            </div>
          </section>
        )) : <div className="empty-block"><Icon name="check" size={22} /><strong>No duplicates found</strong><span className="muted">You're all clear.</span></div>}
      </div>
    </div>
  )
}

// ---------- dashboards ----------
export function DashboardsPage() {
  const state = useStore()
  const now = useNow()
  const pipelines = state.groups.filter((g) => g.statuses.length)
  const [groupId, setGroupId] = useState(pipelines[0]?.id || '')
  const g = state.groups.find((x) => x.id === groupId)
  const stats = g ? groupStats(state, g) : []
  const maxCount = Math.max(1, ...stats.map((s) => s.count))
  const maxValue = Math.max(1, ...stats.map((s) => s.value))
  const week = state.interactions.filter((i) => i.at >= now - 7 * 24 * 3600 * 1000)
  const pending = state.outbox.filter((d) => d.status === 'pending').length
  const oppByStage = STAGES.map((s) => ({ s, v: state.opportunities.filter((o) => o.stage === s).reduce((n, o) => n + o.value, 0) }))
  const maxOpp = Math.max(1, ...oppByStage.map((o) => o.v))
  const openValue = g ? stats.filter((s) => !/closed/i.test(s.status)).reduce((n, s) => n + s.value, 0) : 0
  return (
    <div className="page">
      <Head icon="chart" title="Dashboards" lead={<DashTabs active="overview" />}>
        <select className="inline-select" aria-label="Group" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          {pipelines.map((p) => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
        </select>
      </Head>
      <div className="pad">
        <PageHero art="chart" color="#4f46e5" kicker="Insights" title="Your sales at a glance" sub="Pick a report to dig in. Every chart has a table view and filters."
          stats={[
            { label: 'Open pipeline', value: state.opportunities.filter((o) => o.stage !== 'Won' && o.stage !== 'Lost').reduce((n, o) => n + o.value, 0), format: shortINR },
            { label: 'Won in Certis', value: state.opportunities.filter((o) => o.stage === 'Won').reduce((n, o) => n + o.value, 0), format: shortINR },
            { label: 'Touchpoints this week', value: week.length },
            { label: 'Waiting for approval', value: pending, href: '#/messages' },
          ]} />
        <KeyReports />
        <h2 className="h-sm dash-group-h">Group pipeline and activity</h2>
        <div className="kpis">
          <div className="kpi"><span className="muted">People in {g?.name || 'group'}</span><strong>{g ? groupMembers(state, g).length : 0}</strong></div>
          <div className="kpi"><span className="muted">Open deal value</span><strong>{formatINR(openValue)}</strong></div>
          <div className="kpi"><span className="muted">Interactions, last 7 days</span><strong>{week.length}</strong></div>
          <a className="kpi" href="#/messages"><span className="muted">Awaiting your approval</span><strong>{pending}</strong></a>
        </div>
        <div className="dash-grid">
          <section className="panel" aria-label="People by status">
            <h2 className="h-sm">People by status</h2>
            {stats.map((s) => <Bar key={s.status} label={s.status} value={s.count} max={maxCount} text={String(s.count)} />)}
          </section>
          <section className="panel" aria-label="Deal value by status">
            <h2 className="h-sm">Deal value by status</h2>
            {stats.map((s) => <Bar key={s.status} label={s.status} value={s.value} max={maxValue} text={formatINR(s.value)} />)}
          </section>
          <section className="panel" aria-label="Opportunities by stage">
            <h2 className="h-sm">Opportunities by stage</h2>
            {oppByStage.map((o) => <Bar key={o.s} label={o.s} value={o.v} max={maxOpp} text={formatINR(o.v)} />)}
          </section>
          <section className="panel" aria-label="Activity this week">
            <h2 className="h-sm">Activity this week</h2>
            {['email', 'whatsapp', 'call'].map((k) => {
              const n = week.filter((i) => i.kind === k).length
              return <Bar key={k} label={k === 'email' ? 'Emails sent' : k === 'whatsapp' ? 'WhatsApp sent' : 'Calls logged'} value={n} max={Math.max(1, week.length)} text={String(n)} />
            })}
          </section>
        </div>
      </div>
    </div>
  )
}

function Bar({ label, value, max, text }) {
  return (
    <div className="bar-row">
      <span className="bar-label truncate">{label}</span>
      <span className="bar-track"><span className="bar-fill" style={{ width: `${Math.round((value / max) * 100)}%` }} /></span>
      <span className="bar-val">{text}</span>
    </div>
  )
}

// ---------- invite ----------
export function InviteModal({ onClose }) {
  const state = useStore()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('Member')
  const [err, setErr] = useState('')
  const submit = (e) => {
    e.preventDefault()
    const v = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { setErr('Enter a work email like name@company.in'); return }
    if (state.team.some((m) => m.email === v)) { setErr(`${v} is already on the team`); return }
    dispatch({ type: 'inviteMember', email: v, role })
    toast(`Invitation recorded for ${v}`)
    setEmail('')
  }
  return (
    <Modal title="Invite members" icon="personPlus" onClose={onClose}>
      <form onSubmit={submit} className="form" noValidate>
        <label className="field-label" htmlFor="inv-email">Work email</label>
        <div className="row gap">
          <input id="inv-email" autoFocus value={email} onChange={(e) => { setEmail(e.target.value); setErr('') }} placeholder="name@company.in" />
          <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} style={{ width: 110 }}><option>Member</option><option>Admin</option></select>
          <button className="btn btn-primary" type="submit">Invite</button>
        </div>
        {err && <p className="error" role="alert">{err}</p>}
      </form>
      <h3 className="h-sm">Team</h3>
      {state.team.map((m) => (
        <div key={m.email} className="list-row"><Avatar name={m.name} size={20} /> <span className="grow">{m.name} <span className="muted">{m.email}</span></span><span className="pill">{m.role}</span>{m.status === 'invited' && <span className="pill">Invited</span>}</div>
      ))}
      <p className="fine">No email is sent in this prototype; the invite is recorded only.</p>
    </Modal>
  )
}
