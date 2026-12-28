// Groups: the list of groups, a group's views (pipeline board or table), and bulk actions.
// Email all only creates drafts in Messages; a person approves each one before it is sent.
import { useState } from 'react'
import { dispatch, go, openPerson, toast, useClickOutside, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { PageHero } from './Flair.jsx'
import { Modal } from './Accounts.jsx'
import { Avatar, CreatePersonModal } from './Person.jsx'
import { formatINR, relTime, uid } from './lib/store.js'
import { GROUP_EMOJIS, composeDraft, contactCompany, enrichPatch, groupMembers, normalise } from './lib/people.js'

export function GroupsPage() {
  const state = useStore()
  const now = useNow()
  const [creating, setCreating] = useState(false)
  const [menu, setMenu] = useState(null)
  const menuRef = useClickOutside(() => setMenu(null))
  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap"><Icon name="people" /> <h1 className="title-sm">Groups</h1></div>
        <button className="btn" onClick={() => setCreating(true)}><Icon name="plus" /> New group</button>
      </header>
      <PageHero compact art="people" color="#db2777" kicker="Records" title="Lists of people you work with together"
        stats={[{ label: 'Groups', value: state.groups.length }, { label: 'Shared with everyone', value: state.groups.filter((g) => g.visibility === 'shared').length }, { label: 'People in groups', value: new Set(state.groups.flatMap((g) => groupMembers(state, g).map((c) => c.id))).size }]} />
      <div className="table-wrap">
        <table className="grid" aria-label="Groups">
          <thead><tr><th className="sticky-col">Name</th><th>Visibility</th><th>People</th><th>Views</th><th>Creator</th><th>Created</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {state.groups.map((g) => (
              <tr key={g.id} className="clickable" onClick={() => go(`/groups/${g.id}`)}>
                <td className="sticky-col"><a href={`#/groups/${g.id}`} className="acc-name" onClick={(e) => e.stopPropagation()}>{g.emoji} {g.name}</a></td>
                <td>{g.visibility === 'shared' ? <span className="pill"><Icon name="globe" size={11} /> Shared with everyone</span> : <span className="pill"><Icon name="lock" size={11} /> Private</span>}</td>
                <td>{groupMembers(state, g).length}</td>
                <td>{g.views.length}</td>
                <td>{g.creator}</td>
                <td>{relTime(g.createdAt, now)}</td>
                <td onClick={(e) => e.stopPropagation()} className="rel" ref={menu === g.id ? menuRef : undefined}>
                  <button className="icon-btn" aria-label={`Options for ${g.name}`} onClick={() => setMenu(menu === g.id ? null : g.id)}><Icon name="dots" /></button>
                  {menu === g.id && (
                    <div className="menu right" role="menu">
                      <button role="menuitem" className="danger" onClick={() => { setMenu(null); dispatch({ type: 'deleteRecord', kind: 'group', id: g.id }); toast(`${g.name} moved to Deleted items`) }}><Icon name="trash" /> Delete group</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            <tr className="foot"><td className="muted" colSpan={7}>{state.groups.length} groups</td></tr>
          </tbody>
        </table>
      </div>
      {creating && <NewGroupModal onClose={() => setCreating(false)} />}
    </div>
  )
}

export function NewGroupModal({ onClose }) {
  const state = useStore()
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState(GROUP_EMOJIS[0])
  const [visibility, setVisibility] = useState('shared')
  const [template, setTemplate] = useState('pipeline')
  const [err, setErr] = useState('')
  const submit = (e) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) { setErr('Name the group'); return }
    if (state.groups.some((g) => normalise(g.name) === normalise(n))) { setErr(`A group called "${n}" already exists`); return }
    const id = uid('grp')
    dispatch({ type: 'createGroup', id, name: n, emoji, visibility, template })
    toast(`Group "${n}" created`)
    onClose()
    go(`/groups/${id}`)
  }
  return (
    <Modal title="New group" icon="people" onClose={onClose}>
      <form onSubmit={submit} className="form" noValidate>
        <span className="field-label" id="emoji-label">Icon</span>
        <div className="emoji-row" role="radiogroup" aria-labelledby="emoji-label">
          {GROUP_EMOJIS.map((em) => <button type="button" key={em} role="radio" aria-checked={emoji === em} aria-label={`Icon ${em}`} className={`emoji-btn ${emoji === em ? 'on' : ''}`} onClick={() => setEmoji(em)}>{em}</button>)}
        </div>
        <label className="field-label" htmlFor="ng-name">Name *</label>
        <input id="ng-name" autoFocus value={name} onChange={(e) => { setName(e.target.value); setErr('') }} placeholder="e.g. Pune dealers" />
        <fieldset className="radio-set"><legend className="field-label">Who can see it</legend>
          <label><input type="radio" name="vis" checked={visibility === 'shared'} onChange={() => setVisibility('shared')} /> Shared with everyone</label>
          <label><input type="radio" name="vis" checked={visibility === 'private'} onChange={() => setVisibility('private')} /> Private (only you)</label>
        </fieldset>
        <fieldset className="radio-set"><legend className="field-label">Start with</legend>
          <label><input type="radio" name="tpl" checked={template === 'pipeline'} onChange={() => setTemplate('pipeline')} /> Pipeline (Lead → Closed, board and table)</label>
          <label><input type="radio" name="tpl" checked={template === 'list'} onChange={() => setTemplate('list')} /> Simple list (table only)</label>
        </fieldset>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Create group</button></div>
      </form>
    </Modal>
  )
}

export function GroupView({ id, viewId }) {
  const state = useStore()
  const g = state.groups.find((x) => x.id === id)
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState([])
  const [modal, setModal] = useState(null)
  const [viewMenu, setViewMenu] = useState(false)
  const [moreMenu, setMoreMenu] = useState(false)
  const moreRef = useClickOutside(() => setMoreMenu(false))
  const viewRef = useClickOutside(() => setViewMenu(false))
  if (!g) return <div className="center-empty"><p>This group was deleted or doesn't exist.</p><a className="btn" href="#/groups">Back to groups</a></div>
  const view = g.views.find((v) => v.id === viewId) || g.views[0]
  const all = groupMembers(state, g)
  const nq = normalise(q)
  const members = nq ? all.filter((m) => [m.contact.name, m.contact.email, m.contact.title, contactCompany(state, m.contact)].some((v) => normalise(v).includes(nq))) : all
  const live = selected.filter((sid) => all.some((m) => m.contactId === sid))
  const targets = live.length ? all.filter((m) => live.includes(m.contactId)) : all
  const scopeWord = live.length ? `selected (${live.length})` : 'all'

  const enrichAll = () => {
    const ids = targets.map((m) => m.contactId)
    const fields = targets.reduce((n, m) => n + Object.keys(enrichPatch(m.contact)).length, 0)
    const people = targets.filter((m) => Object.keys(enrichPatch(m.contact)).length).length
    if (!fields) { toast('Nothing new to add. These people are already up to date.'); return }
    const batchId = uid('en')
    dispatch({ type: 'enrichContacts', ids, batchId })
    toast(`Enriched ${fields} field${fields === 1 ? '' : 's'} on ${people} ${people === 1 ? 'person' : 'people'}. Every change is logged.`,
      { label: 'Undo all', onClick: () => { dispatch({ type: 'undoBatch', batchId }); toast('Enrich all undone') } })
  }

  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap" ref={moreRef}>
          <span className="group-emoji">{g.emoji}</span> <h1 className="title-sm">{g.name}</h1>
          <span className="muted">/ {view.name}</span>
          <button className="icon-btn" aria-label="Group options" aria-expanded={moreMenu} onClick={() => setMoreMenu((m) => !m)}><Icon name="dots" /></button>
          {moreMenu && (
            <div className="menu" role="menu" style={{ top: 30, left: 40 }}>
              <button role="menuitem" onClick={() => { setMoreMenu(false); setModal({ rename: true }) }}>Rename</button>
              <button role="menuitem" className="danger" onClick={() => { setMoreMenu(false); dispatch({ type: 'deleteRecord', kind: 'group', id: g.id }); toast(`${g.name} moved to Deleted items`); go('/groups') }}><Icon name="trash" /> Delete group</button>
            </div>
          )}
        </div>
        <div className="row gap">
          <button className="btn" onClick={() => setModal({ add: true })}><Icon name="plus" /> Add people</button>
          <button className="btn" onClick={() => setModal({ email: true })}><Icon name="mail" /> Email {scopeWord}</button>
          <button className="btn" onClick={enrichAll}><Icon name="spark" /> Enrich {scopeWord}</button>
          {live.length > 0 && <button className="btn" onClick={() => { dispatch({ type: 'removeFromGroup', groupId: g.id, contactIds: live }); toast(`Removed ${live.length} from ${g.name}`); setSelected([]) }}>Remove from group</button>}
        </div>
      </header>
      <div className="toolbar">
        <div className="row gap" ref={viewRef}>
          <span className="muted">{g.views.length} view{g.views.length === 1 ? '' : 's'}</span>
          <div className="view-tabs" role="tablist" aria-label="Views">
            {g.views.map((v) => (
              <a key={v.id} role="tab" aria-selected={v.id === view.id} className={`tab ${v.id === view.id ? 'active' : ''}`} href={`#/groups/${g.id}/${v.id}`}>
                <Icon name={v.type === 'pipeline' ? 'kanban' : 'table'} size={12} /> {v.name}
              </a>
            ))}
          </div>
          <button className="icon-btn" aria-label="New view" aria-expanded={viewMenu} onClick={() => setViewMenu((m) => !m)}><Icon name="plus" /></button>
          {viewMenu && <NewViewMenu group={g} onDone={() => setViewMenu(false)} />}
        </div>
        <div className="row gap">
          <div className="search mini"><Icon name="search" size={12} /><input aria-label="Search people in this group" placeholder="Search people…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <span className="muted nowrap">{members.length} {members.length === 1 ? 'person' : 'people'}</span>
        </div>
      </div>
      {all.length === 0 ? (
        <div className="center-empty">
          <Icon name="people" size={26} />
          <p><strong>No one in {g.name} yet</strong></p>
          <p className="muted">Add people you already have, or create someone new.</p>
          <button className="btn btn-primary" onClick={() => setModal({ add: true })}><Icon name="plus" /> Add people</button>
        </div>
      ) : view.type === 'pipeline'
        ? <PipelineBoard group={g} members={members} onAdd={(status) => setModal({ add: true, status })} />
        : <PeopleTable group={g} members={members} selected={live} setSelected={setSelected} />}
      {modal?.add && <AddPeopleModal group={g} status={modal.status ?? null} onClose={() => setModal(null)} onCreate={() => setModal({ create: true, status: modal.status ?? null })} />}
      {modal?.create && <CreatePersonModal defaultGroupId={g.id} defaultStatus={modal.status} onClose={() => setModal(null)} />}
      {modal?.rename && <RenameGroupModal group={g} onClose={() => setModal(null)} />}
      {modal?.email && <EmailAllModal group={g} targets={targets} onClose={() => setModal(null)} />}
    </div>
  )
}

function NewViewMenu({ group, onDone }) {
  const [name, setName] = useState('')
  const [type, setType] = useState('table')
  const submit = (e) => {
    e.preventDefault()
    if (!name.trim()) return
    const id = uid('v')
    dispatch({ type: 'addView', groupId: group.id, id, name, viewType: type })
    onDone()
    toast(`View "${name.trim()}" added`)
    go(`/groups/${group.id}/${id}`)
  }
  return (
    <form className="menu new-view" onSubmit={submit} aria-label="New view" style={{ top: 34, left: 80 }}>
      <label className="field-label" htmlFor="nv-name">View name</label>
      <input id="nv-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hot leads" />
      <div className="row gap" role="radiogroup" aria-label="View type">
        <label className="check-row"><input type="radio" name="nvt" checked={type === 'table'} onChange={() => setType('table')} /> Table</label>
        <label className="check-row"><input type="radio" name="nvt" checked={type === 'pipeline'} onChange={() => setType('pipeline')} /> Pipeline</label>
      </div>
      <button className="btn btn-primary btn-sm" type="submit" disabled={!name.trim()}>Add view</button>
    </form>
  )
}

function PipelineBoard({ group, members, onAdd }) {
  const state = useStore()
  const [over, setOver] = useState(null)
  const [adding, setAdding] = useState(false)
  const [statusName, setStatusName] = useState('')
  const columns = [null, ...group.statuses]
  const move = (contactId, status) => {
    const m = group.members.find((x) => x.contactId === contactId)
    if (!m || (m.status || null) === status) return
    const c = state.contacts.find((x) => x.id === contactId)
    dispatch({ type: 'setMemberStatus', groupId: group.id, contactId, status })
    toast(`${c?.name} moved to ${status || 'No status'}`)
  }
  const addStatus = (e) => {
    e.preventDefault()
    const n = statusName.trim()
    if (!n) { setAdding(false); return }
    if (group.statuses.some((s) => normalise(s) === normalise(n))) { toast(`"${n}" already exists`); return }
    dispatch({ type: 'addStatus', groupId: group.id, name: n })
    setStatusName(''); setAdding(false)
    toast(`Status "${n}" added`)
  }
  return (
    <div className="board" aria-label="Pipeline board">
      {columns.map((s) => {
        const key = s || '__none'
        const cards = members.filter((m) => (m.status || null) === s)
        const value = cards.reduce((n, m) => n + (Number(m.contact.dealValue) || 0), 0)
        return (
          <section key={key} className={`board-col ${over === key ? 'over' : ''}`} aria-label={`${s || 'No status'} column`}
            onDragOver={(e) => { e.preventDefault(); setOver(key) }} onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); setOver(null); move(e.dataTransfer.getData('text/plain'), s) }}>
            <div className="board-head">
              <span className={`status-chip ${s ? '' : 'none'}`}>{s || 'No status'}</span>
              <span className="muted">{cards.length}</span>
              {value > 0 && <span className="muted board-val">{formatINR(value)}</span>}
              <button className="icon-btn tiny" aria-label={`Add person to ${s || 'No status'}`} onClick={() => onAdd(s)}><Icon name="plus" size={12} /></button>
            </div>
            <div className="board-cards">
              {cards.map((m) => <PersonCard key={m.contactId} m={m} group={group} />)}
              {!cards.length && <div className="board-empty muted">Drop people here</div>}
            </div>
          </section>
        )
      })}
      <div className="board-col add-col">
        {adding ? (
          <form onSubmit={addStatus}>
            <label htmlFor="new-status" className="sr-only">New status name</label>
            <input id="new-status" autoFocus value={statusName} onChange={(e) => setStatusName(e.target.value)} onBlur={addStatus} placeholder="Status name" />
          </form>
        ) : <button className="btn btn-ghost" onClick={() => setAdding(true)}><Icon name="plus" /> New status</button>}
      </div>
    </div>
  )
}

function PersonCard({ m, group }) {
  const state = useStore()
  const c = m.contact
  const notes = state.notes.filter((n) => n.contactId === c.id).length
  const tasks = state.tasks.filter((t) => t.contactId === c.id && !t.done).length
  const company = contactCompany(state, c)
  return (
    <button className="p-card" draggable aria-label={`Open ${c.name}`}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', c.id); e.dataTransfer.effectAllowed = 'move' }}
      onClick={() => openPerson(c.id, group.id)}>
      <div className="row gap-sm p-card-name"><Avatar name={c.name} size={20} /> <strong className="truncate">{c.name}</strong></div>
      {company && <div className="p-card-line"><Icon name="building" size={11} /> <span className="truncate">{company}</span></div>}
      {c.title && <div className="p-card-line"><Icon name="person" size={11} /> <span className="truncate">{c.title}</span></div>}
      {c.channel && <div className="p-card-line"><span className="tag tag-1">{c.channel}</span></div>}
      {c.dealValue ? <div className="p-card-line"><Icon name="rupee" size={11} /> {formatINR(c.dealValue)}</div> : null}
      {(notes > 0 || tasks > 0) && <div className="p-card-line muted">{notes > 0 && <span><Icon name="note" size={11} /> {notes}</span>} {tasks > 0 && <span><Icon name="check" size={11} /> {tasks}</span>}</div>}
    </button>
  )
}

function PeopleTable({ group, members, selected, setSelected }) {
  const state = useStore()
  const now = useNow()
  const allOn = members.length > 0 && members.every((m) => selected.includes(m.contactId))
  const toggle = (id) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const lastTouch = (id) => state.interactions.filter((i) => i.contactId === id).reduce((mx, i) => Math.max(mx, i.at), 0)
  return (
    <div className="table-wrap">
      <table className="grid" aria-label={`${group.name} people`}>
        <thead>
          <tr>
            <th className="check-col"><input type="checkbox" aria-label="Select all" checked={allOn} onChange={() => setSelected(allOn ? [] : members.map((m) => m.contactId))} /></th>
            <th className="sticky-col">{members.length} People</th><th>Company</th><th>Job title</th><th>Emails</th>
            {group.statuses.length > 0 && <th>Status</th>}
            <th>Channel</th><th>Deal value</th><th>Tags</th>
            {state.fields.map((f) => <th key={f.id}>{f.name}</th>)}
            <th>Last interaction</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => {
            const c = m.contact
            const t = lastTouch(c.id)
            return (
              <tr key={c.id} className="clickable" onClick={() => openPerson(c.id, group.id)}>
                <td className="check-col" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${c.name}`} checked={selected.includes(c.id)} onChange={() => toggle(c.id)} /></td>
                <td className="sticky-col"><span className="row gap-sm"><Avatar name={c.name} size={18} /> {c.name}</span></td>
                <td>{contactCompany(state, c) || <span className="muted">—</span>}</td>
                <td>{c.title || <span className="muted">—</span>}</td>
                <td>{c.email || <span className="muted">—</span>}</td>
                {group.statuses.length > 0 && (
                  <td onClick={(e) => e.stopPropagation()}>
                    <select className="inline-select" aria-label={`Status for ${c.name}`} value={m.status || ''} onChange={(e) => { dispatch({ type: 'setMemberStatus', groupId: group.id, contactId: c.id, status: e.target.value || null }); toast(`${c.name}: ${e.target.value || 'No status'}`) }}>
                      <option value="">No status</option>{group.statuses.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </td>
                )}
                <td>{c.channel ? <span className="tag tag-1">{c.channel}</span> : <span className="muted">—</span>}</td>
                <td>{c.dealValue ? formatINR(c.dealValue) : <span className="muted">—</span>}</td>
                <td>{c.tags.length ? c.tags.map((tg, i) => <span key={tg} className={`tag tag-${i % 5}`}>{tg}</span>) : <span className="muted">—</span>}</td>
                {state.fields.map((f) => <td key={f.id}>{c.custom?.[f.id] || <span className="muted">—</span>}</td>)}
                <td>{t ? relTime(t, now) : <span className="muted">No interactions</span>}</td>
              </tr>
            )
          })}
          {!members.length && <tr><td colSpan={12} className="muted">No one matches that search</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

function AddPeopleModal({ group, status, onClose, onCreate }) {
  const state = useStore()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState([])
  const outside = state.contacts.filter((c) => !group.members.some((m) => m.contactId === c.id))
  const nq = normalise(q)
  const list = nq ? outside.filter((c) => [c.name, c.email, contactCompany(state, c)].some((v) => normalise(v).includes(nq))) : outside
  const add = () => {
    dispatch({ type: 'addToGroup', groupId: group.id, contactIds: picked, status })
    toast(`Added ${picked.length} ${picked.length === 1 ? 'person' : 'people'} to ${group.name}`)
    onClose()
  }
  return (
    <Modal title={`Add people to ${group.name}${status ? ` · ${status}` : ''}`} icon="people" onClose={onClose}>
      <input autoFocus aria-label="Search people to add" placeholder="Search people…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="pick-list">
        {list.length ? list.map((c) => (
          <label key={c.id} className="check-row">
            <input type="checkbox" checked={picked.includes(c.id)} onChange={() => setPicked(picked.includes(c.id) ? picked.filter((x) => x !== c.id) : [...picked, c.id])} />
            <Avatar name={c.name} size={18} /> {c.name} <span className="muted truncate">{contactCompany(state, c)}</span>
          </label>
        )) : <p className="muted">{outside.length ? 'No one matches that search.' : 'Everyone is already in this group.'}</p>}
      </div>
      <div className="modal-foot between">
        <button className="btn btn-ghost" onClick={onCreate}><Icon name="plus" /> Create a new person</button>
        <button className="btn btn-primary" disabled={!picked.length} onClick={add}>Add {picked.length || ''} {picked.length === 1 ? 'person' : 'people'}</button>
      </div>
    </Modal>
  )
}

function EmailAllModal({ group, targets, onClose }) {
  const state = useStore()
  const withEmail = targets.filter((m) => m.contact.email)
  const pending = new Set(state.outbox.filter((d) => d.status === 'pending' && d.channel === 'email').map((d) => d.contactId))
  const fresh = withEmail.filter((m) => !pending.has(m.contactId))
  const skipped = targets.length - withEmail.length
  const create = () => {
    const drafts = fresh.map((m) => {
      const d = composeDraft(state, m.contact, { channel: 'email', group })
      return { contactId: m.contactId, channel: 'email', to: m.contact.email, subject: d.subject, body: d.body, groupId: group.id }
    })
    dispatch({ type: 'queueDrafts', drafts, groupName: group.name })
    toast(`${drafts.length} draft${drafts.length === 1 ? '' : 's'} waiting for your approval`, { label: 'Review', onClick: () => go('/messages') })
    onClose()
  }
  return (
    <Modal title={`Email ${targets.length === groupMembers(state, group).length ? 'everyone' : 'selected people'} in ${group.name}`} icon="mail" onClose={onClose}>
      <p><span className="spark">✳</span> Certis will write one personal draft for each person. <strong>Nothing is sent</strong> until you approve each draft in Messages.</p>
      <ul className="compact-list">
        {fresh.map((m) => <li key={m.contactId}>{m.contact.name} <span className="muted">&lt;{m.contact.email}&gt;</span></li>)}
      </ul>
      {withEmail.length > fresh.length && <p className="muted">{withEmail.length - fresh.length} already {withEmail.length - fresh.length === 1 ? 'has a draft' : 'have drafts'} waiting in Messages and will be skipped.</p>}
      {skipped > 0 && <p className="muted">{skipped} {skipped === 1 ? 'person has' : 'people have'} no email and will be skipped.</p>}
      <div className="modal-foot"><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!fresh.length} onClick={create}>Create {fresh.length} draft{fresh.length === 1 ? '' : 's'}</button></div>
    </Modal>
  )
}

function RenameGroupModal({ group, onClose }) {
  const [name, setName] = useState(group.name)
  const [emoji, setEmoji] = useState(group.emoji)
  const submit = (e) => {
    e.preventDefault()
    if (!name.trim()) return
    dispatch({ type: 'renameGroup', id: group.id, name, emoji })
    toast('Group renamed')
    onClose()
  }
  return (
    <Modal title="Rename group" icon="people" onClose={onClose}>
      <form onSubmit={submit} className="form">
        <div className="emoji-row" role="radiogroup" aria-label="Icon">
          {GROUP_EMOJIS.map((em) => <button type="button" key={em} role="radio" aria-checked={emoji === em} aria-label={`Icon ${em}`} className={`emoji-btn ${emoji === em ? 'on' : ''}`} onClick={() => setEmoji(em)}>{em}</button>)}
        </div>
        <label className="field-label" htmlFor="rg-name">Name</label>
        <input id="rg-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        <div className="modal-foot"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary" disabled={!name.trim()}>Save</button></div>
      </form>
    </Modal>
  )
}
