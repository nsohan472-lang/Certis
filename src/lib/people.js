// People, groups, custom fields, the approval queue (Messages), duplicates and recaps.
// Pure functions only, so node --test can cover them. All people, companies, emails and phone
// numbers are synthetic; phone numbers use the +91 00000 range, which no real Indian number uses.

import { DAY, HOUR, uid } from './store.js'

export const CHANNELS = ['Referral', 'Website', 'WhatsApp', 'Walk-in', 'LinkedIn', 'Event', 'Outbound']
export const GROUP_EMOJIS = ['🔥', '⭐', '🤝', '🌱', '🚀', '🏁', '📦', '💼', '🎯', '🧭']
export const PIPELINE_STATUSES = ['Lead', 'Qualified', 'Follow-up', 'Closed-won', 'Closed-lost']
export const FIELD_TYPES = [
  { key: 'text', label: 'Text' },
  { key: 'number', label: 'Number' },
  { key: 'date', label: 'Date' },
  { key: 'select', label: 'Single select' },
]

// Built-in person fields shown in the person panel, in order. Custom fields follow them.
export const PERSON_FIELDS = [
  { key: 'status', label: 'Status', groupOnly: true },
  { key: 'channel', label: 'Channel' },
  { key: 'owner', label: 'Prospect owner' },
  { key: 'dealValue', label: 'Deal value' },
  { key: 'company', label: 'Company' },
  { key: 'title', label: 'Job title' },
  { key: 'emails', label: 'Emails' },
  { key: 'phones', label: 'Phones' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'location', label: 'Location' },
  { key: 'tags', label: 'Tags' },
  { key: 'description', label: 'Description' },
]

// Synthetic "public profile" facts used by Enrich. Only empty fields are filled.
export const PEOPLE_ENRICH = {
  'priya nair': { title: 'Dealer Principal', phone: '+91 00000 00211', linkedin: 'priya-nair-d2w', location: 'Hubballi' },
  'vikram singh': { title: 'Owner', phone: '+91 00000 00212', linkedin: 'vikram-singh-hah', location: 'Indore' },
  'anita desai': { phone: '+91 00000 00213', linkedin: 'anita-desai-ev', location: 'Kolhapur' },
  'ravi kulkarni': { linkedin: 'ravi-kulkarni-sgm', location: 'Pune' },
  'meera iyer': { phone: '+91 00000 00214', linkedin: 'meera-iyer-kaveri', location: 'Mysuru' },
  'arjun mehta': { phone: '+91 00000 00215', location: 'Bengaluru' },
  'fatima shaikh': { linkedin: 'fatima-shaikh-cfl', location: 'Mumbai' },
}

export function personDefaults(now, owner) {
  return { title: '', email: '', altEmails: [], phone: '', altPhones: [], channel: '', owner, dealValue: null, company: '', linkedin: '', location: '', tags: [], description: '', custom: {}, createdAt: now, accountId: null }
}

export function seedPeople(now, owner) {
  const d = personDefaults(now, owner)
  const people = [
    { ...d, id: 'con_ravi', name: 'Ravi Kulkarni', title: 'Sales Head', accountId: 'acc_sgm', email: 'ravi.k@shreeganeshmotors.example.in', phone: '+91 00000 00101', channel: 'Referral', dealValue: 480000, tags: ['Decision maker'], createdAt: now - 40 * DAY, custom: { fld_next: 'Share test-ride export by Friday', fld_vertical: 'Automotive' } },
    { ...d, id: 'con_meera', name: 'Meera Iyer', title: 'Procurement Manager', accountId: 'acc_kaveri', email: 'meera@kaveriagro.example.in', channel: 'Event', dealValue: 250000, createdAt: now - 25 * DAY, custom: { fld_vertical: 'Agri' } },
    { ...d, id: 'con_arjun', name: 'Arjun Mehta', title: 'Co-founder', accountId: 'acc_nimbus', email: 'arjun@nimbusfintech.example.in', channel: 'LinkedIn', dealValue: 120000, createdAt: now - 12 * DAY, custom: { fld_vertical: 'Fintech' } },
    { ...d, id: 'con_fatima', name: 'Fatima Shaikh', title: 'VP Operations', accountId: 'acc_coastal', email: 'fatima.s@coastalfreight.example.in', phone: '+91 00000 00104', channel: 'Outbound', dealValue: 900000, tags: ['Champion'], createdAt: now - 90 * DAY, custom: { fld_vertical: 'Logistics' } },
    { ...d, id: 'con_priya', name: 'Priya Nair', company: 'Deccan Two-Wheelers', email: 'priya@deccan2w.example.in', channel: 'WhatsApp', dealValue: 150000, createdAt: now - 6 * DAY },
    { ...d, id: 'con_vikram', name: 'Vikram Singh', company: 'Highway Auto Hub', email: 'vikram@highwayauto.example.in', channel: 'Walk-in', dealValue: 90000, createdAt: now - 4 * DAY },
    { ...d, id: 'con_anita', name: 'Anita Desai', title: 'Regional Manager', company: 'Sahyadri EV', email: 'anita@sahyadriev.example.in', channel: 'Website', dealValue: 300000, createdAt: now - 9 * DAY },
    // A duplicate of Ravi, entered from a business card: same email in different case.
    { ...d, id: 'con_ravi_dup', name: 'Ravi K.', company: 'Shree Ganesh Motors', email: 'RAVI.K@shreeganeshmotors.example.in', channel: 'Event', createdAt: now - 3 * DAY },
  ]
  const member = (contactId, status, daysAgo) => ({ contactId, status, addedAt: now - daysAgo * DAY, addedBy: owner })
  const groups = [
    {
      id: 'grp_leads', name: 'Dealer leads', emoji: '🔥', visibility: 'shared', creator: owner, createdAt: now - 20 * DAY,
      statuses: [...PIPELINE_STATUSES],
      members: [member('con_priya', 'Lead', 6), member('con_vikram', 'Lead', 4), member('con_anita', 'Qualified', 9), member('con_ravi', 'Follow-up', 20), member('con_ravi_dup', null, 3)],
      views: [{ id: 'v_leads_pipe', name: 'Pipeline', type: 'pipeline' }, { id: 'v_leads_all', name: 'All leads', type: 'table' }],
    },
    {
      id: 'grp_clients', name: 'Key clients', emoji: '⭐', visibility: 'shared', creator: owner, createdAt: now - 60 * DAY,
      statuses: ['Onboarding', 'Active', 'At risk'],
      members: [member('con_fatima', 'Active', 60), member('con_meera', 'Onboarding', 20)],
      views: [{ id: 'v_clients_all', name: 'All clients', type: 'table' }, { id: 'v_clients_pipe', name: 'Health', type: 'pipeline' }],
    },
    {
      id: 'grp_partners', name: 'Partners', emoji: '🤝', visibility: 'shared', creator: owner, createdAt: now - 30 * DAY,
      statuses: [], members: [member('con_arjun', null, 10)],
      views: [{ id: 'v_partners_all', name: 'All partners', type: 'table' }],
    },
    {
      id: 'grp_mine', name: 'My follow-ups', emoji: '🌱', visibility: 'private', creator: owner, createdAt: now - 5 * DAY,
      statuses: [], members: [member('con_meera', null, 5)],
      views: [{ id: 'v_mine_all', name: 'All people', type: 'table' }],
    },
  ]
  return {
    contacts: people,
    groups,
    fields: [
      { id: 'fld_next', name: 'Next steps', type: 'text' },
      { id: 'fld_vertical', name: 'Vertical', type: 'select', options: ['Automotive', 'Agri', 'Fintech', 'Logistics', 'Pharma'] },
    ],
    hiddenFields: [],
    interactions: [
      { id: 'int_1', contactId: 'con_ravi', kind: 'call', text: 'Call: walked through the test-ride export; wants it weekly.', at: now - 6 * HOUR, by: owner },
      { id: 'int_2', contactId: 'con_ravi', kind: 'email', text: 'Email sent: "Dealer CRM rollout: pricing for 6 outlets"', at: now - 5 * DAY, by: owner },
      { id: 'int_3', contactId: 'con_priya', kind: 'whatsapp', text: 'WhatsApp: asked for a demo at the Hubballi showroom.', at: now - 2 * DAY, by: owner },
      { id: 'int_4', contactId: 'con_meera', kind: 'email', text: 'Email sent: "Revised proposal for the distributor pilot"', at: now - 17 * DAY, by: owner },
    ],
    outbox: [],
    team: [{ email: 'asha.rao@example.in', name: owner, role: 'Admin', status: 'active' }],
    importStatus: null,
    recapEnabled: false,
    recaps: {},
    dismissedDuplicates: [],
  }
}

// ---------- queries ----------
export function contactCompany(state, c) {
  if (!c) return ''
  return state.accounts.find((a) => a.id === c.accountId)?.name || c.company || ''
}

export function groupMembers(state, group) {
  if (!group) return []
  return group.members
    .map((m) => ({ ...m, contact: state.contacts.find((c) => c.id === m.contactId) }))
    .filter((m) => m.contact)
}

export function groupsOf(state, contactId) {
  return state.groups.filter((g) => g.members.some((m) => m.contactId === contactId))
}

export function normalise(s) { return String(s || '').trim().toLowerCase() }

export function dupKey(aId, bId) { return [aId, bId].sort().join('|') }

// Pairs of people that look like the same person: same email (any case) or same name and company.
export function findDuplicates(state) {
  const out = []
  const list = state.contacts
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]; const b = list[j]
      const key = dupKey(a.id, b.id)
      if (state.dismissedDuplicates.includes(key)) continue
      const emailsA = [a.email, ...(a.altEmails || [])].map(normalise).filter(Boolean)
      const emailsB = [b.email, ...(b.altEmails || [])].map(normalise).filter(Boolean)
      let reason = null
      if (emailsA.some((e) => emailsB.includes(e))) reason = 'Same email'
      else if (normalise(a.name) === normalise(b.name) && normalise(contactCompany(state, a)) === normalise(contactCompany(state, b))) reason = 'Same name and company'
      if (reason) {
        // Keep the older, fuller record on the left.
        const [keep, drop] = (a.createdAt || 0) <= (b.createdAt || 0) ? [a, b] : [b, a]
        out.push({ key, keep, drop, reason })
      }
    }
  }
  return out
}

export function enrichPatch(contact) {
  const facts = PEOPLE_ENRICH[normalise(contact.name)]
  if (!facts) return {}
  return Object.fromEntries(Object.entries(facts).filter(([k]) => !contact[k]))
}

export function searchPeople(state, query, groupId = '') {
  const q = normalise(query)
  if (!q) return []
  const pool = groupId ? groupMembers(state, state.groups.find((g) => g.id === groupId)).map((m) => m.contact) : state.contacts
  return pool.filter((c) => [c.name, c.email, c.title, contactCompany(state, c), ...(c.tags || [])].some((v) => normalise(v).includes(q)))
}

export function searchCompanies(state, query) {
  const q = normalise(query)
  if (!q) return []
  return state.accounts.filter((a) => [a.name, a.website, ...(a.industry || [])].some((v) => normalise(v).includes(q)))
}

export function recapFor(state, contactId, now = Date.now()) {
  const c = state.contacts.find((x) => x.id === contactId)
  if (!c) return []
  const items = []
  const ints = state.interactions.filter((i) => i.contactId === contactId).sort((a, b) => b.at - a.at)
  for (const i of ints.slice(0, 3)) items.push({ text: i.text, source: i.kind })
  const meetings = state.meetings.filter((m) => (m.attendees || []).includes(c.name)).sort((a, b) => b.start - a.start)
  const nextMeeting = meetings.filter((m) => m.start > now - HOUR).pop()
  if (nextMeeting) items.push({ text: `Meeting "${nextMeeting.title}" is ${nextMeeting.start <= now ? 'happening now' : 'coming up'}.`, source: 'meeting' })
  const past = meetings.find((m) => m.start <= now - HOUR && m.notes)
  if (past) items.push({ text: `Last meeting notes: ${past.notes.split('\n')[0]}`, source: 'meeting' })
  const open = state.tasks.filter((t) => !t.done && (t.contactId === contactId || (c.accountId && t.accountId === c.accountId)))
  if (open.length) items.push({ text: `${open.length} open task${open.length === 1 ? '' : 's'}: ${open.slice(0, 2).map((t) => t.title).join('; ')}.`, source: 'task' })
  const notes = state.notes.filter((n) => n.contactId === contactId || (c.accountId && n.accountId === c.accountId))
  if (notes.length) items.push({ text: `Note: ${notes[notes.length - 1].body || notes[notes.length - 1].title}`, source: 'note' })
  if (c.custom?.fld_next) items.push({ text: `Next step on record: ${c.custom.fld_next}.`, source: 'field' })
  return items
}

export function composeDraft(state, contact, { channel = 'email', group } = {}) {
  const first = contact.name.split(' ')[0]
  const me = state.user?.name || 'Asha Rao'
  const company = contactCompany(state, contact)
  const status = group?.members.find((m) => m.contactId === contact.id)?.status
  const reason = status === 'Lead' ? 'Thanks for your interest' : status === 'Qualified' ? 'Thanks for walking me through your requirements' : 'Following up on our last conversation'
  if (channel === 'whatsapp') {
    return { subject: '', body: `Hi ${first}, ${me} here. ${reason}. Could we find 15 minutes this week${company ? ` for ${company}` : ''}?` }
  }
  return {
    subject: `${company ? `${company}: ` : ''}next steps`,
    body: `Hi ${first},\n\n${reason}. Could we find 15 minutes this week to agree on next steps${company ? ` for ${company}` : ''}?\n\nThanks,\n${me}`,
  }
}

export function groupStats(state, group) {
  const members = groupMembers(state, group)
  const columns = [...group.statuses, null]
  return columns.map((s) => {
    const list = members.filter((m) => (m.status || null) === s)
    return { status: s || 'No status', count: list.length, value: list.reduce((sum, m) => sum + (Number(m.contact.dealValue) || 0), 0) }
  })
}

// ---------- reducer ----------
function log(actor, text, now, extra = {}) {
  return { id: uid('act'), actor, text, at: now, accountId: null, ...extra }
}

const mapGroup = (state, id, fn) => ({ ...state, groups: state.groups.map((g) => (g.id === id ? fn(g) : g)) })

// Returns the next state, or undefined when the action is not a people action.
export function reducePeople(state, action, now) {
  const actor = state.user?.name || 'Asha Rao'
  switch (action.type) {
    case 'createGroup': {
      const pipeline = action.template !== 'list'
      const id = action.id || uid('grp')
      const group = {
        id, name: action.name.trim(), emoji: action.emoji || '🎯', visibility: action.visibility || 'shared', creator: actor, createdAt: now,
        statuses: pipeline ? [...PIPELINE_STATUSES] : [], members: [],
        views: pipeline
          ? [{ id: uid('v'), name: 'Pipeline', type: 'pipeline' }, { id: uid('v'), name: 'All people', type: 'table' }]
          : [{ id: uid('v'), name: 'All people', type: 'table' }],
      }
      return { ...state, groups: [...state.groups, group] }
    }
    case 'renameGroup':
      return mapGroup(state, action.id, (g) => ({ ...g, name: action.name.trim() || g.name, emoji: action.emoji || g.emoji }))
    case 'addToGroup':
      return mapGroup(state, action.groupId, (g) => {
        const fresh = action.contactIds.filter((cid) => !g.members.some((m) => m.contactId === cid))
        return { ...g, members: [...g.members, ...fresh.map((contactId) => ({ contactId, status: action.status || null, addedAt: now, addedBy: actor }))] }
      })
    case 'removeFromGroup':
      return mapGroup(state, action.groupId, (g) => ({ ...g, members: g.members.filter((m) => !action.contactIds.includes(m.contactId)) }))
    case 'setMemberStatus': {
      const next = mapGroup(state, action.groupId, (g) => ({ ...g, members: g.members.map((m) => (m.contactId === action.contactId ? { ...m, status: action.status || null } : m)) }))
      const c = state.contacts.find((x) => x.id === action.contactId)
      const g = state.groups.find((x) => x.id === action.groupId)
      return { ...next, activity: [log(actor, `moved ${c?.name} to ${action.status || 'No status'} in ${g?.name}`, now, { contactId: action.contactId, accountId: c?.accountId || null }), ...state.activity] }
    }
    case 'addStatus':
      return mapGroup(state, action.groupId, (g) => (g.statuses.includes(action.name.trim()) || !action.name.trim() ? g : { ...g, statuses: [...g.statuses, action.name.trim()] }))
    case 'addView':
      return mapGroup(state, action.groupId, (g) => ({ ...g, views: [...g.views, { id: action.id || uid('v'), name: action.name.trim(), type: action.viewType }] }))
    case 'updateContact': {
      const before = state.contacts.find((c) => c.id === action.id)
      if (!before) return state
      const undoPatch = Object.fromEntries(Object.keys(action.patch).map((k) => [k, before[k]]))
      const contacts = state.contacts.map((c) => (c.id === action.id ? { ...c, ...action.patch } : c))
      if (action.silent) return { ...state, contacts }
      const entry = log(action.actor || actor, action.logText || `updated ${before.name}`, now, {
        contactId: before.id, accountId: before.accountId || null,
        ...(action.undoable === false ? {} : { undo: { kind: 'contact', id: before.id, patch: undoPatch } }),
        ...(action.batchId ? { batchId: action.batchId } : {}),
      })
      return { ...state, contacts, activity: [entry, ...state.activity] }
    }
    case 'enrichContacts': {
      let next = state
      for (const id of action.ids) {
        const c = next.contacts.find((x) => x.id === id)
        if (!c) continue
        const patch = enrichPatch(c)
        const keys = Object.keys(patch)
        if (!keys.length) continue
        next = reducePeople(next, { type: 'updateContact', id, patch, actor: 'Certis', batchId: action.batchId, logText: `enriched ${c.name}: ${keys.join(', ')} (from public profiles)` }, now)
      }
      return next
    }
    case 'undoBatch': {
      let next = state
      for (const e of state.activity.filter((x) => x.batchId === action.batchId && x.undo && !x.undone)) {
        next = { ...next, contacts: next.contacts.map((c) => (c.id === e.undo.id ? { ...c, ...e.undo.patch } : c)), activity: next.activity.map((x) => (x.id === e.id ? { ...x, undone: true } : x)) }
      }
      return { ...next, activity: [log(actor, 'undid an Enrich all run', now), ...next.activity] }
    }
    case 'addField': {
      const field = { id: action.id || uid('fld'), name: action.name.trim(), type: action.fieldType || 'text', ...(action.options ? { options: action.options } : {}) }
      return { ...state, fields: [...state.fields, field] }
    }
    case 'deleteField':
      return {
        ...state,
        fields: state.fields.filter((f) => f.id !== action.id),
        hiddenFields: state.hiddenFields.filter((k) => k !== action.id),
        contacts: state.contacts.map((c) => {
          if (!c.custom || !(action.id in c.custom)) return c
          const { [action.id]: _gone, ...rest } = c.custom
          return { ...c, custom: rest }
        }),
      }
    case 'toggleFieldVisible':
      return { ...state, hiddenFields: state.hiddenFields.includes(action.key) ? state.hiddenFields.filter((k) => k !== action.key) : [...state.hiddenFields, action.key] }
    case 'logInteraction': {
      const c = state.contacts.find((x) => x.id === action.contactId)
      const interaction = { id: uid('int'), contactId: action.contactId, kind: action.kind, text: action.text, at: now, by: actor }
      return { ...state, interactions: [interaction, ...state.interactions], activity: [log(actor, `logged ${action.kind === 'call' ? 'a call' : action.kind} with ${c?.name}`, now, { contactId: action.contactId, accountId: c?.accountId || null }), ...state.activity] }
    }
    case 'queueDrafts': {
      const drafts = action.drafts.map((d) => ({ id: uid('out'), status: 'pending', createdAt: now, createdBy: action.actor || 'Certis', ...d }))
      return { ...state, outbox: [...drafts, ...state.outbox], activity: [log(action.actor || 'Certis', `drafted ${drafts.length} message${drafts.length === 1 ? '' : 's'}${action.groupName ? ` for ${action.groupName}` : ''}, waiting for approval`, now), ...state.activity] }
    }
    case 'updateDraft':
      return { ...state, outbox: state.outbox.map((d) => (d.id === action.id ? { ...d, ...action.patch } : d)) }
    case 'approveDraft': {
      const d = state.outbox.find((x) => x.id === action.id)
      if (!d || d.status !== 'pending' || !String(d.body || '').trim()) return state
      const c = state.contacts.find((x) => x.id === d.contactId)
      const label = d.channel === 'whatsapp' ? 'WhatsApp' : 'Email'
      // A draft with a later send time is approved now and goes out at that time.
      if (d.sendAt && d.sendAt > now) {
        const when = new Date(d.sendAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
        return {
          ...state,
          outbox: state.outbox.map((x) => (x.id === d.id ? { ...x, status: 'scheduled', approvedAt: now, approvedBy: actor } : x)),
          activity: [log(actor, `approved ${label.toLowerCase()} to ${c?.name}, scheduled for ${when}`, now, { contactId: d.contactId, accountId: c?.accountId || null }), ...state.activity],
        }
      }
      const interaction = { id: uid('int'), contactId: d.contactId, kind: d.channel, text: `${label} sent: "${d.subject || d.body.slice(0, 60)}" (approved by ${actor}, simulated send)`, at: now, by: actor }
      return {
        ...state,
        outbox: state.outbox.map((x) => (x.id === d.id ? { ...x, status: 'sent', sentAt: now, approvedBy: actor } : x)),
        interactions: [interaction, ...state.interactions],
        activity: [log(actor, `approved and sent ${label.toLowerCase()} to ${c?.name} (simulated)`, now, { contactId: d.contactId, accountId: c?.accountId || null }), ...state.activity],
      }
    }
    case 'sendDue': {
      // Scheduled messages whose time has come go out (simulated), each logged on the person.
      const due = state.outbox.filter((d) => d.status === 'scheduled' && d.sendAt <= now)
      if (!due.length) return state
      const ids = new Set(due.map((d) => d.id))
      const interactions = due.map((d) => ({ id: uid('int'), contactId: d.contactId, kind: d.channel, text: `${d.channel === 'whatsapp' ? 'WhatsApp' : 'Email'} sent: "${d.subject || d.body.slice(0, 60)}" (scheduled, approved by ${d.approvedBy}, simulated send)`, at: now, by: d.approvedBy }))
      const logs = due.map((d) => { const c = state.contacts.find((x) => x.id === d.contactId); return log(d.approvedBy || actor, `sent the scheduled ${d.channel === 'whatsapp' ? 'WhatsApp' : 'email'} to ${c?.name} (simulated)`, now, { contactId: d.contactId, accountId: c?.accountId || null }) })
      return { ...state, outbox: state.outbox.map((x) => (ids.has(x.id) ? { ...x, status: 'sent', sentAt: now } : x)), interactions: [...interactions, ...state.interactions], activity: [...logs, ...state.activity] }
    }
    case 'unscheduleDraft':
      return { ...state, outbox: state.outbox.map((x) => (x.id === action.id && x.status === 'scheduled' ? { ...x, status: 'pending', approvedAt: null, approvedBy: null } : x)) }
    case 'discardDraft':
      return { ...state, outbox: state.outbox.map((x) => (x.id === action.id && x.status === 'pending' ? { ...x, status: 'discarded' } : x)) }
    case 'mergeContacts': {
      const keep = state.contacts.find((c) => c.id === action.keepId)
      const drop = state.contacts.find((c) => c.id === action.dropId)
      if (!keep || !drop) return state
      const merged = { ...keep }
      for (const k of ['title', 'phone', 'channel', 'company', 'linkedin', 'location', 'description', 'dealValue', 'accountId']) if (!merged[k] && drop[k]) merged[k] = drop[k]
      const emails = new Set([keep.email, ...(keep.altEmails || [])].map(normalise))
      merged.altEmails = [...(keep.altEmails || []), ...[drop.email, ...(drop.altEmails || [])].filter((e) => e && !emails.has(normalise(e)))]
      merged.tags = [...new Set([...(keep.tags || []), ...(drop.tags || [])])]
      merged.custom = { ...(drop.custom || {}), ...(keep.custom || {}) }
      const groups = state.groups.map((g) => {
        const dm = g.members.find((m) => m.contactId === drop.id)
        if (!dm) return g
        const hasKeep = g.members.find((m) => m.contactId === keep.id)
        const members = g.members.filter((m) => m.contactId !== drop.id)
        return { ...g, members: hasKeep ? members.map((m) => (m.contactId === keep.id && !m.status ? { ...m, status: dm.status } : m)) : [...members, { ...dm, contactId: keep.id }] }
      })
      const re = (list) => list.map((x) => (x.contactId === drop.id ? { ...x, contactId: keep.id } : x))
      return {
        ...state,
        contacts: state.contacts.filter((c) => c.id !== drop.id).map((c) => (c.id === keep.id ? merged : c)),
        groups,
        interactions: re(state.interactions), notes: re(state.notes), tasks: re(state.tasks), outbox: re(state.outbox),
        deleted: [{ kind: 'contact', record: drop, at: now, reason: `merged into ${keep.name}` }, ...state.deleted],
        activity: [log(actor, `merged ${drop.name} into ${keep.name}`, now, { contactId: keep.id, accountId: merged.accountId || null }), ...state.activity],
      }
    }
    case 'dismissDuplicate':
      return { ...state, dismissedDuplicates: [...state.dismissedDuplicates, action.key] }
    case 'inviteMember': {
      const email = action.email.trim().toLowerCase()
      if (state.team.some((m) => m.email === email)) return state
      return { ...state, team: [...state.team, { email, name: email.split('@')[0], role: action.role || 'Member', status: 'invited' }] }
    }
    case 'clearImportStatus':
      return { ...state, importStatus: null }
    case 'enableRecap':
      return { ...state, recapEnabled: true }
    case 'setRecap':
      return { ...state, recaps: { ...state.recaps, [action.contactId]: now } }
    default:
      return undefined
  }
}
