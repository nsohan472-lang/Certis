// Outreach: automatic reminders to clients, festive greetings, and who receives what.
// Certis drafts on its own; every message waits in Messages for a person to approve it.
import { useEffect, useMemo, useState } from 'react'
import { dispatch, go, toast, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { Modal } from './Accounts.jsx'
import { relTime } from './lib/store.js'
import { contactCompany } from './lib/people.js'
import {
  AUDIENCES, FESTIVAL, FESTIVALS, RULES, audienceFor, campaignStats, defaultSendAt, festDay, festivalTemplate,
  fill, optedOut, outreachOf, pitchWarning, regionOf, cityOf, relationOf, reminderPlan, ruleOf, varsFor,
} from './lib/outreach.js'

const DAY = 24 * 3600 * 1000
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const fmtDay = (ts) => new Date(ts).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
const fmtWhen = (ts) => new Date(ts).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const daysAway = (ts, now) => {
  const a = new Date(now); a.setHours(0, 0, 0, 0)
  const n = Math.round((ts - a.getTime()) / DAY)
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 0 ? `${-n} days ago` : `in ${n} days`
}
const toLocalInput = (ts) => { const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16) }
const PLACEHOLDERS = '{first} first name, {company} company, {me} your name'

function Tabs({ tab }) {
  return (
    <nav className="row gap-sm or-tabs" aria-label="Outreach views">
      {[['reminders', 'Automatic reminders', '#/outreach'], ['festivals', 'Festive greetings', '#/outreach/festivals'], ['people', 'Who gets what', '#/outreach/people']].map(([k, l, href]) => (
        <a key={k} className={`tab ${tab === k ? 'active' : ''}`} aria-current={tab === k ? 'page' : undefined} href={href}>{l}</a>
      ))}
    </nav>
  )
}

function Bar({ tab, children }) {
  return (
    <header className="topbar">
      <div className="row gap"><Icon name="mail" /> <h1 className="title-sm">Outreach</h1><Tabs tab={tab} /></div>
      {children}
    </header>
  )
}

function Switch({ on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={`or-switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)}>
      <span className="or-knob" aria-hidden="true" /><span className="sr-only">{label}</span>
    </button>
  )
}

const STATUS_TEXT = {
  due: ['Drafting now', 'watch'],
  pending: ['Draft waiting for approval', 'long'],
  scheduled: ['Approved, scheduled', 'ok'],
  sent: ['Sent', 'ok'],
  discarded: ['Discarded', 'unknown'],
  blocked: ['Skipped', 'unknown'],
  upcoming: ['Coming up', 'unknown'],
}

// The automation pass runs while Certis is open: it drafts due reminders and sends approved
// messages whose time has come. It never sends anything that a person has not approved.
export function OutreachRunner() {
  useEffect(() => {
    const run = () => dispatch({ type: 'runOutreach' })
    run()
    const id = setInterval(run, 30000)
    return () => clearInterval(id)
  }, [])
  return null
}

// ---------- #/outreach ----------
export function OutreachPage({ tab = 'reminders' }) {
  if (tab === 'festivals') return <FestivalsTab />
  if (tab === 'people') return <PeopleTab />
  return <RemindersTab />
}

function RemindersTab() {
  const state = useStore()
  const now = useNow()
  const [editing, setEditing] = useState(null)
  const O = outreachOf(state)
  const rules = RULES.map((r) => ruleOf(state, r.key))
  const plan = reminderPlan(state, now).filter((p) => p.at <= now + 14 * DAY || p.draft?.status === 'pending' || p.draft?.status === 'scheduled')
  const reminders = state.outbox.filter((d) => d.kind === 'reminder')
  const waiting = reminders.filter((d) => d.status === 'pending').length
  const scheduled = reminders.filter((d) => d.status === 'scheduled').length
  const sent30 = reminders.filter((d) => d.status === 'sent' && d.sentAt >= now - 30 * DAY).length
  const soon = plan.filter((p) => !p.draft && !p.blocked && p.at > now && p.at <= now + 7 * DAY).length
  const onCount = rules.filter((r) => r.on).length
  const headline = !onCount ? 'Automatic reminders are off'
    : waiting ? `${plural(waiting, 'reminder')} waiting for your approval${soon ? `, ${soon} more this week` : ''}`
      : soon ? `${plural(soon, 'reminder')} coming up this week` : 'No reminders due this week'
  const statusOf = (p) => (p.blocked ? 'blocked' : p.draft ? p.draft.status : p.at <= now ? 'due' : 'upcoming')
  const draftNow = (p) => {
    dispatch({ type: 'draftReminderNow', source: p.source })
    toast(`Drafted the ${ruleOf(state, p.rule).label.toLowerCase()} for ${p.contact.name}. It waits in Messages for approval${p.sendAt ? `, then goes out ${fmtWhen(p.sendAt)}` : ''}.`, { label: 'Review', onClick: () => go('/messages') })
  }
  return (
    <div className="page">
      <Bar tab="reminders"><a className="btn btn-sm" href="#/messages"><Icon name="inbox" size={12} /> Messages{waiting ? ` (${waiting})` : ''}</a></Bar>
      <div className="pad or-page">
        <section className="cy-hero">
          <h2 className="cy-title">{headline}</h2>
          <p className="muted">Certis watches your meetings and deals, and drafts reminder emails to clients when they are due. Nothing reaches a client until a person approves it in Messages. Approved reminders with a send time go out at that time.</p>
          <div className="kpis">
            <div className="kpi"><span className="muted">Rules on</span><strong>{onCount} of {rules.length}</strong></div>
            <div className="kpi"><span className="muted">Waiting for approval</span><strong>{waiting}</strong></div>
            <div className="kpi"><span className="muted">Scheduled to go out</span><strong>{scheduled}</strong></div>
            <div className="kpi"><span className="muted">Sent, last 30 days</span><strong>{sent30}</strong></div>
          </div>
        </section>

        <section className="panel" aria-labelledby="or-rules-h">
          <h3 id="or-rules-h" className="h-sm">Reminder rules</h3>
          <div className="or-rules">
            {rules.map((r) => (
              <article key={r.key} className={`or-rule ${r.on ? '' : 'off'}`} aria-label={r.label}>
                <div className="row gap"><Icon name={r.icon} size={14} /><strong className="grow">{r.label}</strong><Switch on={r.on} label={`${r.label} ${r.on ? 'on' : 'off'}`} onChange={(on) => { dispatch({ type: 'setRule', key: r.key, patch: { on } }); toast(`${r.label} turned ${on ? 'on' : 'off'}`) }} /></div>
                <p className="muted">{r.what}</p>
                <div className="row gap-sm or-param">
                  <label htmlFor={`or-${r.key}`}>{r.param.label}</label>
                  <select id={`or-${r.key}`} value={r.value} disabled={!r.on} onChange={(e) => dispatch({ type: 'setRule', key: r.key, patch: { value: Number(e.target.value) } })}>
                    {r.param.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                  <span>{r.param.unit}</span>
                </div>
                <div className="row gap-sm"><button className="btn btn-sm" onClick={() => setEditing(r.key)}>Edit the email</button>{r.edited && <span className="pill">Edited</span>}</div>
              </article>
            ))}
          </div>
          <label className="check-row or-notify">
            <input type="checkbox" checked={O.notify} onChange={(e) => dispatch({ type: 'setOutreachNotify', on: e.target.checked })} />
            <span><strong>Notify the team</strong> <span className="muted">Post in Notifications when Certis drafts reminders and when a scheduled message goes out.</span></span>
          </label>
        </section>

        <section className="panel" aria-labelledby="or-plan-h">
          <h3 id="or-plan-h" className="h-sm">Due now and the next 14 days</h3>
          {plan.length ? (
            <div className="table-wrap">
              <table className="cy-table">
                <thead><tr><th>When</th><th>Reminder</th><th>To</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
                <tbody>
                  {plan.map((p) => {
                    const st = statusOf(p)
                    const [txt, cls] = STATUS_TEXT[st]
                    return (
                      <tr key={p.source}>
                        <td>{p.at <= now ? 'Due now' : fmtDay(p.at)}<div className="muted fine-inline">{p.sendAt ? `Goes out ${fmtWhen(p.sendAt)}` : 'Goes out on approval'}</div></td>
                        <td>{ruleOf(state, p.rule).label}<div className="muted fine-inline">{p.label}</div></td>
                        <td>{p.contact.name}<div className="muted fine-inline">{contactCompany(state, p.contact) || p.contact.email}</div></td>
                        <td><span className={`cy-status ${cls}`}>{txt}{st === 'scheduled' && p.draft?.sendAt ? ` for ${fmtWhen(p.draft.sendAt)}` : ''}</span>{p.blocked && <div className="muted fine-inline">{p.blocked}</div>}</td>
                        <td>
                          {st === 'upcoming' && <button className="btn btn-sm" onClick={() => draftNow(p)}>Draft now<span className="sr-only"> for {p.contact.name}</span></button>}
                          {(st === 'pending' || st === 'scheduled') && <a className="btn btn-sm btn-ghost" href="#/messages">Review</a>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : <div className="empty-block"><strong>Nothing due in the next 14 days</strong><span className="muted">{onCount ? 'Reminders appear here when a meeting is booked or a deal goes quiet.' : 'Turn on a rule above to start.'}</span></div>}
        </section>
      </div>
      {editing && <RuleEditor ruleKey={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function RuleEditor({ ruleKey, onClose }) {
  const state = useStore()
  const r = ruleOf(state, ruleKey)
  const [subject, setSubject] = useState(r.subject)
  const [body, setBody] = useState(r.body)
  const sample = state.contacts.find((c) => c.id === 'con_ravi') || state.contacts.find((c) => c.email)
  const vars = sample ? varsFor(state, sample, { deal: 'Dealer CRM rollout', meeting: 'Rollout plan review', date: fmtDay(Date.now() + DAY), time: '11:00 am' }) : {}
  const save = () => {
    if (!subject.trim() || !body.trim()) return
    dispatch({ type: 'setRule', key: ruleKey, patch: { subject, body } })
    toast(`Saved the ${r.label.toLowerCase()} email. New reminders use it.`)
    onClose()
  }
  return (
    <Modal title={`Edit: ${r.label}`} icon="mail" onClose={onClose}>
      <div className="or-editor">
        <label className="field-label" htmlFor="re-subject">Subject</label>
        <input id="re-subject" value={subject} onChange={(e) => setSubject(e.target.value)} aria-invalid={!subject.trim()} />
        <label className="field-label" htmlFor="re-body">Email</label>
        <textarea id="re-body" rows={8} value={body} onChange={(e) => setBody(e.target.value)} aria-invalid={!body.trim()} />
        <p className="muted fine">Placeholders: {PLACEHOLDERS}, {'{deal}'} deal name{ruleKey === 'meeting' ? ', {meeting}, {date}, {time}' : ''}.</p>
        {(!subject.trim() || !body.trim()) && <p className="error" role="alert">The subject and the email can't be empty.</p>}
        {sample && <div className="or-preview" aria-label="Preview"><div className="muted fine">Preview for {sample.name}</div><strong>{fill(subject, vars)}</strong><pre className="draft-body">{fill(body, vars)}</pre></div>}
      </div>
      <div className="modal-foot">
        {r.edited && <button className="btn btn-ghost" onClick={() => { dispatch({ type: 'resetRule', key: ruleKey }); toast('Back to the default email'); onClose() }}>Use the default</button>}
        <span className="grow" />
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={!subject.trim() || !body.trim()} onClick={save}>Save</button>
      </div>
    </Modal>
  )
}

// ---------- #/outreach/festivals ----------
function FestTags({ f }) {
  return (
    <span className="row gap-sm wrap">
      {f.tags.includes('india') && <span className="pill or-tag india">Indian</span>}
      {f.tags.includes('global') && <span className="pill or-tag global">International</span>}
      {f.regions ? <span className="pill">{f.regions.length > 3 ? `${f.regions.slice(0, 3).join(', ')} and more` : f.regions.join(', ')}</span> : <span className="pill">Nationwide</span>}
    </span>
  )
}

function DateNote({ f }) {
  if (f.approx) return <span className="or-datenote"><Icon name="eye" size={11} /> Approximate date. {f.note}</span>
  if (f.variable) return <span className="or-datenote"><Icon name="clock" size={11} /> Set by the moon, so it can move by a day. {f.note || 'Confirm with a local calendar.'}</span>
  return f.note ? <span className="muted fine-inline">{f.note}</span> : null
}

function FestivalsTab() {
  const state = useStore()
  const now = useNow()
  const [kind, setKind] = useState('all')
  const [range, setRange] = useState('90')
  const O = outreachOf(state)
  const start = new Date(now); start.setHours(0, 0, 0, 0)
  const list = FESTIVALS.filter((f) => (kind === 'all' || f.tags.includes(kind)) && festDay(f) >= start.getTime() && (range === 'year' || festDay(f) <= start.getTime() + 90 * DAY))
  const next = FESTIVALS.find((f) => festDay(f) >= start.getTime())
  const campaignsFor = (key) => O.campaigns.filter((c) => c.festKey === key)
  return (
    <div className="page">
      <Bar tab="festivals" />
      <div className="pad or-page">
        <section className="cy-hero">
          <h2 className="cy-title">{next ? `Next: ${next.name}, ${fmtDay(festDay(next))} (${daysAway(festDay(next), now)})` : 'No festivals left in the 2027 calendar'}</h2>
          <p className="muted">Send clients and prospects a short greeting for Indian and international festivals. Certis writes a draft for each person; you approve them in Messages, and they go out on the festival morning.</p>
          <p className="info-bar"><Icon name="lock" size={12} /> Certis never guesses anyone's religion or community from their name. Regional festivals go to people by state, nationwide and international ones to everyone, and you choose who receives each greeting. Anyone can be opted out in Who gets what.</p>
        </section>
        <div className="row gap wrap or-filters">
          <div className="seg" role="group" aria-label="Festival type">
            {[['all', 'All'], ['india', 'Indian'], ['global', 'International']].map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}
          </div>
          <div className="seg" role="group" aria-label="Date range">
            {[['90', 'Next 90 days'], ['year', 'Rest of the calendar']].map(([k, l]) => <button key={k} className={range === k ? 'on' : ''} aria-pressed={range === k} onClick={() => setRange(k)}>{l}</button>)}
          </div>
          <span className="muted">{plural(list.length, 'festival')}</span>
        </div>
        {list.length ? (
          <ol className="or-fests" aria-label="Festivals">
            {list.map((f) => {
              const d = new Date(festDay(f))
              const cs = campaignsFor(f.key)
              const scope = audienceFor(state, f)
              const reach = scope.filter((r) => !r.skip).length
              const st = cs.length ? cs.reduce((a, c) => { const s = campaignStats(state, c.id); return { pending: a.pending + s.pending, scheduled: a.scheduled + s.scheduled, sent: a.sent + s.sent } }, { pending: 0, scheduled: 0, sent: 0 }) : null
              return (
                <li key={f.key} className="or-fest">
                  <div className="or-date" aria-hidden="true"><span>{d.toLocaleDateString('en-IN', { month: 'short' })}</span><strong>{d.getDate()}</strong></div>
                  <div className="grow or-fest-main">
                    <div className="row gap wrap"><strong>{f.name}</strong><span className="muted">{fmtDay(festDay(f))}, {daysAway(festDay(f), now)}</span></div>
                    <FestTags f={f} />
                    <DateNote f={f} />
                    {st && <div className="fine-inline">Greetings: {[st.pending && `${st.pending} waiting for approval`, st.scheduled && `${st.scheduled} scheduled`, st.sent && `${st.sent} sent`].filter(Boolean).join(', ') || 'all discarded'}</div>}
                  </div>
                  <div className="or-fest-act">
                    <span className="muted fine-inline">{reach ? `${plural(reach, 'person', 'people')} to greet` : !scope.length ? (f.regions ? 'No one listed in these states' : 'No one to greet') : 'Everyone greeted'}</span>
                    <a className={`btn btn-sm ${reach ? 'btn-primary' : ''}`} href={`#/outreach/festivals/${f.key}`}>{cs.length ? 'Greet more' : 'Write greeting'}<span className="sr-only"> for {f.name}</span></a>
                  </div>
                </li>
              )
            })}
          </ol>
        ) : <div className="empty-block"><strong>No {kind === 'india' ? 'Indian' : kind === 'global' ? 'international' : ''} festivals in this range</strong><button className="btn btn-sm" onClick={() => setRange('year')}>Show the rest of the calendar</button></div>}

        <section className="panel" aria-labelledby="or-camp-h">
          <h3 id="or-camp-h" className="h-sm">Greetings sent from Certis</h3>
          {O.campaigns.length ? (
            <div className="table-wrap">
              <table className="cy-table">
                <thead><tr><th>Festival</th><th>Created</th><th>Goes out</th><th>Waiting</th><th>Scheduled</th><th>Sent</th><th>Discarded</th></tr></thead>
                <tbody>
                  {O.campaigns.map((c) => {
                    const s = campaignStats(state, c.id)
                    return (
                      <tr key={c.id}>
                        <td><a href={`#/outreach/festivals/${c.festKey}`}>{c.name}</a><div className="muted fine-inline">{c.subject}</div></td>
                        <td>{relTime(c.createdAt, now)}<div className="muted fine-inline">by {c.createdBy}</div></td>
                        <td>{c.sendAt ? fmtWhen(c.sendAt) : 'On approval'}</td>
                        <td>{s.pending}</td><td>{s.scheduled}</td><td>{s.sent}</td><td>{s.discarded}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : <p className="muted">No greetings yet. Pick a festival above to write one.</p>}
        </section>
        <p className="muted fine">Dates are for 2027, from published festival calendars. Moon-based dates can differ by a day between regions.</p>
      </div>
    </div>
  )
}

// ---------- #/outreach/festivals/<key> ----------
export function FestivalCompose({ festKey }) {
  const state = useStore()
  const now = useNow()
  const f = FESTIVAL[festKey]
  const groups = state.groups
  const [audience, setAudience] = useState(f?.regions ? 'region' : 'all')
  const [groupId, setGroupId] = useState('')
  const rows = useMemo(() => (f ? audienceFor(state, f, { audience, groupId }) : []), [state, f, audience, groupId])
  const eligible = rows.filter((r) => !r.skip)
  const [picked, setPicked] = useState(null) // null = everyone eligible
  const chosen = picked ? eligible.filter((r) => picked.has(r.contact.id)) : eligible
  const tpl = f ? festivalTemplate(f) : { subject: '', body: '' }
  const [subject, setSubject] = useState(tpl.subject)
  const [body, setBody] = useState(tpl.body)
  const morning = f ? defaultSendAt(f, now) : null
  const [when, setWhen] = useState(morning ? 'morning' : 'approval')
  const [custom, setCustom] = useState(toLocalInput(morning || now + DAY))
  const [error, setError] = useState('')
  if (!f) {
    return (
      <div className="page"><Bar tab="festivals" />
        <div className="pad"><div className="empty-block"><strong>Festival not found</strong><a className="btn btn-sm" href="#/outreach/festivals">Back to festive greetings</a></div></div>
      </div>
    )
  }
  const sendAt = when === 'morning' ? morning : when === 'custom' ? new Date(custom).getTime() : null
  const sample = chosen[0]?.contact
  const vars = sample ? varsFor(state, sample) : {}
  const warn = pitchWarning(`${subject} ${body}`)
  const toggle = (id) => {
    const s = new Set(picked || eligible.map((r) => r.contact.id))
    if (s.has(id)) s.delete(id); else s.add(id)
    setPicked(s)
  }
  const submit = () => {
    if (!chosen.length) { setError('Choose at least one person to greet.'); return }
    if (!subject.trim() || !body.trim()) { setError("The subject and the message can't be empty."); return }
    if (when === 'custom' && !(sendAt > now)) { setError('Pick a send time in the future.'); return }
    setError('')
    dispatch({ type: 'createCampaign', festKey: f.key, contactIds: chosen.map((r) => r.contact.id), subject, body, sendAt, audience })
    toast(`${plural(chosen.length, `${f.name} greeting`)} waiting in Messages for your approval${sendAt ? `. Once approved, they go out ${fmtWhen(sendAt)}` : ''}.`, { label: 'Review', onClick: () => go('/messages') })
    go('/outreach/festivals')
  }
  const skipped = rows.filter((r) => r.skip)
  return (
    <div className="page">
      <Bar tab="festivals"><a className="btn btn-sm btn-ghost" href="#/outreach/festivals">Back to the calendar</a></Bar>
      <div className="pad or-page">
        <section className="cy-hero">
          <h2 className="cy-title">{f.name}: {fmtDay(festDay(f))} ({daysAway(festDay(f), now)})</h2>
          <FestTags f={f} />
          <DateNote f={f} />
        </section>
        <form className="rs-form" onSubmit={(e) => { e.preventDefault(); submit() }} noValidate>
          <fieldset className="rs-fieldset panel">
            <legend className="rs-legend"><span className="rs-step">1</span> Who to greet</legend>
            <div className="row gap wrap">
              <div className="seg" role="group" aria-label="Audience">
                {AUDIENCES.filter((a) => a.key !== 'region' || f.regions).map((a) => <button type="button" key={a.key} className={audience === a.key ? 'on' : ''} aria-pressed={audience === a.key} onClick={() => { setAudience(a.key); setPicked(null) }}>{a.label}</button>)}
              </div>
              {groups.length > 0 && (
                <label className="row gap-sm">Group
                  <select value={groupId} onChange={(e) => { setGroupId(e.target.value); setPicked(null) }}>
                    <option value="">Any group</option>
                    {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                </label>
              )}
            </div>
            {f.regions && audience === 'region' && <p className="muted fine">{f.name} is mainly celebrated in {f.regions.join(', ')}. People are matched by their city or their company's city.</p>}
            {eligible.length ? (
              <div className="table-wrap or-recipients">
                <table className="cy-table">
                  <thead><tr>
                    <th><input type="checkbox" aria-label="Select everyone" checked={chosen.length === eligible.length} onChange={(e) => setPicked(e.target.checked ? null : new Set())} /></th>
                    <th>Person</th><th>Company</th><th>Where</th><th>Relationship</th>
                  </tr></thead>
                  <tbody>
                    {eligible.map((r) => (
                      <tr key={r.contact.id}>
                        <td><input type="checkbox" aria-label={`Greet ${r.contact.name}`} checked={!picked || picked.has(r.contact.id)} onChange={() => toggle(r.contact.id)} /></td>
                        <td>{r.contact.name}<div className="muted fine-inline">{r.contact.email}</div></td>
                        <td>{contactCompany(state, r.contact) || '—'}</td>
                        <td>{r.city || '—'}{r.region ? <div className="muted fine-inline">{r.region}</div> : null}</td>
                        <td>{r.relation === 'client' ? 'Client' : 'Prospect'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty-block"><strong>No one to greet with this choice</strong><span className="muted">{audience === 'region' ? 'No one is listed in these states. Try Clients and prospects.' : 'Everyone here is greeted already or opted out.'}</span></div>}
            {skipped.length > 0 && (
              <details className="or-skipped"><summary>{plural(skipped.length, 'person', 'people')} left out</summary>
                <ul className="compact-list">{skipped.map((r) => <li key={r.contact.id}>{r.contact.name} <span className="muted">· {r.skip}</span></li>)}</ul>
              </details>
            )}
          </fieldset>

          <fieldset className="rs-fieldset panel">
            <legend className="rs-legend"><span className="rs-step">2</span> The message</legend>
            <div className="or-compose">
              <div className="or-compose-edit">
                <label className="field-label" htmlFor="fc-subject">Subject</label>
                <input id="fc-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
                <label className="field-label" htmlFor="fc-body">Message</label>
                <textarea id="fc-body" rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
                <p className="muted fine">Placeholders: {PLACEHOLDERS}. Each person gets their own copy.</p>
                {warn && <p className="warn" role="status">{warn}</p>}
                <button type="button" className="link-btn" onClick={() => { setSubject(tpl.subject); setBody(tpl.body) }}>Use the suggested greeting</button>
              </div>
              <div className="or-preview" aria-label="Preview">
                <div className="muted fine">{sample ? `Preview for ${sample.name}` : 'Preview'}</div>
                <strong>{fill(subject, vars)}</strong>
                <pre className="draft-body">{fill(body, vars)}</pre>
              </div>
            </div>
          </fieldset>

          <fieldset className="rs-fieldset panel">
            <legend className="rs-legend"><span className="rs-step">3</span> When it goes out</legend>
            <div className="or-when">
              <label className="check-row"><input type="radio" name="when" checked={when === 'morning'} disabled={!morning} onChange={() => setWhen('morning')} /> On the festival morning{morning ? `, ${fmtWhen(morning)}` : ' (already passed)'}</label>
              <label className="check-row"><input type="radio" name="when" checked={when === 'custom'} onChange={() => setWhen('custom')} /> At a time I pick</label>
              {when === 'custom' && <input type="datetime-local" aria-label="Send time" value={custom} min={toLocalInput(now)} onChange={(e) => setCustom(e.target.value)} />}
              <label className="check-row"><input type="radio" name="when" checked={when === 'approval'} onChange={() => setWhen('approval')} /> As soon as each one is approved</label>
            </div>
            <p className="muted fine">Every greeting waits in Messages for approval first. Approved greetings with a send time wait under Scheduled until then.</p>
          </fieldset>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row gap">
            <button type="submit" className="btn btn-primary">Draft {plural(chosen.length, 'greeting')} for approval</button>
            <a className="btn btn-ghost" href="#/outreach/festivals">Cancel</a>
          </div>
        </form>
      </div>
    </div>
  )
}

// ---------- #/outreach/people ----------
function PeopleTab() {
  const state = useStore()
  const [q, setQ] = useState('')
  const people = state.contacts.filter((c) => !c.mergedInto)
    .filter((c) => !q.trim() || `${c.name} ${contactCompany(state, c)} ${cityOf(state, c)}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))
  const set = (c, kind, receives) => {
    dispatch({ type: 'setOptOut', contactId: c.id, kind, value: !receives })
    toast(`${c.name} ${receives ? 'will get' : 'won’t get'} ${kind === 'festive' ? 'festive greetings' : 'automatic reminders'}`)
  }
  return (
    <div className="page">
      <Bar tab="people" />
      <div className="pad or-page">
        <section className="cy-hero">
          <h2 className="cy-title">Choose who receives reminders and festive greetings</h2>
          <p className="muted">Turn either off for anyone who asks, or who you would rather contact yourself. Certis skips them from then on. People without an email address are skipped automatically.</p>
        </section>
        <div className="row gap or-filters"><input type="search" aria-label="Search people" placeholder="Search by name, company or city" value={q} onChange={(e) => setQ(e.target.value)} /><span className="muted">{plural(people.length, 'person', 'people')}</span></div>
        <section className="panel" aria-label="People">
          <div className="table-wrap">
            <table className="cy-table">
              <thead><tr><th>Person</th><th>Company</th><th>Where</th><th>Relationship</th><th>Automatic reminders</th><th>Festive greetings</th></tr></thead>
              <tbody>
                {people.map((c) => {
                  const rel = relationOf(state, c)
                  const region = regionOf(state, c)
                  return (
                    <tr key={c.id}>
                      <td>{c.name}<div className="muted fine-inline">{c.email || 'No email address'}</div></td>
                      <td>{contactCompany(state, c) || '—'}</td>
                      <td>{cityOf(state, c) || '—'}{region ? <div className="muted fine-inline">{region}</div> : null}</td>
                      <td>{rel === 'client' ? 'Client' : rel === 'lost' ? 'Lost deal' : 'Prospect'}</td>
                      <td><Switch on={!optedOut(state, c.id, 'reminders')} label={`Automatic reminders for ${c.name}`} onChange={(on) => set(c, 'reminders', on)} /></td>
                      <td><Switch on={!optedOut(state, c.id, 'festive')} label={`Festive greetings for ${c.name}`} onChange={(on) => set(c, 'festive', on)} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
