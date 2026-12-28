// State, seed data and the reducer. Pure functions only (no DOM), so node --test can cover them.
// All people, companies and emails below are synthetic.

import { personDefaults, reducePeople, seedPeople } from './people.js'
import { seedStory } from './story.js'
import { reduceResources, seedResources } from './resources.js'
import { reduceOutreach, seedOutreach } from './outreach.js'
import { reduceReports } from './reports.js'
import { reduceConnectors } from './connectors.js'

export const HOUR = 3600 * 1000
export const DAY = 24 * HOUR

let counter = 0
export function uid(prefix = 'id') {
  counter += 1
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export const REVENUE_BANDS = ['Less than ₹1 Cr', '₹1 Cr to ₹10 Cr', '₹10 Cr to ₹100 Cr', '₹100 Cr to ₹1,000 Cr', 'More than ₹1,000 Cr']
export const HEADCOUNT_BANDS = ['1-10', '11-50', '51-200', '201-1000', '1001-5000', '5000+']
export const FUNDING_STAGES = [
  'Bootstrapped', 'Pre-Seed', 'Seed', 'Angel', 'Series A', 'Series B', 'Series C', 'Series D', 'Series E', 'Series F',
  'Private Equity', 'Debt Financing', 'Grant', 'Corporate Round', 'Undisclosed', 'Post-IPO Equity', 'Listed',
]
export const STAGES = ['Discovery', 'Demo', 'Proposal', 'Negotiation', 'Won', 'Lost']
export const TIME_OPTIONS = [
  { label: '1 day ago', ms: DAY },
  { label: '3 days ago', ms: 3 * DAY },
  { label: '1 week ago', ms: 7 * DAY },
  { label: '1 month ago', ms: 30 * DAY },
  { label: '3 months ago', ms: 90 * DAY },
  { label: '6 months ago', ms: 180 * DAY },
  { label: '1 year ago', ms: 365 * DAY },
]
export const OPP_COUNT_OPTIONS = [
  { label: 'None', min: 0, max: 0 },
  { label: '1 or more', min: 1, max: Infinity },
  { label: '2 or more', min: 2, max: Infinity },
]

export const ACCOUNT_COLUMNS = [
  { key: 'industry', label: 'Industry' },
  { key: 'lastInteraction', label: 'Last interaction' },
  { key: 'revenue', label: 'Revenue' },
  { key: 'headcount', label: 'Headcount' },
  { key: 'lastFunding', label: 'Last funding' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'website', label: 'Website' },
  { key: 'owner', label: 'Owner' },
]

export function seedState(now = Date.now()) {
  const owner = 'Asha Rao'
  const accounts = [
    { id: 'acc_sgm', name: 'Shree Ganesh Motors', industry: ['Automotive', 'Dealership'], lastInteraction: now - 6 * HOUR, revenue: '₹100 Cr to ₹1,000 Cr', headcount: '201-1000', lastFunding: 'Bootstrapped', linkedin: 'shreeganeshmotors', website: 'shreeganeshmotors.example.in', owner, createdAt: now - 40 * DAY, summary: '', about: 'Two-wheeler and EV dealer group with 6 outlets across Pune and Nashik.' },
    { id: 'acc_kaveri', name: 'Kaveri Agro Foods', industry: ['Food Processing', 'FMCG'], lastInteraction: now - 17 * HOUR, revenue: '₹10 Cr to ₹100 Cr', headcount: '51-200', lastFunding: 'Series A', linkedin: 'kaveriagro', website: 'kaveriagro.example.in', owner, createdAt: now - 25 * DAY, summary: '', about: '' },
    { id: 'acc_nimbus', name: 'Nimbus Fintech', industry: ['Financial Technology', 'Lending'], lastInteraction: now - 5 * DAY, revenue: 'Less than ₹1 Cr', headcount: '11-50', lastFunding: 'Seed', linkedin: 'nimbusfintech', website: 'nimbusfintech.example.in', owner, createdAt: now - 12 * DAY, summary: '', about: '' },
    { id: 'acc_coastal', name: 'Coastal Freight Logistics', industry: ['Logistics'], lastInteraction: now - 28 * DAY, revenue: 'More than ₹1,000 Cr', headcount: '1001-5000', lastFunding: 'Listed', linkedin: 'coastalfreight', website: 'coastalfreight.example.in', owner, createdAt: now - 90 * DAY, summary: '', about: '' },
    { id: 'acc_pragati', name: 'Pragati Pharma', industry: [], lastInteraction: null, revenue: '', headcount: '', lastFunding: '', linkedin: '', website: '', owner, createdAt: now - 2 * DAY, summary: '', about: '' },
  ]
  const people = seedPeople(now, owner)
  const story = seedStory(now, owner)
  const opportunities = [
    { id: 'opp_sgm_dms', name: 'Dealer CRM rollout (6 outlets)', accountId: 'acc_sgm', stage: 'Demo', value: 480000, lastInteraction: now - 6 * HOUR, contactId: 'con_ravi' },
    { id: 'opp_kaveri', name: 'Distributor ordering pilot', accountId: 'acc_kaveri', stage: 'Proposal', value: 250000, lastInteraction: now - 17 * DAY, contactId: 'con_meera' },
    { id: 'opp_nimbus', name: 'Collections workflow', accountId: 'acc_nimbus', stage: 'Discovery', value: 120000, lastInteraction: now - 5 * DAY, contactId: 'con_arjun' },
    { id: 'opp_coastal', name: 'Fleet partner onboarding', accountId: 'acc_coastal', stage: 'Won', value: 900000, lastInteraction: now - 28 * DAY, contactId: 'con_fatima' },
  ]
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0)
  const tasks = [
    { id: 'tsk_1', title: 'Follow up with Ravi on test-ride data export', accountId: 'acc_sgm', due: startOfToday.getTime() + 18 * HOUR, done: false, source: 'manual', createdAt: now - 2 * DAY },
    { id: 'tsk_2', title: 'Follow up with Meera on revised proposal', accountId: 'acc_kaveri', due: startOfToday.getTime() + 17 * HOUR, done: false, source: 'manual', createdAt: now - 3 * DAY },
    { id: 'tsk_3', title: 'Share pricing for collections module', accountId: 'acc_nimbus', due: now + 3 * DAY, done: false, source: 'manual', createdAt: now - DAY },
  ]
  const meetings = [
    { id: 'mtg_live', title: 'Asha <> Ravi (Shree Ganesh Motors)', accountId: 'acc_sgm', start: now - 10 * 60 * 1000, attendees: ['Asha Rao', 'Ravi Kulkarni'], notes: '' },
    { id: 'mtg_today', title: 'Kaveri pilot check-in', accountId: 'acc_kaveri', start: startOfToday.getTime() + 16 * HOUR, attendees: ['Asha Rao', 'Meera Iyer'], notes: '' },
    { id: 'mtg_last', title: 'Nimbus discovery call', accountId: 'acc_nimbus', start: now - 2 * DAY, attendees: ['Asha Rao', 'Arjun Mehta'], notes: 'Arjun wants a demo of the collections view.\nSend the security questionnaire.\nIntroduce our implementation partner.\nShare two reference customers in lending.' },
  ]
  const notes = [
    { id: 'note_1', title: 'Shree Ganesh: outlet visit notes', accountId: 'acc_sgm', body: 'Walk-ins peak on weekends. Leads come in on WhatsApp and are logged in a register.', createdAt: now - 4 * DAY },
  ]
  const notifications = [
    { id: 'ntf_1', text: 'Ravi Kulkarni replied about the test-ride export', at: now - 3 * HOUR, read: false, link: '#/accounts/acc_sgm' },
    { id: 'ntf_2', text: 'Kaveri pilot check-in starts at 4:00 PM today', at: now - 5 * HOUR, read: false, link: '#/meetings' },
  ]
  const outreach = seedOutreach(now)
  return {
    version: 3,
    user: null,
    tasks, meetings: [...meetings, ...outreach.meetings], notes, notifications,
    outreach: outreach.outreach,
    ...people,
    accounts: [...accounts, ...story.accounts],
    opportunities: [...opportunities.map((o) => ({ ...o, ...(story.oppPatches[o.id] || {}) })), ...story.opportunities],
    contacts: [...people.contacts, ...story.contacts],
    storyEvents: story.storyEvents,
    activity: [
      { id: 'act_1', accountId: 'acc_sgm', actor: owner, text: 'logged a call with Ravi Kulkarni', at: now - 6 * HOUR },
      { id: 'act_2', accountId: 'acc_sgm', actor: owner, text: 'created the account', at: now - 40 * DAY },
    ],
    deleted: [],
    learning: { read: {}, quiz: {}, ready: {} },
    ...seedResources(now),
    chats: [],
    imports: [],
    connections: {},
    accountsView: { filters: [], sort: { key: 'lastInteraction', dir: 'desc' }, hidden: [] },
  }
}

// ---------- formatting ----------
export function formatINR(n) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n || 0)
}

export function relTime(ts, now = Date.now()) {
  if (ts == null) return ''
  const diff = now - ts
  // The page clock ticks every 30 s, so a record made a moment ago can look a few seconds "ahead".
  if (diff < 0 && diff > -60 * 1000) return 'just now'
  if (diff < 0) {
    const ahead = -diff
    if (ahead < HOUR) return `in ${Math.max(1, Math.round(ahead / 60000))}m`
    if (ahead < DAY) return `in ${Math.round(ahead / HOUR)}h`
    return `in ${Math.round(ahead / DAY)}d`
  }
  if (diff < 60 * 1000) return 'just now'
  if (diff < HOUR) return `${Math.round(diff / 60000)}m ago`
  if (diff < DAY) return `${Math.round(diff / HOUR)}h ago`
  if (diff < 7 * DAY) return `${Math.round(diff / DAY)}d ago`
  if (diff < 60 * DAY) return `${Math.round(diff / (7 * DAY))}w ago`
  return `${Math.round(diff / (30 * DAY))}mo ago`
}

export function formatDateTime(ts) {
  if (ts == null) return ''
  return new Date(ts).toLocaleString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

// ---------- queries ----------
export function opportunityCount(state, accountId) {
  return state.opportunities.filter((o) => o.accountId === accountId).length
}

export function filterLabel(filter) {
  if (filter.op === 'after') return filter.value
  if (filter.op === 'is any of') return filter.values.length === 1 ? filter.values[0] : `${filter.values.length} values`
  return filter.value
}

export function matchesFilter(state, account, filter, now = Date.now()) {
  switch (filter.field) {
    case 'industry':
      return account.industry.some((t) => filter.values.includes(t))
    case 'revenue':
    case 'headcount':
    case 'lastFunding':
    case 'owner':
      return filter.values.includes(account[filter.field])
    case 'lastInteraction':
    case 'createdAt': {
      const opt = TIME_OPTIONS.find((t) => t.label === filter.value)
      const ts = account[filter.field]
      return ts != null && opt != null && ts >= now - opt.ms
    }
    case 'opportunityCount': {
      const opt = OPP_COUNT_OPTIONS.find((o) => o.label === filter.value)
      const n = opportunityCount(state, account.id)
      return opt != null && n >= opt.min && n <= opt.max
    }
    default:
      return true
  }
}

export function visibleAccounts(state, now = Date.now()) {
  const { filters, sort } = state.accountsView
  const list = state.accounts.filter((a) => filters.every((f) => matchesFilter(state, a, f, now)))
  const dir = sort.dir === 'asc' ? 1 : -1
  return [...list].sort((a, b) => {
    const av = a[sort.key]; const bv = b[sort.key]
    if (av == null && bv == null) return 0
    if (av == null) return 1
    if (bv == null) return -1
    if (typeof av === 'number') return (av - bv) * dir
    return String(av).localeCompare(String(bv)) * dir
  })
}

export const SEARCH_GROUPS = [
  { kind: 'account', label: 'Account', list: 'accounts', field: 'name' },
  { kind: 'contact', label: 'Contact', list: 'contacts', field: 'name' },
  { kind: 'opportunity', label: 'Opportunity', list: 'opportunities', field: 'name' },
  { kind: 'meeting', label: 'Meeting', list: 'meetings', field: 'title' },
  { kind: 'task', label: 'Task', list: 'tasks', field: 'title' },
]

export function search(state, query) {
  const q = query.trim().toLowerCase()
  return SEARCH_GROUPS.map((g) => ({
    ...g,
    // A record matches on its own name, or (for contacts and opportunities) on its account's name.
    results: q ? state[g.list].filter((r) => String(r[g.field]).toLowerCase().includes(q)
      || ((g.kind === 'contact' || g.kind === 'opportunity') && String(state.accounts.find((a) => a.id === r.accountId)?.name || '').toLowerCase().includes(q))).slice(0, 5) : [],
  }))
}

export function findAccountInText(state, text) {
  const t = text.toLowerCase()
  const byFull = state.accounts.find((a) => t.includes(a.name.toLowerCase()))
  if (byFull) return byFull
  // A reply like "shree ganesh" or "kaveri": match on the first word(s) of the name.
  return state.accounts.find((a) => {
    const words = a.name.toLowerCase().split(/\s+/)
    return words[0].length > 2 && t.split(/[^a-z0-9]+/).includes(words[0])
  }) || null
}

// ---------- reducer ----------
const KIND_TO_LIST = { account: 'accounts', group: 'groups', contact: 'contacts', opportunity: 'opportunities', task: 'tasks', meeting: 'meetings', note: 'notes' }

function logEntry(accountId, actor, text, now, undo) {
  return { id: uid('act'), accountId, actor, text, at: now, ...(undo ? { undo } : {}) }
}

export function reduce(state, action, now = Date.now()) {
  const actor = state.user?.name || 'Asha Rao'
  switch (action.type) {
    case 'login':
      return { ...state, user: action.user }
    case 'logout':
      return { ...state, user: null }
    case 'createAccount': {
      const account = {
        id: action.id || uid('acc'), name: action.name.trim(), industry: [], lastInteraction: null, revenue: '', headcount: '',
        lastFunding: '', linkedin: '', website: '', owner: actor, createdAt: now, summary: '', about: '',
      }
      const activity = [logEntry(account.id, actor, 'created the account', now)]
      let next = { ...state, accounts: [...state.accounts, account] }
      // The assistant fills the website it guessed, logged with an undo, as the reference product does.
      if (action.guessWebsite !== false) {
        const site = `${slugify(account.name)}.example.in`
        account.website = site
        activity.unshift(logEntry(account.id, 'Certis', `set Website to ${site}`, now, { accountId: account.id, patch: { website: '' } }))
      }
      next.activity = [...activity, ...state.activity]
      return next
    }
    case 'updateAccount': {
      const before = state.accounts.find((a) => a.id === action.id)
      if (!before) return state
      const undoPatch = Object.fromEntries(Object.keys(action.patch).map((k) => [k, before[k]]))
      const accounts = state.accounts.map((a) => (a.id === action.id ? { ...a, ...action.patch } : a))
      const entry = logEntry(action.id, action.actor || actor, action.logText || `updated ${Object.keys(action.patch).join(', ')}`, now,
        action.undoable === false ? null : { accountId: action.id, patch: undoPatch })
      return { ...state, accounts, activity: [entry, ...state.activity] }
    }
    case 'undoActivity': {
      const entry = state.activity.find((e) => e.id === action.id)
      if (!entry?.undo || entry.undone) return state
      const activity = state.activity.map((e) => (e.id === entry.id ? { ...e, undone: true } : e))
      if (entry.undo.kind === 'contact') {
        const contacts = state.contacts.map((c) => (c.id === entry.undo.id ? { ...c, ...entry.undo.patch } : c))
        return { ...state, contacts, activity: [{ ...logEntry(entry.accountId, actor, `undid: ${entry.actor} ${entry.text}`, now), contactId: entry.contactId }, ...activity] }
      }
      const accounts = state.accounts.map((a) => (a.id === entry.undo.accountId ? { ...a, ...entry.undo.patch } : a))
      return { ...state, accounts, activity: [logEntry(entry.accountId, actor, `undid: ${entry.actor} ${entry.text}`, now), ...activity] }
    }
    case 'createRecord': {
      const list = KIND_TO_LIST[action.kind]
      const base = action.kind === 'contact' ? personDefaults(now, actor) : {}
      const record = { ...base, id: uid(action.kind.slice(0, 3)), createdAt: now, ...action.record }
      const label = record.name || record.title
      const entries = record.accountId ? [logEntry(record.accountId, action.actor || actor, `created ${action.kind} "${label}"`, now)] : []
      return { ...state, [list]: [...state[list], record], activity: [...entries, ...state.activity] }
    }
    case 'updateRecord': {
      const list = KIND_TO_LIST[action.kind]
      const rec = state[list].find((r) => r.id === action.id)
      if (!rec) return state
      const entries = rec.accountId && action.logText ? [logEntry(rec.accountId, action.actor || actor, action.logText, now)] : []
      return { ...state, [list]: state[list].map((r) => (r.id === action.id ? { ...r, ...action.patch } : r)), activity: [...entries, ...state.activity] }
    }
    case 'createTasks': {
      const created = action.titles.map((title, i) => ({
        id: uid('tsk'), title, accountId: action.accountId, due: action.due ? action.due[i] : null, done: false, source: action.source || 'chat', createdAt: now,
      }))
      const entry = logEntry(action.accountId, 'Certis', `created ${created.length} task${created.length === 1 ? '' : 's'} from ${action.from || 'chat'}`, now)
      return { ...state, tasks: [...state.tasks, ...created], activity: [entry, ...state.activity] }
    }
    case 'setTaskDue': {
      const tasks = state.tasks.map((t) => (action.dues[t.id] != null ? { ...t, due: action.dues[t.id] } : t))
      return { ...state, tasks }
    }
    case 'toggleTask':
      return { ...state, tasks: state.tasks.map((t) => (t.id === action.id ? { ...t, done: !t.done } : t)) }
    case 'deleteRecord': {
      const list = KIND_TO_LIST[action.kind]
      const record = state[list].find((r) => r.id === action.id)
      if (!record) return state
      return { ...state, [list]: state[list].filter((r) => r.id !== action.id), deleted: [{ kind: action.kind, record, at: now }, ...state.deleted] }
    }
    case 'restoreRecord': {
      const item = state.deleted.find((d) => d.record.id === action.id)
      if (!item) return state
      const list = KIND_TO_LIST[item.kind]
      return { ...state, [list]: [...state[list], item.record], deleted: state.deleted.filter((d) => d !== item) }
    }
    case 'importAccounts': {
      let next = state
      for (const row of action.rows) {
        if (!row.name) continue
        const id = uid('acc')
        next = reduce(next, { type: 'createAccount', id, name: row.name, guessWebsite: !row.website }, now)
        next = {
          ...next,
          accounts: next.accounts.map((a) => (a.id === id ? {
            ...a,
            website: row.website || a.website,
            industry: row.industry ? row.industry.split(/[;|]/).map((s) => s.trim()).filter(Boolean) : [],
            headcount: row.headcount || '', revenue: row.revenue || '', lastFunding: row.lastfunding || row['last funding'] || '',
          } : a)),
        }
      }
      return { ...next, importStatus: { count: action.rows.filter((r) => r.name).length, at: now } }
    }
    case 'addChat':
      return { ...state, chats: [action.chat, ...state.chats] }
    case 'appendMessage':
      return { ...state, chats: state.chats.map((c) => (c.id === action.chatId ? { ...c, messages: [...c.messages, action.message] } : c)) }
    case 'updateMessage':
      return {
        ...state,
        chats: state.chats.map((c) => (c.id === action.chatId
          ? { ...c, messages: c.messages.map((m) => (m.id === action.messageId ? { ...m, ...action.patch } : m)) }
          : c)),
      }
    case 'setChatPending':
      return { ...state, chats: state.chats.map((c) => (c.id === action.chatId ? { ...c, pending: action.pending } : c)) }
    case 'renameChat':
      return { ...state, chats: state.chats.map((c) => (c.id === action.chatId ? { ...c, title: action.title } : c)) }
    case 'deleteChat':
      return { ...state, chats: state.chats.filter((c) => c.id !== action.chatId) }
    case 'markNotificationsRead':
      return { ...state, notifications: state.notifications.map((n) => ({ ...n, read: true })) }
    case 'markNotificationRead':
      return { ...state, notifications: state.notifications.map((n) => (n.id === action.id ? { ...n, read: true } : n)) }
    case 'setAccountsView':
      return { ...state, accountsView: { ...state.accountsView, ...action.patch } }
    case 'logActivity':
      return { ...state, activity: [logEntry(action.accountId, action.actor || actor, action.text, now), ...state.activity] }
    case 'learnRead': {
      const L = { read: {}, quiz: {}, ready: {}, ...(state.learning || {}) }
      return { ...state, learning: { ...L, read: { ...L.read, [action.id]: now } } }
    }
    case 'learnQuiz': {
      const L = { read: {}, quiz: {}, ready: {}, ...(state.learning || {}) }
      const read = action.score === action.total ? { ...L.read, [action.id]: L.read[action.id] || now } : L.read
      return { ...state, learning: { ...L, read, quiz: { ...L.quiz, [action.id]: { score: action.score, total: action.total, at: now } } } }
    }
    case 'learnReady': {
      const L = { read: {}, quiz: {}, ready: {}, ...(state.learning || {}) }
      const passed = action.total > 0 && action.score / action.total >= 0.8
      const text = passed ? `passed the call readiness check (${action.score} of ${action.total})` : `took the call readiness check (${action.score} of ${action.total})`
      return { ...state, learning: { ...L, ready: { ...L.ready, [action.accountId]: { score: action.score, total: action.total, at: now } } }, activity: [logEntry(action.accountId, actor, text, now), ...state.activity] }
    }
    case 'reset':
      return { ...seedState(now), user: state.user }
    default:
      return reducePeople(state, action, now)
        ?? reduceResources(state, action, now, { uid, log: (accountId, text) => logEntry(accountId, action.actor || actor, text, now) })
        ?? reduceOutreach(state, action, now, {
          uid,
          actor,
          log: (accountId, text, who) => logEntry(accountId, who || action.actor || actor, text, now),
          notify: (n) => ({ id: uid('ntf'), read: false, at: now, ...n }),
          sendDue: (s) => reducePeople(s, { type: 'sendDue' }, now) ?? s,
        })
        ?? reduceReports(state, action, now, {
          uid,
          actor,
          log: (text, who) => logEntry(null, who || actor, text, now),
          notify: (n) => ({ id: uid('ntf'), read: false, at: now, ...n }),
        })
        ?? reduceConnectors(state, action, now, { uid, actor, personDefaults, log: (accountId, text) => logEntry(accountId, action.actor || actor, text, now) })
        ?? state
  }
}

// ---------- CSV ----------
export function parseCSV(text) {
  const rows = []
  let row = []; let cell = ''; let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(cell); cell = '' } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  const clean = rows.filter((r) => r.some((c) => c.trim() !== ''))
  if (!clean.length) return []
  const header = clean[0].map((h) => h.trim().toLowerCase())
  return clean.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h === 'account' || h === 'company' ? 'name' : h, (r[i] || '').trim()])))
}
