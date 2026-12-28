import { useState } from 'react'
import { dispatch, go, toast, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { Modal } from './Accounts.jsx'
import { STAGES, uid } from './lib/store.js'
import { CreatePersonModal } from './Person.jsx'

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

// ---------- Create opportunity: the deal, and its company and contact person if they are new ----------
const NEW = '__new'
export function CreateOpportunityModal({ defaultAccountId = '', onClose }) {
  const state = useStore()
  const [v, setV] = useState({ name: '', accountId: defaultAccountId, company: '', stage: 'Discovery', value: '' })
  const [err, setErr] = useState('')
  const set = (k) => (e) => { const val = e.target.value; setV((s) => ({ ...s, [k]: val })); setErr('') }
  const newCompany = v.accountId === NEW
  const submit = (e) => {
    e.preventDefault()
    if (!v.name.trim()) { setErr('Deal name is required'); return }
    if (!v.accountId) { setErr('Pick a company, or add a new one'); return }
    if (newCompany && !v.company.trim()) { setErr('Company name is required'); return }
    const accountId = newCompany ? uid('acc') : v.accountId
    const primary = newCompany ? null : state.contacts.find((c) => c.accountId === accountId)
    const actions = []
    if (newCompany) actions.push({ type: 'createAccount', id: accountId, name: v.company.trim() })
    actions.push({ type: 'createRecord', kind: 'opportunity', record: { name: v.name.trim(), accountId, contactId: primary?.id || null, stage: v.stage, value: Number(String(v.value).replace(/[^0-9.]/g, '')) || 0, lastInteraction: Date.now() } })
    dispatch(actions)
    toast(`Deal created${newCompany ? ', with a new company' : ''}`, { label: 'Open company', onClick: () => go(`/accounts/${accountId}`) })
    onClose()
  }
  return (
    <Modal title="Create opportunity" icon="rings" onClose={onClose}>
      <form onSubmit={submit} className="form co-form" noValidate>
        <label className="field-label" htmlFor="co-name">Deal name *</label>
        <input id="co-name" autoFocus value={v.name} onChange={set('name')} placeholder="For example, Dealer CRM rollout (6 outlets)" />
        <label className="field-label" htmlFor="co-account">Company *</label>
        <select id="co-account" value={v.accountId} onChange={set('accountId')}>
          <option value="">Pick a company</option>
          <option value={NEW}>+ New company…</option>
          {state.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {newCompany && <input aria-label="New company name" className="co-sub" value={v.company} onChange={set('company')} placeholder="Company name" />}
        <div className="two-col">
          <div><label className="field-label" htmlFor="co-stage">Stage</label><select id="co-stage" value={v.stage} onChange={set('stage')}>{STAGES.map((st) => <option key={st}>{st}</option>)}</select></div>
          <div><label className="field-label" htmlFor="co-value">Value (₹)</label><input id="co-value" inputMode="numeric" value={v.value} onChange={set('value')} placeholder="480000" /></div>
        </div>
        <p className="muted fine">Add people with Create person. A deal at an existing company is linked to its first contact.</p>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Create opportunity</button></div>
      </form>
    </Modal>
  )
}

// The two create buttons every Opportunities view carries.
export function OppsActions({ children }) {
  const [modal, setModal] = useState(null)
  return (
    <div className="row gap wrap opps-actions">
      {children}
      <button className="btn" onClick={() => setModal('person')}><Icon name="person" /> Create person</button>
      <button className="btn btn-primary" onClick={() => setModal('deal')}><Icon name="plus" /> Create opportunity</button>
      {modal === 'person' && <CreatePersonModal onClose={() => setModal(null)} />}
      {modal === 'deal' && <CreateOpportunityModal onClose={() => setModal(null)} />}
    </div>
  )
}
