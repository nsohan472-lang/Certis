// Gmail, Telegram and Slack messages coming into Certis. They only read: nothing is sent from here.
// A message from (or to) a known person, matched by email or Telegram handle, is attached to that person's company
// straight away, logged, with Undo. Anything else waits in "To review", with a suggested company when the email
// domain or the chat title points to one. Imported messages live only in this browser's saved state.

// beta: true shows a Beta badge in Settings. Remove it once the source is set up and tested.
export const SOURCES = {
  gmail: { label: 'Gmail', kind: 'email', icon: 'mail' },
  telegram: { label: 'Telegram', kind: 'telegram', icon: 'plane', beta: true },
  slack: { label: 'Slack', kind: 'slack', icon: 'slack', beta: true },
}
const PUBLIC_DOMAINS = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'rediffmail.com', 'proton.me', 'protonmail.com', 'zoho.com', 'aol.com'])

const low = (s) => String(s || '').trim().toLowerCase()
const norm = (s) => low(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
const domainOf = (email) => (low(email).split('@')[1] || '')
const handle = (h) => { const x = low(h).replace(/^@/, ''); return x ? `@${x}` : '' }
const emailsOf = (c) => [c.email, ...(c.altEmails || [])].map(low).filter(Boolean)

// "Ravi Kulkarni <ravi@x.in>, b@y.in" → [{ name, email }]
export function parseAddresses(header) {
  return String(header || '').split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((part) => {
    const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(part)
    if (m) return { name: m[1].trim(), email: low(m[2]) }
    const e = /[^\s<>"]+@[^\s<>"]+/.exec(part)
    return e ? { name: '', email: low(e[0]) } : null
  }).filter(Boolean)
}

// One Gmail API message (format=metadata) → a Certis message.
export function gmailToMessage(raw, ownEmail = '') {
  const h = Object.fromEntries((raw.payload?.headers || []).map((x) => [low(x.name), x.value]))
  const from = parseAddresses(h.from)[0] || { name: '', email: '' }
  const to = [...parseAddresses(h.to), ...parseAddresses(h.cc)]
  const sent = (raw.labelIds || []).includes('SENT') || (ownEmail && from.email === low(ownEmail))
  return {
    id: `gmail:${raw.id}`, channel: 'gmail', direction: sent ? 'out' : 'in',
    fromName: from.name || from.email, fromEmail: from.email, toEmails: to.map((t) => t.email), toNames: to.map((t) => t.name || t.email),
    subject: String(h.subject || '(no subject)').slice(0, 200), text: String(raw.snippet || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').slice(0, 2000),
    at: Number(raw.internalDate) || Date.now(), chatTitle: '',
  }
}

// Who a message is about. auto: attach now. suggest: a likely company, for review.
export function matchMessage(state, msg, ownEmail = '') {
  const me = low(ownEmail)
  const people = state.contacts || []
  const candidates = msg.direction === 'out' ? (msg.toEmails || []) : [msg.fromEmail]
  for (const e of candidates.map(low).filter((x) => x && x !== me)) {
    const c = people.find((p) => emailsOf(p).includes(e))
    if (c) return { auto: true, contactId: c.id, accountId: c.accountId || null, how: 'email' }
  }
  if (msg.fromHandle) {
    const c = people.find((p) => p.telegram && handle(p.telegram) === handle(msg.fromHandle))
    if (c) return { auto: true, contactId: c.id, accountId: c.accountId || null, how: 'telegram' }
  }
  // Suggestions: the company's email domain, or its name in the chat title or subject.
  for (const e of candidates.map(low).filter((x) => x && x !== me)) {
    const d = domainOf(e)
    if (!d || PUBLIC_DOMAINS.has(d)) continue
    const c = people.find((p) => p.accountId && emailsOf(p).some((x) => domainOf(x) === d))
    if (c) return { auto: false, accountId: c.accountId, how: 'domain' }
    const a = (state.accounts || []).find((x) => x.website && low(x.website).replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0] === d)
    if (a) return { auto: false, accountId: a.id, how: 'domain' }
  }
  const title = ` ${norm(`${msg.chatTitle || ''} ${msg.subject || ''}`)} `
  if (title.trim()) {
    for (const a of state.accounts || []) {
      const words = norm(a.name).split(' ').filter((w) => w.length > 2)
      const key = words.slice(0, Math.min(2, words.length)).join(' ')
      if (key.length >= 5 && title.includes(` ${key} `)) return { auto: false, accountId: a.id, how: 'name' }
    }
  }
  return { auto: false, accountId: null, how: null }
}

const short = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
function interactionText(msg) {
  if (msg.channel === 'gmail') return `${msg.direction === 'out' ? 'Email sent' : 'Email received'}: "${short(msg.subject, 90)}"`
  return `${SOURCES[msg.channel]?.label || 'Message'}: ${short(msg.text, 90)}`
}
const sourcePrefix = (src) => `${src}:`

export function importedCount(state, src) {
  return (state.interactions || []).filter((i) => i.source?.startsWith(sourcePrefix(src))).length
}

export const CONNECTOR_ACTIONS = ['importMessages', 'attachImport', 'ignoreImport', 'undoImport', 'disconnectSource', 'setConnection']

// Reducer cases for the connectors. ctx: { uid, actor, log(accountId, text) }.
export function reduceConnectors(state, action, now, { uid, actor, log, personDefaults = () => ({}) }) {
  if (!CONNECTOR_ACTIONS.includes(action.type)) return null
  const imports = state.imports || []
  const connections = state.connections || {}
  const bumpDeals = (s, accountId, at) => ({
    ...s,
    accounts: s.accounts.map((a) => (a.id === accountId && (a.lastInteraction || 0) < at ? { ...a, lastInteraction: at } : a)),
    opportunities: s.opportunities.map((o) => (o.accountId === accountId && (o.lastInteraction || 0) < at ? { ...o, lastInteraction: at } : o)),
  })
  const toInteraction = (msg, contactId, batch, by) => ({
    id: uid('int'), contactId, kind: SOURCES[msg.channel]?.kind || 'email', direction: msg.direction || 'in',
    text: interactionText(msg), body: msg.channel === 'gmail' ? short(msg.text, 600) : short(msg.text, 1200),
    at: msg.at || now, by: msg.direction === 'out' ? by : (msg.fromName || 'Customer'), source: msg.id, batch, imported: true,
    origin: { ...msg, status: undefined, suggestAccountId: undefined, how: undefined },
  })

  switch (action.type) {
    case 'setConnection': {
      const cur = connections[action.source] || {}
      return { ...state, connections: { ...connections, [action.source]: action.patch === null ? undefined : { ...cur, ...action.patch } } }
    }
    case 'importMessages': {
      const src = action.source
      const batch = action.batch || uid('imp')
      const seen = new Set([...(state.interactions || []).map((i) => i.source).filter(Boolean), ...imports.map((m) => m.id)])
      let s = state
      const fresh = (action.messages || []).filter((m) => m?.id && !seen.has(m.id) && (seen.add(m.id), true))
      const attached = []
      const review = []
      for (const msg of fresh) {
        const m = matchMessage(s, msg, action.ownEmail)
        if (m.auto && m.contactId) {
          attached.push(toInteraction(msg, m.contactId, batch, s.user?.name || actor))
          if (m.accountId) s = bumpDeals(s, m.accountId, msg.at || now)
        } else review.push({ ...msg, status: 'pending', suggestAccountId: m.accountId, how: m.how, batch })
      }
      const byAccount = {}
      for (const i of attached) { const acc = s.contacts.find((c) => c.id === i.contactId)?.accountId; if (acc) byAccount[acc] = (byAccount[acc] || 0) + 1 }
      const entries = Object.entries(byAccount).map(([acc, n]) => log(acc, `imported ${n} ${SOURCES[src].label} message${n === 1 ? '' : 's'}`))
      return {
        ...s,
        interactions: [...attached, ...(s.interactions || [])],
        imports: [...review, ...imports],
        activity: [...entries, ...s.activity],
        connections: { ...connections, [src]: { ...(connections[src] || {}), lastSync: now, ...(action.patch || {}) } },
        lastImport: { batch, source: src, attached: attached.length, review: review.length, at: now },
      }
    }
    case 'attachImport': {
      const msg = imports.find((m) => m.id === action.id)
      if (!msg || !action.accountId) return state
      let s = state
      let contactId = action.contactId || null
      const senderEmail = low(msg.direction === 'out' ? msg.toEmails?.[0] : msg.fromEmail)
      if (!contactId && senderEmail) contactId = s.contacts.find((c) => c.accountId === action.accountId && emailsOf(c).includes(senderEmail))?.id || null
      if (!contactId && msg.fromHandle) contactId = s.contacts.find((c) => c.accountId === action.accountId && c.telegram && handle(c.telegram) === handle(msg.fromHandle))?.id || null
      if (!contactId && !(msg.fromEmail || msg.fromHandle)) contactId = s.contacts.find((c) => c.accountId === action.accountId)?.id || null
      if (!contactId) {
        // The sender is new to Certis: add them to that company, so the message has a person to sit with.
        contactId = uid('con')
        const name = msg.direction === 'out' ? (msg.toNames?.[0] || senderEmail || 'New contact') : (msg.fromName || senderEmail || 'New contact')
        s = { ...s, contacts: [...s.contacts, { ...personDefaults(now, actor), id: contactId, name, email: senderEmail || '', telegram: msg.fromHandle || '', accountId: action.accountId, createdAt: now, title: '', phone: '', description: `Added from ${SOURCES[msg.channel].label}` }] }
      }
      s = bumpDeals(s, action.accountId, msg.at || now)
      return {
        ...s,
        interactions: [toInteraction(msg, contactId, msg.batch, s.user?.name || actor), ...(s.interactions || [])],
        imports: imports.map((m) => (m.id === action.id ? { ...m, status: 'attached', accountId: action.accountId } : m)),
        activity: [log(action.accountId, `added a ${SOURCES[msg.channel].label} message to the deal`), ...s.activity],
      }
    }
    case 'ignoreImport':
      return { ...state, imports: imports.map((m) => (m.id === action.id ? { ...m, status: 'ignored' } : m)) }
    case 'undoImport': {
      // Undo the automatic attach: the messages go back to "To review" instead.
      const undone = (state.interactions || []).filter((i) => i.batch === action.batch && i.imported)
      if (!undone.length) return state
      const back = undone.map((i) => ({ ...(i.origin || { id: i.source, channel: i.source.split(':')[0], direction: i.direction, fromName: i.by, text: i.body, subject: i.text, at: i.at }), status: 'pending', suggestAccountId: state.contacts.find((c) => c.id === i.contactId)?.accountId || null, how: 'undo', batch: action.batch }))
      return { ...state, interactions: state.interactions.filter((i) => !(i.batch === action.batch && i.imported)), imports: [...back, ...imports.filter((m) => !back.some((b) => b.id === m.id))] }
    }
    case 'disconnectSource': {
      const src = action.source
      const gone = (state.interactions || []).filter((i) => i.source?.startsWith(sourcePrefix(src)))
      const accounts = new Set(gone.map((i) => state.contacts.find((c) => c.id === i.contactId)?.accountId).filter(Boolean))
      const next = { ...connections }
      delete next[src]
      return {
        ...state,
        interactions: (state.interactions || []).filter((i) => !i.source?.startsWith(sourcePrefix(src))),
        imports: imports.filter((m) => m.channel !== src),
        connections: next,
        activity: [...[...accounts].map((acc) => log(acc, `disconnected ${SOURCES[src].label} and deleted its imported messages`)), ...state.activity],
      }
    }
    default:
      return state
  }
}
