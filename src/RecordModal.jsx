import { useState } from 'react'
import { dispatch, toast, useStore } from './hooks.js'
import { Modal } from './Accounts.jsx'
import { STAGES } from './lib/store.js'

const FIELDS = {
  contact: [['name', 'Name', 'text', true], ['title', 'Job title', 'text'], ['email', 'Email', 'email'], ['accountId', 'Account', 'account']],
  opportunity: [['name', 'Name', 'text', true], ['accountId', 'Account', 'account', true], ['stage', 'Stage', 'stage'], ['value', 'Value (₹)', 'number']],
  task: [['title', 'Title', 'text', true], ['accountId', 'Account', 'account'], ['due', 'Due date', 'date']],
  note: [['title', 'Title', 'text', true], ['accountId', 'Account', 'account'], ['body', 'Note', 'textarea']],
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
    if (kind === 'note') r.body = r.body || ''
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
