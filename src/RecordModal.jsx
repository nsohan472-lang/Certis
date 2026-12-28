import { useState } from 'react'
import { dispatch, go, toast, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { Modal } from './Accounts.jsx'
import { STAGES, uid } from './lib/store.js'
import { CreatePersonModal, EMAIL_RE, PHONE_RE } from './Person.jsx'
import { MicButton, callApi } from './Voice.jsx'
import { normalise } from './lib/people.js'
import { mergeDeal, parseDeal } from './lib/voiceDeal.js'

const FIELDS = {
  contact: [['name', 'Name', 'text', true], ['title', 'Job title', 'text'], ['email', 'Email', 'email'], ['accountId', 'Account', 'account']],
  opportunity: [['name', 'Name', 'text', true], ['accountId', 'Account', 'account', true], ['stage', 'Stage', 'stage'], ['value', 'Value (₹)', 'number']],
  task: [['title', 'Title', 'text', true], ['accountId', 'Account', 'account'], ['due', 'Due date', 'date']],
  meeting: [['title', 'Title', 'text', true], ['accountId', 'Account', 'account'], ['start', 'Starts', 'datetime-local', true]],
}

export function RecordModal({ kind, accountId = '', onClose }) {
  const state = useStore()
  const [values, setValues] = useState({ accountId, stage: 'Discovery' })
  const [error, setError] = useState('')
  const fields = FIELDS[kind]
  const set = (k, v) => { setValues((s) => ({ ...s, [k]: v })); setError('') }

  const submit = (e) => {
    e.preventDefault()
    const missing = fields.filter(([k, , , req]) => req && !String(values[k] || '').trim())
    if (missing.length) { setError(`${missing.map((m) => m[1]).join(' and ')} ${missing.length > 1 ? 'are' : 'is'} required`); return }
    const r = { ...values }
    if (!r.accountId) r.accountId = null
    if (kind === 'opportunity') { r.value = Number(r.value) || 0; r.lastInteraction = Date.now() }
    if (kind === 'task') { r.due = r.due ? new Date(`${r.due}T18:00`).getTime() : null; r.done = false; r.source = 'manual' }
    if (kind === 'meeting') { r.start = new Date(r.start).getTime(); r.attendees = [state.user.name]; r.notes = '' }
    if (kind === 'contact') { r.title = r.title || ''; r.email = r.email || '' }
    dispatch({ type: 'createRecord', kind, record: r })
    toast(`${kind[0].toUpperCase() + kind.slice(1)} created`)
    onClose()
  }

  return (
    <Modal title={`New ${kind}`} onClose={onClose}>
      <form onSubmit={submit} className="form" noValidate>
        {fields.map(([k, label, type, req]) => (
          <div key={k}>
            <label className="field-label" htmlFor={`f-${k}`}>{label}{req ? ' *' : ''}</label>
            {type === 'account' ? (
              <select id={`f-${k}`} value={values[k] || ''} onChange={(e) => set(k, e.target.value)}>
                <option value="">No account</option>
                {state.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            ) : type === 'stage' ? (
              <select id={`f-${k}`} value={values[k]} onChange={(e) => set(k, e.target.value)}>{STAGES.map((s) => <option key={s}>{s}</option>)}</select>
            ) : type === 'textarea' ? (
              <textarea id={`f-${k}`} rows={4} value={values[k] || ''} onChange={(e) => set(k, e.target.value)} />
            ) : (
              <input id={`f-${k}`} type={type} value={values[k] || ''} onChange={(e) => set(k, e.target.value)} autoFocus={k === fields[0][0]} />
            )}
          </div>
        ))}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Create</button></div>
      </form>
    </Modal>
  )
}

// ---------- Create opportunity: the deal, its company and its contact person (new or existing) ----------
// "Fill by voice" listens, asks Sarvam (through api/voice.js) to pick out the fields, and fills the form.
// Nothing is created until the person checks the form and presses Create opportunity.
const NEW = '__new'
const contactsAt = (state, accountId) => state.contacts.filter((c) => c.accountId === accountId)
export function CreateOpportunityModal({ defaultAccountId = '', prefill = null, onClose, onCreated }) {
  const state = useStore()
  const firstContact = (id) => (id && id !== NEW ? contactsAt(state, id)[0]?.id || '' : '')
  const [v, setV] = useState(() => {
    const base = { name: '', accountId: defaultAccountId, company: '', stage: 'Discovery', value: '', contactId: firstContact(defaultAccountId), p: { name: '', email: '', phone: '', title: '' } }
    if (!prefill) return base
    const known = prefill.accountId && state.accounts.some((x) => x.id === prefill.accountId)
    return { ...base, name: prefill.name || '', accountId: known ? prefill.accountId : prefill.company ? NEW : '', company: known ? '' : prefill.company || '',
      contactId: prefill.contact?.name || prefill.contact?.email ? NEW : known ? firstContact(prefill.accountId) : '', p: { ...base.p, ...(prefill.contact || {}) } }
  })
  const [err, setErr] = useState('')
  const [heard, setHeard] = useState(null) // { text, fields: [...] } after Fill by voice
  const [thinking, setThinking] = useState(false)
  const set = (k) => (e) => { const val = e.target.value; setV((s) => ({ ...s, [k]: val })); setErr('') }
  const setP = (k) => (e) => { const val = e.target.value; setV((s) => ({ ...s, p: { ...s.p, [k]: val } })); setErr('') }
  const pickCompany = (e) => { const id = e.target.value; setV((s) => ({ ...s, accountId: id, contactId: id === NEW ? (s.contactId === NEW ? NEW : '') : firstContact(id) })); setErr('') }
  const newCompany = v.accountId === NEW
  const people = v.accountId && !newCompany ? contactsAt(state, v.accountId) : []
  const newPerson = v.contactId === NEW
  const dupe = newPerson && v.p.email.trim() && state.contacts.find((c) => [c.email, ...(c.altEmails || [])].some((x) => normalise(x) === normalise(v.p.email)))

  const fillFromVoice = async (text) => {
    setThinking(true); setErr('')
    const local = parseDeal(text, state.accounts)
    let ai = null
    try { ai = (await callApi('voice', { action: 'extract', text, companies: state.accounts.map((x) => x.name).slice(0, 80) })).deal } catch { /* the local reading still fills the form */ }
    const d = mergeDeal(ai, local, state.accounts)
    setThinking(false)
    // Work out the fields outside the state updater: React may run an updater twice.
    const c = d.contact
    const existing = d.accountId && c.name ? contactsAt(state, d.accountId).find((x) => normalise(x.name).startsWith(normalise(c.name)) || (c.email && normalise(x.email) === normalise(c.email))) : null
    const newPerson = !existing && (c.name || c.email || c.phone)
    const filled = [
      d.name && 'deal name',
      d.accountId ? 'company' : d.company && 'new company',
      d.stage && 'stage',
      d.value && 'value',
      existing ? 'contact person' : newPerson && 'new contact person',
    ].filter(Boolean)
    setV((s) => {
      const next = { ...s, p: { ...s.p } }
      if (d.name) next.name = d.name
      if (d.accountId) { next.accountId = d.accountId; next.company = '' }
      else if (d.company) { next.accountId = NEW; next.company = d.company }
      if (d.stage) next.stage = d.stage
      if (d.value) next.value = String(d.value)
      if (existing) next.contactId = existing.id
      else if (newPerson) { next.contactId = NEW; next.p = { name: c.name, email: c.email, phone: c.phone, title: c.title } }
      else if (next.accountId !== s.accountId) next.contactId = firstContact(next.accountId)
      return next
    })
    setHeard({ text, fields: filled })
  }

  const submit = (e) => {
    e.preventDefault()
    if (!v.name.trim()) { setErr('Deal name is required'); return }
    if (!v.accountId) { setErr('Pick a company, or add a new one'); return }
    if (newCompany && !v.company.trim()) { setErr('Company name is required'); return }
    if (newPerson) {
      if (!v.p.name.trim()) { setErr('Contact person: name is required, or pick "No contact yet"'); return }
      if (v.p.email.trim() && !EMAIL_RE.test(v.p.email.trim())) { setErr('Contact person: enter an email like name@company.in'); return }
      if (v.p.phone.trim() && !PHONE_RE.test(v.p.phone.trim())) { setErr('Contact person: enter a phone number with at least 8 digits'); return }
    }
    const accountId = newCompany ? uid('acc') : v.accountId
    const contactId = newPerson ? uid('con') : v.contactId || null
    const actions = []
    if (newCompany) actions.push({ type: 'createAccount', id: accountId, name: v.company.trim() })
    if (newPerson) actions.push({ type: 'createRecord', kind: 'contact', record: { id: contactId, name: v.p.name.trim(), email: v.p.email.trim(), phone: v.p.phone.trim(), title: v.p.title.trim(), accountId, company: '', description: '' } })
    const oppId = uid('opp')
    actions.push({ type: 'createRecord', kind: 'opportunity', record: { id: oppId, name: v.name.trim(), accountId, contactId, stage: v.stage, value: Number(String(v.value).replace(/[^0-9.]/g, '')) || 0, lastInteraction: Date.now() } })
    dispatch(actions)
    const extra = [newCompany && 'a new company', newPerson && 'a new contact person'].filter(Boolean).join(' and ')
    toast(`Deal created${extra ? `, with ${extra}` : ''}`, { label: 'Open company', onClick: () => go(`/accounts/${accountId}`) })
    onCreated?.({ oppId, accountId, contactId })
    onClose()
  }
  return (
    <Modal title="Create opportunity" icon="rings" onClose={onClose}>
      <form onSubmit={submit} className="form co-form" noValidate>
        <div className="co-body">
          <div className="co-voice">
            <MicButton onText={fillFromVoice} label="Fill by voice" showLabel className="co-mic" />
            <span className="muted fine-inline">{thinking ? 'Filling in the form…' : 'Say the deal, company, value, stage and contact. Any Indian language works.'}</span>
          </div>
          {heard && (
            <p className="co-heard" role="status">
              <Icon name="mic" size={12} /> Heard: “{heard.text}”. {heard.fields.length ? <>Filled {heard.fields.join(', ')}: <strong>check before saving</strong>.</> : 'Nothing to fill from that. Try again, or type it in.'}
            </p>
          )}
          <label className="field-label" htmlFor="co-name">Deal name *</label>
          <input id="co-name" autoFocus value={v.name} onChange={set('name')} placeholder="For example, Dealer CRM rollout (6 outlets)" />
          <label className="field-label" htmlFor="co-account">Company *</label>
          <select id="co-account" value={v.accountId} onChange={pickCompany}>
            <option value="">Pick a company</option>
            <option value={NEW}>+ New company…</option>
            {state.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          {newCompany && <input aria-label="New company name" className="co-sub" value={v.company} onChange={set('company')} placeholder="Company name" />}
          <div className="two-col">
            <div><label className="field-label" htmlFor="co-stage">Stage</label><select id="co-stage" value={v.stage} onChange={set('stage')}>{STAGES.map((st) => <option key={st}>{st}</option>)}</select></div>
            <div><label className="field-label" htmlFor="co-value">Value (₹)</label><input id="co-value" inputMode="numeric" value={v.value} onChange={set('value')} placeholder="480000" /></div>
          </div>
          <fieldset className="co-person">
            <legend className="field-label">Contact person</legend>
            <label className="sr-only" htmlFor="co-contact">Contact person</label>
            <select id="co-contact" value={v.contactId} onChange={set('contactId')} disabled={!v.accountId}>
              <option value="">{v.accountId ? 'No contact yet' : 'Pick a company first'}</option>
              <option value={NEW}>+ New person…</option>
              {people.map((c) => <option key={c.id} value={c.id}>{c.name}{c.title ? ` · ${c.title}` : ''}</option>)}
            </select>
            {newPerson && (
              <div className="co-new-person">
                <div className="two-col">
                  <div><label className="field-label" htmlFor="co-p-name">Name *</label><input id="co-p-name" value={v.p.name} onChange={setP('name')} placeholder="Full name" /></div>
                  <div><label className="field-label" htmlFor="co-p-title">Role</label><input id="co-p-title" value={v.p.title} onChange={setP('title')} placeholder="For example, Sales head" /></div>
                </div>
                <div className="two-col">
                  <div><label className="field-label" htmlFor="co-p-email">Email</label><input id="co-p-email" type="email" value={v.p.email} onChange={setP('email')} placeholder="name@company.in" /></div>
                  <div><label className="field-label" htmlFor="co-p-phone">Phone</label><input id="co-p-phone" value={v.p.phone} onChange={setP('phone')} placeholder="+91 00000 00000" /></div>
                </div>
                {dupe && <p className="warn">{dupe.name} already has this email. Pick them from the list instead, if it is the same person.</p>}
              </div>
            )}
          </fieldset>
          {err && <p className="error" role="alert">{err}</p>}
        </div>
        <div className="modal-foot co-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Create opportunity</button></div>
      </form>
    </Modal>
  )
}

// The two create buttons every Opportunities view carries.
// Create person shows only on the People tab; on Deals and Companies, people are added inside Create opportunity.
export function OppsActions({ children, person = false }) {
  const [modal, setModal] = useState(null)
  return (
    <div className="row gap wrap opps-actions">
      {children}
      {person && <button className="btn" onClick={() => setModal('person')}><Icon name="person" /> Create person</button>}
      <button className="btn btn-primary" onClick={() => setModal('deal')}><Icon name="plus" /> Create opportunity</button>
      {modal === 'person' && <CreatePersonModal onClose={() => setModal(null)} />}
      {modal === 'deal' && <CreateOpportunityModal onClose={() => setModal(null)} />}
    </div>
  )
}
