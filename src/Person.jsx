// The person panel (details, interactions, notes, tasks), and the modals around a person:
// create person, email / WhatsApp drafts (approval required), log a call, recap consent,
// new custom field, delete field.
import { useEffect, useState } from 'react'
import { closePerson, dispatch, go, openPerson, toast, useClickOutside, useNow, useStore, useUI } from './hooks.js'
import { Icon } from './icons.jsx'
import { Modal } from './Accounts.jsx'
import { TaskRow } from './AccountDetail.jsx'
import { formatINR, relTime, uid } from './lib/store.js'
import { CHANNELS, FIELD_TYPES, PERSON_FIELDS, composeDraft, contactCompany, enrichPatch, groupsOf, normalise, recapFor } from './lib/people.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE_RE = /^\+?[0-9 ()-]{8,}$/
const FIELD_LABEL = Object.fromEntries(PERSON_FIELDS.map((f) => [f.key, f.label]))

export function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).map((p) => p[0]).join('').slice(0, 2).toUpperCase()
}

export function Avatar({ name, size = 22 }) {
  const hue = [...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7)
  return <span className="p-avatar" style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${hue} 55% 88%)`, color: `hsl(${hue} 45% 28%)` }} aria-hidden="true">{initials(name)}</span>
}

export function PersonOverlay() {
  const ui = useUI()
  useEffect(() => {
    if (!ui.personId) return undefined
    // Escape closes the panel, but not while a modal is open or a field is being edited.
    const key = (e) => {
      if (e.key !== 'Escape' || document.querySelector('.overlay')) return
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return
      closePerson()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [ui.personId])
  if (!ui.personId) return null
  return (
    <aside className="slideover" role="dialog" aria-label="Person details">
      <PersonPanel id={ui.personId} groupId={ui.groupId} onClose={closePerson} key={ui.personId} />
    </aside>
  )
}

export function PersonPage({ id }) {
  return <div className="person-page"><PersonPanel id={id} page /></div>
}

const TABS = ['Details', 'Interactions', 'Notes', 'Tasks']

function PersonPanel({ id, groupId, onClose, page }) {
  const state = useStore()
  const now = useNow()
  const c = state.contacts.find((x) => x.id === id)
  const [tab, setTab] = useState('Details')
  const [modal, setModal] = useState(null)
  const [groupMenu, setGroupMenu] = useState(false)
  const groupRef = useClickOutside(() => setGroupMenu(false))

  if (!c) {
    return (
      <div className="center-empty">
        <p>This person was deleted or merged into another record.</p>
        {onClose ? <button className="btn" onClick={onClose}>Close</button> : <a className="btn" href="#/contacts">Back to contacts</a>}
      </div>
    )
  }
  const groups = groupsOf(state, id)
  const ctx = state.groups.find((g) => g.id === groupId) || groups[0] || null
  const first = c.name.split(' ')[0]
  const interactions = state.interactions.filter((i) => i.contactId === id)
  const notes = state.notes.filter((n) => n.contactId === id)
  const tasks = state.tasks.filter((t) => t.contactId === id)
  const counts = { Interactions: interactions.length, Notes: notes.length, Tasks: tasks.filter((t) => !t.done).length }
  const company = contactCompany(state, c)
  const recapOn = state.recapEnabled && state.recaps[id]

  const copyLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}#/people/${id}`
    try { await navigator.clipboard.writeText(url) } catch { /* clipboard blocked */ }
    toast('Link copied')
  }
  const enrich = () => {
    const keys = Object.keys(enrichPatch(c))
    if (!keys.length) { toast(`Nothing new found for ${c.name}`); return }
    const batchId = uid('en')
    dispatch({ type: 'enrichContacts', ids: [id], batchId })
    toast(`Enriched ${keys.length} field${keys.length === 1 ? '' : 's'}: ${keys.map((k) => (k === 'phone' ? 'Phone' : FIELD_LABEL[k] || k)).join(', ')}`,
      { label: 'Undo', onClick: () => { dispatch({ type: 'undoBatch', batchId }); toast('Enrich undone') } })
  }
  const showRecap = () => {
    if (!state.recapEnabled) { setModal('recap'); return }
    dispatch({ type: 'setRecap', contactId: id })
  }

  return (
    <div className={`person ${page ? 'is-page' : ''}`}>
      <div className="person-top">
        <div className="row gap-sm" ref={groupRef}>
          {onClose && <button className="icon-btn" aria-label="Close person panel" onClick={onClose}><Icon name="x" /></button>}
          {onClose && <button className="icon-btn" aria-label="Open full page" onClick={() => { onClose(); go(`/people/${id}`) }}><Icon name="expand" /></button>}
          <span className="muted">View in</span>
          {groups.length ? groups.slice(0, 2).map((g) => (
            <a key={g.id} className="group-chip" href={`#/groups/${g.id}`} onClick={() => onClose?.()}>{g.emoji} {g.name}</a>
          )) : <span className="muted">no groups</span>}
          {groups.length > 2 && <span className="group-chip muted">+{groups.length - 2}</span>}
          <button className="icon-btn" aria-label="Add to group" aria-expanded={groupMenu} onClick={() => setGroupMenu((m) => !m)}><Icon name="plus" /></button>
          {groupMenu && (
            <div className="menu" role="menu" style={{ top: 30, left: 60 }}>
              {state.groups.map((g) => {
                const inIt = groups.some((x) => x.id === g.id)
                return (
                  <button key={g.id} role="menuitemcheckbox" aria-checked={inIt} onClick={() => {
                    dispatch({ type: inIt ? 'removeFromGroup' : 'addToGroup', groupId: g.id, contactIds: [id] })
                    toast(inIt ? `Removed from ${g.name}` : `Added to ${g.name}`)
                  }}>{g.emoji} {g.name} {inIt && <Icon name="check" size={12} />}</button>
                )
              })}
            </div>
          )}
        </div>
        <button className="btn btn-ghost btn-sm" onClick={copyLink}><Icon name="link" size={12} /> Copy link</button>
      </div>

      <div className="person-hero">
        <Avatar name={c.name} size={44} />
        <div>
          <h2 className="person-name">{c.name}</h2>
          {company && (c.accountId
            ? <a className="muted row gap-sm" href={`#/accounts/${c.accountId}`} onClick={() => onClose?.()}><Icon name="building" size={12} /> {company}</a>
            : <span className="muted row gap-sm"><Icon name="building" size={12} /> {company}</span>)}
        </div>
      </div>
      <div className="row gap wrap person-actions">
        <button className="btn btn-sm" onClick={enrich}><Icon name="spark" size={12} /> Enrich</button>
        <button className="btn btn-sm" onClick={() => setModal('email')}><Icon name="mail" size={12} /> Email</button>
        <button className="btn btn-sm" onClick={() => setModal('whatsapp')} aria-label="WhatsApp"><Icon name="whatsapp" size={12} /> WhatsApp</button>
        <button className="btn btn-sm" onClick={() => setModal('call')} aria-label="Call"><Icon name="phone" size={12} /> Call</button>
      </div>

      {recapOn ? <RecapBox contact={c} at={state.recaps[id]} now={now} /> : (
        <button className="recap-link" onClick={showRecap}><span className="spark">✳</span> See the latest recap on {first}</button>
      )}

      <div className="tabs person-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t}{counts[t] ? <span className="muted"> {counts[t]}</span> : null}
          </button>
        ))}
      </div>

      <div className="person-body">
        {tab === 'Details' && <DetailsTab c={c} ctx={ctx} now={now} setModal={setModal} />}
        {tab === 'Interactions' && <InteractionsTab c={c} interactions={interactions} now={now} />}
        {tab === 'Notes' && <NotesTab c={c} notes={notes} now={now} />}
        {tab === 'Tasks' && <TasksTab c={c} tasks={tasks} now={now} />}
      </div>

      {modal === 'email' && <DraftModal contact={c} channel="email" group={ctx} onClose={() => setModal(null)} />}
      {modal === 'whatsapp' && <DraftModal contact={c} channel="whatsapp" group={ctx} onClose={() => setModal(null)} />}
      {modal === 'call' && <LogCallModal contact={c} onClose={() => setModal(null)} />}
      {modal === 'recap' && <EnableRecapModal onClose={() => setModal(null)} onEnable={() => { dispatch([{ type: 'enableRecap' }, { type: 'setRecap', contactId: id }]); setModal(null); toast('Recap assistant enabled') }} />}
      {modal === 'newField' && <NewFieldModal onClose={() => setModal(null)} />}
      {modal?.deleteField && <DeleteFieldModal field={modal.deleteField} onClose={() => setModal(null)} />}
    </div>
  )
}

function RecapBox({ contact, at, now }) {
  const state = useStore()
  const [open, setOpen] = useState(true)
  const items = recapFor(state, contact.id, now)
  const copy = async () => {
    try { await navigator.clipboard.writeText(items.map((i) => `• ${i.text}`).join('\n')) } catch { /* blocked */ }
    toast('Recap copied')
  }
  return (
    <section className="recap" aria-label="Recap">
      <button className="recap-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="spark">✳</span> Recap <span className="muted">· updated {relTime(at, now)}</span> <Icon name={open ? 'down' : 'chevron'} size={12} />
      </button>
      {open && (
        <>
          {items.length ? (
            <ul>{items.map((i, n) => <li key={n}>{i.text} <span className="src-pill">{i.source}</span></li>)}</ul>
          ) : <p className="muted">Nothing to recap yet. Add a note, log a call or send a message first.</p>}
          <div className="row gap">
            <button className="icon-btn" aria-label="Regenerate recap" onClick={() => { dispatch({ type: 'setRecap', contactId: contact.id }); toast('Recap updated') }}><Icon name="history" /></button>
            <button className="icon-btn" aria-label="Copy recap" onClick={copy}><Icon name="doc" /></button>
            <span className="muted fine-inline">Built only from records in Certis. Nothing is sent to {contact.name.split(' ')[0]}.</span>
          </div>
        </>
      )}
    </section>
  )
}

// ---------- details ----------
function DetailsTab({ c, ctx, now, setModal }) {
  const state = useStore()
  const [visMenu, setVisMenu] = useState(false)
  const visRef = useClickOutside(() => setVisMenu(false))
  const hidden = state.hiddenFields
  const save = (patch, label, shown) => {
    dispatch({ type: 'updateContact', id: c.id, patch, logText: `set ${label} to ${shown === '' || shown == null ? 'empty' : shown} on ${c.name}` })
    toast(`${label} saved`)
  }
  const member = ctx?.members.find((m) => m.contactId === c.id)
  const builtIns = PERSON_FIELDS.filter((f) => !f.groupOnly || (ctx && ctx.statuses.length))
  const allFields = [...builtIns.map((f) => ({ key: f.key, label: f.label, custom: false })), ...state.fields.map((f) => ({ key: f.id, label: f.name, custom: f }))]
  const team = state.team.filter((m) => m.status === 'active').map((m) => m.name)

  const render = (f) => {
    switch (f.key) {
      case 'status':
        return <EditValue label="Status" type="select" options={ctx.statuses} value={member?.status || ''} placeholder="Select an option" display={(v) => v && <span className="status-chip">{v}</span>}
          onSave={(v) => { dispatch({ type: 'setMemberStatus', groupId: ctx.id, contactId: c.id, status: v || null }); toast(`Status saved`) }} />
      case 'channel':
        return <EditValue label="Channel" type="select" options={CHANNELS} value={c.channel} placeholder="Select an option" display={(v) => v && <span className="tag tag-1">{v}</span>} onSave={(v) => save({ channel: v }, 'Channel', v)} />
      case 'owner':
        return <EditValue label="Prospect owner" type="select" options={team} value={c.owner} placeholder="Add member" onSave={(v) => save({ owner: v }, 'Prospect owner', v)} />
      case 'dealValue':
        return <EditValue label="Deal value" type="number" value={c.dealValue ?? ''} placeholder="Add a value" display={(v) => (v === '' || v == null ? '' : formatINR(v))}
          onSave={(v) => save({ dealValue: v === '' ? null : Number(v) }, 'Deal value', v === '' ? '' : formatINR(v))} />
      case 'company':
        return <CompanyValue c={c} />
      case 'title':
        return <EditValue label="Job title" value={c.title} placeholder="Add a job title" onSave={(v) => save({ title: v }, 'Job title', v)} />
      case 'emails':
        return <MultiValue c={c} primaryKey="email" altKey="altEmails" label="Email" validate={(v) => EMAIL_RE.test(v)} invalid="Enter an email like name@company.in" />
      case 'phones':
        return <MultiValue c={c} primaryKey="phone" altKey="altPhones" label="Phone" validate={(v) => PHONE_RE.test(v)} invalid="Enter a phone number with at least 8 digits" />
      case 'linkedin':
        return <EditValue label="LinkedIn" value={c.linkedin} placeholder="Add a LinkedIn handle" onSave={(v) => save({ linkedin: v }, 'LinkedIn', v)} />
      case 'location':
        return <EditValue label="Location" value={c.location} placeholder="Add a location" onSave={(v) => save({ location: v }, 'Location', v)} />
      case 'tags':
        return <TagEditor c={c} />
      case 'description':
        return <EditValue label="Description" type="textarea" value={c.description} placeholder="Add a description" onSave={(v) => save({ description: v }, 'Description', v ? `"${v.slice(0, 30)}"` : '')} />
      default: {
        const def = f.custom
        const v = c.custom?.[def.id] ?? ''
        return <EditValue label={def.name} type={def.type === 'select' ? 'select' : def.type} options={def.options} value={v} placeholder={def.type === 'select' ? 'Select an option' : 'Add a value'}
          onSave={(nv) => save({ custom: { ...(c.custom || {}), [def.id]: nv } }, def.name, nv)} />
      }
    }
  }

  return (
    <div className="details">
      {allFields.filter((f) => !hidden.includes(f.key)).map((f) => (
        <FieldRow key={f.key} label={f.label} onHide={() => { dispatch({ type: 'toggleFieldVisible', key: f.key }); toast(`${f.label} hidden. Show it again from Visible fields.`) }}
          onDelete={f.custom ? () => setModal({ deleteField: f.custom }) : null}>
          {render(f)}
        </FieldRow>
      ))}
      <div className="field-row"><div className="field-row-k">Created at</div><div>{new Date(c.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</div></div>
      {member && (
        <div className="field-row"><div className="field-row-k">Added to {ctx.name}</div><div>{relTime(member.addedAt, now)} by {member.addedBy}</div></div>
      )}
      <div className="details-foot" ref={visRef}>
        <button className="btn btn-sm" onClick={() => setModal('newField')}><Icon name="plus" size={12} /> New field</button>
        <button className="btn btn-sm" aria-expanded={visMenu} onClick={() => setVisMenu((v) => !v)}><Icon name="eye" size={12} /> Visible fields</button>
        {visMenu && (
          <div className="menu vis-menu" role="menu" aria-label="Visible fields">
            {allFields.map((f) => (
              <label key={f.key} className="check-row">
                <input type="checkbox" checked={!hidden.includes(f.key)} onChange={() => dispatch({ type: 'toggleFieldVisible', key: f.key })} /> {f.label}
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function FieldRow({ label, onHide, onDelete, children }) {
  const [menu, setMenu] = useState(false)
  const ref = useClickOutside(() => setMenu(false))
  return (
    <div className="field-row">
      <div className="field-row-k" ref={ref}>
        <span>{label}</span>
        <button className="icon-btn tiny field-menu-btn" aria-label={`Options for ${label}`} aria-expanded={menu} onClick={() => setMenu((m) => !m)}><Icon name="dots" size={12} /></button>
        {menu && (
          <div className="menu" role="menu" style={{ top: 20, left: 0 }}>
            <button role="menuitem" onClick={() => { setMenu(false); onHide() }}><Icon name="eye" size={12} /> Hide</button>
            {onDelete && <button role="menuitem" className="danger" onClick={() => { setMenu(false); onDelete() }}><Icon name="trash" size={12} /> Delete field…</button>}
          </div>
        )}
      </div>
      <div className="field-row-v">{children}</div>
    </div>
  )
}

function EditValue({ label, type = 'text', options, value, placeholder, display, onSave }) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(value ?? '')
  const start = () => { setV(value ?? ''); setEditing(true) }
  const done = (val = v) => {
    setEditing(false)
    const next = typeof val === 'string' ? val.trim() : val
    if (String(next ?? '') !== String(value ?? '')) onSave(next)
  }
  if (editing) {
    if (type === 'select') {
      return (
        <select autoFocus aria-label={label} value={v} onChange={(e) => { setV(e.target.value); done(e.target.value) }} onBlur={() => setEditing(false)}>
          <option value="">No value</option>{(options || []).map((o) => <option key={o}>{o}</option>)}
        </select>
      )
    }
    if (type === 'textarea') {
      return <textarea autoFocus aria-label={label} rows={3} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => done()} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false) }} />
    }
    return (
      <input autoFocus aria-label={label} type={type} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => done()}
        onKeyDown={(e) => { if (e.key === 'Enter') done(); if (e.key === 'Escape') setEditing(false) }} />
    )
  }
  const shown = display ? display(value) : value
  return (
    <button className={`value-btn ${shown ? '' : 'muted'}`} onClick={start} aria-label={`Edit ${label}`}>
      {shown || placeholder}
    </button>
  )
}

function CompanyValue({ c }) {
  const state = useStore()
  const [editing, setEditing] = useState(false)
  const company = contactCompany(state, c)
  if (!editing) {
    return <button className={`value-btn ${company ? '' : 'muted'}`} aria-label="Edit Company" onClick={() => setEditing(true)}>{company || 'Add a company'}</button>
  }
  const pick = (val) => {
    setEditing(false)
    if (val.startsWith('acc:')) {
      const id = val.slice(4)
      const name = state.accounts.find((a) => a.id === id)?.name
      dispatch({ type: 'updateContact', id: c.id, patch: { accountId: id, company: '' }, logText: `linked ${c.name} to ${name}` })
      toast(`Linked to ${name}`)
    }
  }
  return (
    <div className="col gap-sm">
      <select autoFocus aria-label="Company account" defaultValue={c.accountId ? `acc:${c.accountId}` : ''} onChange={(e) => pick(e.target.value)} onBlur={() => setEditing(false)}>
        <option value="">{c.company ? `${c.company} (not in Accounts)` : 'Choose an account'}</option>
        {state.accounts.map((a) => <option key={a.id} value={`acc:${a.id}`}>{a.name}</option>)}
      </select>
    </div>
  )
}

function MultiValue({ c, primaryKey, altKey, label, validate, invalid }) {
  const state = useStore()
  const [adding, setAdding] = useState(false)
  const [v, setV] = useState('')
  const [err, setErr] = useState('')
  const values = [c[primaryKey], ...(c[altKey] || [])].filter(Boolean)
  const add = () => {
    const val = v.trim()
    if (!val) { setAdding(false); return }
    if (!validate(val)) { setErr(invalid); return }
    if (values.some((x) => normalise(x) === normalise(val))) { setErr(`That ${label.toLowerCase()} is already on ${c.name}`); return }
    const owner = state.contacts.find((o) => o.id !== c.id && [o[primaryKey], ...(o[altKey] || [])].some((x) => normalise(x) === normalise(val)))
    if (owner) { setErr(`That ${label.toLowerCase()} belongs to ${owner.name}. If they're the same person, merge them in Duplicates.`); return }
    const patch = c[primaryKey] ? { [altKey]: [...(c[altKey] || []), val] } : { [primaryKey]: val }
    dispatch({ type: 'updateContact', id: c.id, patch, logText: `added ${label.toLowerCase()} ${val} to ${c.name}` })
    toast(`${label} added`)
    setV(''); setErr(''); setAdding(false)
  }
  const makePrimary = (val) => {
    const rest = values.filter((x) => x !== val)
    dispatch({ type: 'updateContact', id: c.id, patch: { [primaryKey]: val, [altKey]: rest }, logText: `made ${val} the primary ${label.toLowerCase()} for ${c.name}` })
    toast(`Primary ${label.toLowerCase()} set`)
  }
  const remove = (val) => {
    dispatch({ type: 'updateContact', id: c.id, patch: { [altKey]: (c[altKey] || []).filter((x) => x !== val) }, logText: `removed ${label.toLowerCase()} ${val} from ${c.name}` })
  }
  return (
    <div className="multi">
      {values.map((val, i) => (
        <div key={val} className="multi-row">
          <span className="truncate">{val}</span>
          {i === 0
            ? <span className="star on" title={`Primary ${label.toLowerCase()}`} aria-label={`Primary ${label.toLowerCase()}`}>★</span>
            : <>
              <button className="star" aria-label={`Make ${val} primary`} onClick={() => makePrimary(val)}>☆</button>
              <button className="icon-btn tiny" aria-label={`Remove ${val}`} onClick={() => remove(val)}><Icon name="x" size={10} /></button>
            </>}
        </div>
      ))}
      {adding ? (
        <>
          <input autoFocus aria-label={`New ${label.toLowerCase()}`} value={v} onChange={(e) => { setV(e.target.value); setErr('') }} onBlur={add}
            onKeyDown={(e) => { if (e.key === 'Enter') add(); if (e.key === 'Escape') { setAdding(false); setErr('') } }} placeholder={label === 'Email' ? 'name@company.in' : '+91 00000 00000'} />
          {err && <p className="error" role="alert">{err}</p>}
        </>
      ) : <button className="value-btn muted" onClick={() => setAdding(true)}>Add {label.toLowerCase()}</button>}
    </div>
  )
}

function TagEditor({ c }) {
  const state = useStore()
  const [v, setV] = useState('')
  const [open, setOpen] = useState(false)
  const ref = useClickOutside(() => setOpen(false))
  const all = [...new Set(state.contacts.flatMap((x) => x.tags || []))].sort()
  const q = v.trim().toLowerCase()
  const options = all.filter((t) => !c.tags.includes(t) && t.toLowerCase().includes(q))
  const exists = all.some((t) => t.toLowerCase() === q)
  const add = (tag) => {
    if (!tag || c.tags.includes(tag)) return
    dispatch({ type: 'updateContact', id: c.id, patch: { tags: [...c.tags, tag] }, logText: `tagged ${c.name} "${tag}"` })
    setV(''); setOpen(false)
    toast(`Tag "${tag}" added`)
  }
  return (
    <div className="tags-edit" ref={ref}>
      {c.tags.map((t, i) => (
        <span key={t} className={`tag tag-${i % 5}`}>{t} <button className="tag-x" aria-label={`Remove tag ${t}`} onClick={() => { dispatch({ type: 'updateContact', id: c.id, patch: { tags: c.tags.filter((x) => x !== t) }, logText: `removed tag "${t}" from ${c.name}` }); toast(`Tag "${t}" removed`) }}>×</button></span>
      ))}
      <input className="tag-input" aria-label="Add a tag" placeholder={c.tags.length ? 'Add tag' : 'Select options'} value={v} onFocus={() => setOpen(true)}
        onChange={(e) => { setV(e.target.value); setOpen(true) }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(options[0] && options[0].toLowerCase() === q ? options[0] : v.trim()) } }} />
      {open && (options.length > 0 || (q && !exists)) && (
        <div className="menu" role="listbox" aria-label="Tag options" style={{ top: '100%', left: 0 }}>
          {options.slice(0, 6).map((t) => <button key={t} role="option" aria-selected="false" onClick={() => add(t)}>{t}</button>)}
          {q && !exists && <button role="option" aria-selected="false" onClick={() => add(v.trim())}><Icon name="plus" size={12} /> Create "{v.trim()}"</button>}
        </div>
      )}
    </div>
  )
}

// ---------- other tabs ----------
const KIND_ICON = { email: 'mail', whatsapp: 'whatsapp', call: 'phone', meeting: 'calendar', note: 'note' }

function InteractionsTab({ c, interactions, now }) {
  const state = useStore()
  const meetings = state.meetings.filter((m) => (m.attendees || []).includes(c.name)).map((m) => ({ id: m.id, kind: 'meeting', text: `Meeting: ${m.title}`, at: m.start, by: m.attendees[0] }))
  const items = [...interactions, ...meetings].sort((a, b) => b.at - a.at)
  const changes = state.activity.filter((e) => e.contactId === c.id)
  return (
    <div>
      {items.length ? items.map((i) => (
        <div key={i.id} className="int-row"><Icon name={KIND_ICON[i.kind] || 'chat'} size={13} /><span className="grow">{i.text}</span><span className="muted nowrap">{relTime(i.at, now)}</span></div>
      )) : <p className="muted">No interactions yet. Emails and WhatsApp messages you approve, calls you log and meetings show up here.</p>}
      <h3 className="h-sm">Change log</h3>
      {changes.length ? changes.map((e) => (
        <div key={e.id} className={`activity ${e.undone ? 'undone' : ''}`}>
          <Icon name={e.actor === 'Certis' ? 'spark' : 'person'} size={12} />
          <span><strong>{e.actor}</strong> {e.text} <span className="muted">· {relTime(e.at, now)}</span></span>
          {e.undo && !e.undone && <button className="link-btn" onClick={() => { dispatch({ type: 'undoActivity', id: e.id }); toast('Change undone') }}>Undo</button>}
          {e.undone && <span className="pill">Undone</span>}
        </div>
      )) : <p className="muted">No changes yet</p>}
    </div>
  )
}

function NotesTab({ c, notes, now }) {
  const [body, setBody] = useState('')
  const add = () => {
    const v = body.trim()
    if (!v) return
    dispatch({ type: 'createRecord', kind: 'note', record: { title: v.split('\n')[0].slice(0, 48), body: v, contactId: c.id, accountId: c.accountId || null } })
    setBody('')
    toast('Note added')
  }
  return (
    <div>
      <div className="note-box">
        <label htmlFor="person-note" className="sr-only">Write a note</label>
        <textarea id="person-note" rows={3} placeholder={`Write a note about ${c.name.split(' ')[0]}…`} value={body} onChange={(e) => setBody(e.target.value)} />
        <div className="row between"><span className="muted fine-inline">Visible to your team</span><button className="btn btn-sm btn-primary" disabled={!body.trim()} onClick={add}>Add note</button></div>
      </div>
      {notes.length ? [...notes].reverse().map((n) => (
        <div key={n.id} className="note-item"><pre className="notes">{n.body}</pre><span className="muted">{relTime(n.createdAt, now)}</span></div>
      )) : (
        <div className="empty-block"><Icon name="note" size={22} /><strong>Add a note</strong><span className="muted">Track anything useful about this person</span></div>
      )}
    </div>
  )
}

function TasksTab({ c, tasks, now }) {
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const add = (e) => {
    e.preventDefault()
    const v = title.trim()
    if (!v) return
    dispatch({ type: 'createRecord', kind: 'task', record: { title: v, contactId: c.id, accountId: c.accountId || null, due: due ? new Date(`${due}T18:00`).getTime() : null, done: false, source: 'manual' } })
    setTitle(''); setDue('')
    toast('Task created')
  }
  const sorted = [...tasks].sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? Infinity) - (b.due ?? Infinity))
  return (
    <div>
      <form className="row gap task-add" onSubmit={add}>
        <label htmlFor="person-task" className="sr-only">New task</label>
        <input id="person-task" placeholder="New task" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor="person-task-due" className="sr-only">Due date</label>
        <input id="person-task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} style={{ width: 140 }} />
        <button className="btn btn-sm" type="submit" disabled={!title.trim()}>Add</button>
      </form>
      {sorted.length ? sorted.map((t) => <TaskRow key={t.id} t={t} now={now} />) : <p className="muted">No tasks for this person yet</p>}
    </div>
  )
}

// ---------- modals ----------
export function DraftModal({ contact, channel, group, onClose }) {
  const state = useStore()
  const initial = composeDraft(state, contact, { channel, group })
  const [subject, setSubject] = useState(initial.subject)
  const [body, setBody] = useState(initial.body)
  const to = channel === 'email' ? contact.email : contact.phone
  const label = channel === 'email' ? 'Email' : 'WhatsApp'
  const draft = (id) => ({ id, contactId: contact.id, channel, to, subject, body, groupId: group?.id || null })
  const queue = () => {
    dispatch({ type: 'queueDrafts', actor: state.user.name, drafts: [draft(uid('out'))] })
    toast(`${label} saved to Messages for approval`, { label: 'Review', onClick: () => go('/messages') })
    onClose()
  }
  const send = () => {
    const id = uid('out')
    dispatch([{ type: 'queueDrafts', actor: state.user.name, drafts: [draft(id)] }, { type: 'approveDraft', id }])
    toast(`${label} approved and sent (simulated)`)
    onClose()
  }
  return (
    <Modal title={`${label} ${contact.name}`} icon={channel === 'email' ? 'mail' : 'whatsapp'} onClose={onClose}>
      {!to ? (
        <>
          <p>{contact.name} has no {channel === 'email' ? 'email address' : 'phone number'} yet. Add one in Details{channel === 'whatsapp' ? ', or try Enrich' : ''}.</p>
          <div className="modal-foot"><button className="btn" onClick={onClose}>OK</button></div>
        </>
      ) : (
        <div className="form">
          <div className="draft-row"><span className="muted">To</span> {contact.name} &lt;{to}&gt;</div>
          {channel === 'email' && (<><label className="field-label" htmlFor="draft-subject">Subject</label><input id="draft-subject" value={subject} onChange={(e) => setSubject(e.target.value)} /></>)}
          <label className="field-label" htmlFor="draft-body">Message</label>
          <textarea id="draft-body" rows={6} value={body} onChange={(e) => setBody(e.target.value)} />
          <p className="fine"><span className="spark">✳</span> Certis drafted this from your records. Nothing is sent until you approve it. Sending is simulated in this prototype.</p>
          <div className="modal-foot">
            <button className="btn btn-ghost" onClick={onClose}>Discard</button>
            <button className="btn" onClick={queue}>Save to Messages</button>
            <button className="btn btn-primary" disabled={!body.trim()} onClick={send}>Approve &amp; send</button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function LogCallModal({ contact, onClose }) {
  const [v, setV] = useState('')
  const [err, setErr] = useState('')
  const save = (e) => {
    e.preventDefault()
    if (!v.trim()) { setErr('Add a line about what was discussed'); return }
    dispatch({ type: 'logInteraction', contactId: contact.id, kind: 'call', text: `Call: ${v.trim()}` })
    toast('Call logged')
    onClose()
  }
  return (
    <Modal title={`Log a call with ${contact.name}`} icon="phone" onClose={onClose}>
      <form onSubmit={save} className="form" noValidate>
        <p className="muted">Calling isn't connected in this prototype{contact.phone ? ` (${contact.phone})` : ''}. Log the call so the history stays complete.</p>
        <label className="field-label" htmlFor="call-notes">What was discussed? *</label>
        <textarea id="call-notes" rows={3} autoFocus value={v} onChange={(e) => { setV(e.target.value); setErr('') }} />
        {err && <p className="error" role="alert">{err}</p>}
        <div className="modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" type="submit">Log call</button></div>
      </form>
    </Modal>
  )
}

function EnableRecapModal({ onClose, onEnable }) {
  return (
    <Modal title="Enable recap assistant" icon="spark" onClose={onClose}>
      <div className="recap-consent">
        <p>The recap assistant turns your notes, meetings, tasks and messages on a person into a short recap, so you have context before you reach out.</p>
        <ul className="muted">
          <li>It reads only records already in Certis.</li>
          <li>It never contacts the person or changes their record.</li>
          <li>You can regenerate or hide a recap at any time.</li>
        </ul>
        <div className="modal-foot"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={onEnable}>Enable &amp; generate recap</button></div>
      </div>
    </Modal>
  )
}

function NewFieldModal({ onClose }) {
  const state = useStore()
  const [name, setName] = useState('')
  const [type, setType] = useState('text')
  const [options, setOptions] = useState('')
  const [err, setErr] = useState('')
  const taken = [...PERSON_FIELDS.map((f) => f.label), ...state.fields.map((f) => f.name)].map(normalise)
  const submit = (e) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) { setErr('Name the field'); return }
    if (taken.includes(normalise(n))) { setErr(`A field called "${n}" already exists`); return }
    const opts = type === 'select' ? options.split(',').map((s) => s.trim()).filter(Boolean) : null
    if (type === 'select' && !opts.length) { setErr('Add at least one option, separated by commas'); return }
    dispatch({ type: 'addField', name: n, fieldType: type, ...(opts ? { options: opts } : {}) })
    toast(`Field "${n}" created`)
    onClose()
  }
  return (
    <Modal title="New field" icon="plus" onClose={onClose}>
      <form onSubmit={submit} className="form" noValidate>
        <label className="field-label" htmlFor="nf-name">Field name *</label>
        <input id="nf-name" autoFocus value={name} onChange={(e) => { setName(e.target.value); setErr('') }} placeholder="e.g. Showroom count" />
        <label className="field-label" htmlFor="nf-type">Type</label>
        <select id="nf-type" value={type} onChange={(e) => setType(e.target.value)}>{FIELD_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
        {type === 'select' && (<><label className="field-label" htmlFor="nf-options">Options (comma separated)</label><input id="nf-options" value={options} onChange={(e) => { setOptions(e.target.value); setErr('') }} placeholder="Hot, Warm, Cold" /></>)}
        <p className="fine">The field is added to every person in the workspace.</p>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Create field</button></div>
      </form>
    </Modal>
  )
}

function DeleteFieldModal({ field, onClose }) {
  return (
    <Modal title={`Delete ${field.name}?`} icon="trash" onClose={onClose}>
      <p>If you delete this field, its values are removed from all your people. This can't be undone.</p>
      <div className="modal-foot">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-danger" onClick={() => { dispatch({ type: 'deleteField', id: field.id }); toast(`Field "${field.name}" deleted`); onClose() }}>Delete field</button>
      </div>
    </Modal>
  )
}

export function CreatePersonModal({ onClose, defaultGroupId = '', defaultName = '', defaultStatus = null }) {
  const state = useStore()
  const empty = { first: defaultName.split(' ')[0] || '', last: defaultName.split(' ').slice(1).join(' '), email: '', phone: '', title: '', accountId: '', company: '', description: '' }
  const [v, setV] = useState(empty)
  const [groupId, setGroupId] = useState(defaultGroupId)
  const [more, setMore] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => { setV((s) => ({ ...s, [k]: e.target.value })); setErr('') }
  const existing = v.email.trim() && state.contacts.find((c) => [c.email, ...(c.altEmails || [])].some((x) => normalise(x) === normalise(v.email)))
  const group = state.groups.find((g) => g.id === groupId)
  const submit = (e) => {
    e.preventDefault()
    const name = `${v.first.trim()} ${v.last.trim()}`.trim()
    if (!v.first.trim()) { setErr('First name is required'); return }
    if (v.email.trim() && !EMAIL_RE.test(v.email.trim())) { setErr('Enter an email like name@company.in'); return }
    if (v.phone.trim() && !PHONE_RE.test(v.phone.trim())) { setErr('Enter a phone number with at least 8 digits'); return }
    const id = uid('con')
    const record = { id, name, email: v.email.trim(), phone: v.phone.trim(), title: v.title.trim(), accountId: v.accountId || null, company: v.accountId ? '' : v.company.trim(), description: v.description.trim() }
    const actions = [{ type: 'createRecord', kind: 'contact', record }]
    if (groupId) actions.push({ type: 'addToGroup', groupId, contactIds: [id], status: defaultStatus })
    dispatch(actions)
    toast('Your contact has been created', { label: 'Open', onClick: () => openPerson(id, groupId || null) })
    if (more) { setV({ ...empty, first: '', last: '' }) } else onClose()
  }
  return (
    <Modal title="Create person" icon="person" onClose={onClose}>
      <form onSubmit={submit} className="form" noValidate>
        <div className="row gap">
          <label className="field-label nowrap" htmlFor="cp-group">Add to</label>
          <select id="cp-group" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">No group</option>
            {state.groups.map((g) => <option key={g.id} value={g.id}>{g.emoji} {g.name}</option>)}
          </select>
        </div>
        {group && defaultStatus && <p className="muted fine-inline">Status: {defaultStatus}</p>}
        <div className="two-col">
          <div><label className="field-label" htmlFor="cp-first">First name *</label><input id="cp-first" autoFocus value={v.first} onChange={set('first')} /></div>
          <div><label className="field-label" htmlFor="cp-last">Last name</label><input id="cp-last" value={v.last} onChange={set('last')} /></div>
        </div>
        <label className="field-label" htmlFor="cp-email">Email</label>
        <input id="cp-email" type="email" value={v.email} onChange={set('email')} placeholder="name@company.in" />
        {existing && <p className="warn">{existing.name} already has this email. <button type="button" className="link-btn" onClick={() => { onClose(); openPerson(existing.id) }}>Open {existing.name}</button></p>}
        <label className="field-label" htmlFor="cp-phone">Phone</label>
        <input id="cp-phone" value={v.phone} onChange={set('phone')} placeholder="+91 00000 00000" />
        <label className="field-label" htmlFor="cp-title">Job title</label>
        <input id="cp-title" value={v.title} onChange={set('title')} />
        <label className="field-label" htmlFor="cp-account">Company</label>
        <select id="cp-account" value={v.accountId} onChange={set('accountId')}>
          <option value="">Not in Accounts (type below)</option>
          {state.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {!v.accountId && <input aria-label="Company name" value={v.company} onChange={set('company')} placeholder="Company name" style={{ marginTop: 6 }} />}
        <label className="field-label" htmlFor="cp-desc">Description</label>
        <textarea id="cp-desc" rows={2} value={v.description} onChange={set('description')} />
        {err && <p className="error" role="alert">{err}</p>}
        <div className="modal-foot between">
          <label className="row gap-sm toggle"><input type="checkbox" checked={more} onChange={(e) => setMore(e.target.checked)} /> Create more</label>
          <button type="submit" className="btn btn-primary">Create person</button>
        </div>
      </form>
    </Modal>
  )
}
