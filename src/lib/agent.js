// The in-app assistant. Deterministic rules over local data: no model call in this prototype.
// respond() returns what the assistant shows (steps + blocks), what it changes (actions),
// and any question it is waiting on (pending). Customer-facing actions (emails) are only drafted;
// a person approves them in the UI, and every change it makes is logged with an undo where possible.

import { DAY, HOUR, formatINR, formatDateTime, findAccountInText, uid } from './store.js'
import { composeDraft, enrichPatch, groupMembers, groupStats } from './people.js'

export const SUGGESTIONS = [
  'Enrich my new accounts using the web',
  'Summarize my active opportunities',
  'Which of my opportunities need updating?',
  "What's the deal value in my active opportunities?",
  'Do I have any outstanding followups in my email?',
  'Draft an email to customers I need to follow up with today',
  'Prep me for my meetings today',
  'Generate tasks from my last meeting',
  'What is my ICP?',
  'Draft follow-ups for my Dealer leads',
]

// Synthetic "public web" facts used by the enrich flow.
const ENRICH_DB = {
  'pragati pharma': { industry: ['Pharmaceuticals', 'Healthcare'], revenue: '₹10 Cr to ₹100 Cr', headcount: '201-1000', lastFunding: 'Private Equity', website: 'pragatipharma.example.in', linkedin: 'pragatipharma' },
  'lk company': { industry: ['Manufacturing'], revenue: 'Less than ₹1 Cr', headcount: '1-10', lastFunding: 'Undisclosed' },
}

const isActive = (o) => o.stage !== 'Won' && o.stage !== 'Lost'
const accountName = (state, id) => state.accounts.find((a) => a.id === id)?.name || 'Unknown account'
const entity = (kind, id, label) => ({ kind, id, label })

export function cleanDocLines(text) {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•\u2022]|\d+[.)]|\[[ xX]?\])\s*/, '').trim())
    .filter((l) => l.length >= 3 && l.length <= 140 && !/:$/.test(l) && !/^#/.test(l))
    .slice(0, 20)
}

export const SAMPLE_CHECKLIST = [
  'Set up the dealer profile for the account',
  'Add each outlet and its sales staff',
  'Import last month\'s walk-in enquiries',
  'Connect the WhatsApp business number',
  'Agree the follow-up rules for new enquiries',
  'Train outlet managers on the daily pipeline view',
  'Schedule a 2-week review call',
]

function summarizeOpps(state) {
  const active = state.opportunities.filter(isActive)
  const blocks = [{ type: 'text', text: `You have **${active.length} active opportunit${active.length === 1 ? 'y' : 'ies'}**:` }]
  for (const o of active) {
    const openTasks = state.tasks.filter((t) => t.accountId === o.accountId && !t.done)
    blocks.push({ type: 'entities', items: [entity('account', o.accountId, accountName(state, o.accountId)), entity('opportunity', o.id, o.name)] })
    blocks.push({ type: 'bullets', items: [`**Stage:** ${o.stage}`, `**Value:** ${formatINR(o.value)}`, `**Last interaction:** ${formatDateTime(o.lastInteraction)}`, `**Open tasks:** ${openTasks.length}`] })
  }
  if (!active.length) blocks.push({ type: 'text', text: 'Nothing is open right now.' })
  return { steps: [{ label: 'all opportunities that are not Won or Lost' }], blocks }
}

function staleOpps(state, now) {
  const stale = state.opportunities.filter((o) => isActive(o) && now - o.lastInteraction > 14 * DAY)
  if (!stale.length) return { steps: [{ label: 'active opportunities with no interaction in 14 days' }], blocks: [{ type: 'text', text: 'All your active opportunities have had an interaction in the last 14 days.' }] }
  const blocks = [{ type: 'text', text: `${stale.length} opportunit${stale.length === 1 ? 'y has' : 'ies have'} had no interaction for over 14 days:` }]
  for (const o of stale) {
    blocks.push({ type: 'entities', items: [entity('opportunity', o.id, o.name), entity('account', o.accountId, accountName(state, o.accountId))] })
    blocks.push({ type: 'bullets', items: [`**Stage:** ${o.stage}`, `**Quiet for:** ${Math.round((now - o.lastInteraction) / DAY)} days`] })
  }
  blocks.push({ type: 'text', text: 'Suggest updating the stage or logging the latest conversation.' })
  return { steps: [{ label: 'active opportunities with no interaction in 14 days' }], blocks }
}

function dealValue(state) {
  const active = state.opportunities.filter(isActive)
  const total = active.reduce((s, o) => s + o.value, 0)
  return {
    steps: [{ label: 'value of all active opportunities' }],
    blocks: [
      { type: 'text', text: `Your active pipeline is **${formatINR(total)}** across ${active.length} opportunities.` },
      { type: 'bullets', items: active.map((o) => `${o.name} (${accountName(state, o.accountId)}): ${formatINR(o.value)}`) },
    ],
  }
}

function enrich(state) {
  const missing = state.accounts.filter((a) => !a.industry.length || !a.revenue || !a.headcount)
  if (!missing.length) return { steps: [{ label: 'accounts with empty fields' }], blocks: [{ type: 'text', text: 'All your accounts already have industry, revenue and headcount.' }] }
  const actions = []; const lines = []; const notFound = []
  for (const a of missing) {
    const facts = ENRICH_DB[a.name.toLowerCase()]
    if (!facts) { notFound.push(a.name); continue }
    const patch = Object.fromEntries(Object.entries(facts).filter(([k]) => !a[k] || (Array.isArray(a[k]) && !a[k].length)))
    if (!Object.keys(patch).length) continue
    actions.push({ type: 'updateAccount', id: a.id, patch, actor: 'Certis', logText: `enriched ${Object.keys(patch).join(', ')} from the web` })
    lines.push({ accountId: a.id, name: a.name, fields: Object.keys(patch) })
  }
  const blocks = []
  if (lines.length) {
    blocks.push({ type: 'text', text: `I filled empty fields on ${lines.length} account${lines.length === 1 ? '' : 's'}. Each change is in the account's activity log, where you can undo it.` })
    blocks.push({ type: 'enrich', items: lines })
  }
  if (notFound.length) blocks.push({ type: 'text', text: `I couldn't find public information for: ${notFound.join(', ')}.` })
  return { steps: [{ label: 'accounts with empty fields' }, { label: 'the web for company details' }], blocks, actions }
}

function followups(state, now) {
  const due = state.tasks.filter((t) => !t.done && /follow/i.test(t.title) && t.due != null && t.due < now + DAY)
  const blocks = [{ type: 'text', text: 'Email isn\'t connected in this prototype, so I checked your follow-up tasks instead.' }]
  if (!due.length) blocks.push({ type: 'text', text: 'No follow-ups are due in the next 24 hours.' })
  else {
    blocks.push({ type: 'text', text: `You have **${due.length} follow-up${due.length === 1 ? '' : 's'}** due soon:` })
    blocks.push({ type: 'bullets', items: due.map((t) => `${t.title} (${accountName(state, t.accountId)})`) })
  }
  return { steps: [{ label: 'open follow-up tasks' }], blocks }
}

function draftEmails(state, now) {
  const endOfDay = new Date(now); endOfDay.setHours(23, 59, 59, 999)
  const due = state.tasks.filter((t) => !t.done && /follow/i.test(t.title) && t.due != null && t.due <= endOfDay.getTime())
  if (!due.length) return { steps: [{ label: 'follow-ups due today' }], blocks: [{ type: 'text', text: 'No follow-ups are due today, so there is nothing to draft.' }] }
  const blocks = [{ type: 'text', text: `I drafted ${due.length} email${due.length === 1 ? '' : 's'}. Nothing is sent until you approve it.` }]
  for (const t of due) {
    const contact = state.contacts.find((c) => c.accountId === t.accountId)
    const first = contact ? contact.name.split(' ')[0] : 'there'
    blocks.push({
      type: 'draft', id: uid('drf'), accountId: t.accountId, taskId: t.id, status: 'pending',
      to: contact ? `${contact.name} <${contact.email}>` : accountName(state, t.accountId),
      subject: `Following up: ${t.title.replace(/^follow up with \w+ on /i, '')}`,
      body: `Hi ${first},\n\nFollowing up on our last conversation. Could we find 15 minutes this week to close this out?\n\nThanks,\n${state.user?.name || 'Asha'}`,
    })
  }
  return { steps: [{ label: 'follow-ups due today' }, { label: 'contacts on those accounts' }], blocks }
}

function prepMeetings(state, now) {
  const start = new Date(now); start.setHours(0, 0, 0, 0)
  const end = start.getTime() + DAY
  const today = state.meetings.filter((m) => m.start >= start.getTime() && m.start < end).sort((a, b) => a.start - b.start)
  if (!today.length) return { steps: [{ label: "today's meetings" }], blocks: [{ type: 'text', text: 'You have no meetings today.' }] }
  const blocks = [{ type: 'text', text: `You have ${today.length} meeting${today.length === 1 ? '' : 's'} today:` }]
  for (const m of today) {
    const opp = state.opportunities.find((o) => o.accountId === m.accountId && isActive(o))
    const open = state.tasks.filter((t) => t.accountId === m.accountId && !t.done)
    blocks.push({ type: 'entities', items: [entity('meeting', m.id, m.title), entity('account', m.accountId, accountName(state, m.accountId))] })
    blocks.push({ type: 'bullets', items: [
      `**When:** ${new Date(m.start).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`,
      `**With:** ${m.attendees.filter((a) => a !== state.user?.name).join(', ') || 'No other attendees'}`,
      opp ? `**Open deal:** ${opp.name}, ${opp.stage}, ${formatINR(opp.value)}` : '**Open deal:** none',
      `**Open tasks:** ${open.length ? open.map((t) => t.title).join('; ') : 'none'}`,
    ] })
  }
  return { steps: [{ label: "today's meetings" }, { label: 'related deals and tasks' }], blocks }
}

function tasksFromLastMeeting(state, now) {
  const past = state.meetings.filter((m) => m.start < now - HOUR && m.notes).sort((a, b) => b.start - a.start)[0]
  if (!past) return { steps: [{ label: 'your last meeting' }], blocks: [{ type: 'text', text: 'I couldn\'t find a past meeting with notes.' }] }
  const existing = new Set(state.tasks.filter((x) => x.accountId === past.accountId).map((x) => x.title))
  const titles = cleanDocLines(past.notes).filter((x) => !existing.has(x))
  if (!titles.length) return { steps: [{ label: `notes from "${past.title}"` }], blocks: [{ type: 'text', text: `The tasks from ${past.title} are already on **${accountName(state, past.accountId)}**, so I didn't create duplicates.` }] }
  return {
    steps: [{ label: `notes from "${past.title}"` }],
    blocks: [
      ...titles.map((t) => ({ type: 'taskCreated', title: t })),
      { type: 'text', text: `I created ${titles.length} tasks for **${accountName(state, past.accountId)}** from ${past.title}:` },
      { type: 'list', items: titles },
    ],
    actions: [{ type: 'createTasks', accountId: past.accountId, titles, from: `meeting "${past.title}"` }],
  }
}

function icp(state) {
  const won = state.opportunities.filter((o) => o.stage === 'Won' || isActive(o))
  const accs = won.map((o) => state.accounts.find((a) => a.id === o.accountId)).filter(Boolean)
  const tally = {}
  accs.forEach((a) => a.industry.forEach((i) => { tally[i] = (tally[i] || 0) + 1 }))
  const top = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k)
  const sizes = [...new Set(accs.map((a) => a.headcount).filter(Boolean))]
  return {
    steps: [{ label: 'accounts with open or won deals' }],
    blocks: [
      { type: 'text', text: `Based on ${accs.length} accounts with open or won deals, your best-fit customers look like:` },
      { type: 'bullets', items: [`**Industries:** ${top.join(', ') || 'not enough data'}`, `**Company size:** ${sizes.join(', ') || 'not enough data'}`, '**Region:** India (all current accounts)'] },
      { type: 'text', text: 'This is a pattern in your own records, not a market study. Add more won deals to sharpen it.' },
    ],
  }
}

function accountSummary(state, account) {
  const opps = state.opportunities.filter((o) => o.accountId === account.id)
  const open = state.tasks.filter((t) => t.accountId === account.id && !t.done)
  const contacts = state.contacts.filter((c) => c.accountId === account.id)
  const summary = `${account.name} has ${opps.length} opportunit${opps.length === 1 ? 'y' : 'ies'}${opps.length ? ` (${opps.map((o) => `${o.name}: ${o.stage}`).join('; ')})` : ''}, ${contacts.length} contact${contacts.length === 1 ? '' : 's'} and ${open.length} open task${open.length === 1 ? '' : 's'}.`
  return {
    steps: [{ label: `records linked to ${account.name}` }],
    blocks: [{ type: 'text', text: summary }, { type: 'text', text: 'I saved this as the account summary.' }],
    actions: [{ type: 'updateAccount', id: account.id, patch: { summary }, actor: 'Certis', logText: 'wrote the account summary' }],
  }
}

function docTasks(state, account, lines, fileName) {
  return {
    steps: [{ label: `tasks in ${fileName}` }],
    blocks: [
      ...lines.map((t) => ({ type: 'taskCreated', title: t })),
      { type: 'text', text: `I created the following tasks for **${account.name}**:` },
      { type: 'list', items: lines },
      { type: 'text', text: 'Want me to set due dates for any of these?' },
    ],
    actions: [{ type: 'createTasks', accountId: account.id, titles: lines, from: fileName }],
    pending: { intent: 'offerDueDates', accountId: account.id, titles: lines },
  }
}

// input: { text, attachment?: { name, text|null }, chat, scopeAccountId? }
export function respond(state, input, now = Date.now()) {
  const text = (input.text || '').trim()
  const t = text.toLowerCase()
  const pending = input.chat?.pending

  if (pending?.intent === 'askAccount') {
    const acc = findAccountInText(state, text)
    if (!acc) return { blocks: [{ type: 'text', text: `I couldn't find an account called "${text}". Which account should these tasks go on? You have: ${state.accounts.map((a) => a.name).join(', ')}.` }], pending }
    return docTasks(state, acc, pending.lines, pending.fileName)
  }
  if (pending?.intent === 'offerDueDates') {
    if (/^(y|yes|sure|ok|okay|please|yes please|do it)\b/.test(t)) {
      const titles = pending.titles
      const tasks = state.tasks.filter((x) => x.accountId === pending.accountId && titles.includes(x.title) && x.due == null)
      const base = new Date(now); base.setHours(18, 0, 0, 0)
      const dues = Object.fromEntries(tasks.map((x, i) => [x.id, base.getTime() + (i + 1) * DAY]))
      return {
        blocks: [{ type: 'text', text: `Done. I set due dates one day apart, starting tomorrow, on ${tasks.length} tasks. You can change any of them on the Tasks page.` }],
        actions: [{ type: 'setTaskDue', dues }, { type: 'logActivity', accountId: pending.accountId, actor: 'Certis', text: `set due dates on ${tasks.length} tasks` }],
        pending: null,
      }
    }
    if (/^(n|no|nope|not now|skip)\b/.test(t)) return { blocks: [{ type: 'text', text: 'OK, I left the due dates empty.' }], pending: null }
  }

  if (input.attachment && /task/.test(t)) {
    const lines = input.attachment.text ? cleanDocLines(input.attachment.text) : []
    const usedSample = !lines.length
    const finalLines = usedSample ? SAMPLE_CHECKLIST : lines
    const note = usedSample ? [{ type: 'text', text: `I can't read text from ${input.attachment.name} in this prototype, so I'm using the sample onboarding checklist.` }] : []
    const scoped = input.scopeAccountId && state.accounts.find((a) => a.id === input.scopeAccountId)
    const acc = scoped || findAccountInText(state, text)
    if (acc) { const r = docTasks(state, acc, finalLines, input.attachment.name); r.blocks = [...note, ...r.blocks]; return r }
    return {
      blocks: [...note, { type: 'text', text: 'I can create tasks from that checklist. To create tasks in the CRM, I need to know which **Account** they belong to.' }, { type: 'text', text: 'Which company or account are these tasks for?' }],
      pending: { intent: 'askAccount', lines: finalLines, fileName: input.attachment.name },
    }
  }

  if (input.scopeAccountId) {
    const acc = state.accounts.find((a) => a.id === input.scopeAccountId)
    if (acc) return accountSummary(state, acc)
  }

  const group = findGroupInText(state, text)
  if (group) {
    if (/enrich/.test(t)) return enrichGroup(state, group)
    if (/draft|email|follow ?ups?|write/.test(t)) return draftGroup(state, group, now)
    return groupSummary(state, group, now)
  }

  if (/enrich/.test(t)) return enrich(state)
  if (/summar/.test(t) && /opportunit|deal|pipeline/.test(t)) return summarizeOpps(state)
  if (/(need|needs)\s+updat|stale|out of date/.test(t)) return staleOpps(state, now)
  if (/deal value|pipeline value|total value|worth/.test(t)) return dealValue(state)
  if (/draft/.test(t) && /email|mail/.test(t)) return draftEmails(state, now)
  if (/follow ?ups?/.test(t)) return followups(state, now)
  if (/prep|prepare/.test(t) && /meeting/.test(t)) return prepMeetings(state, now)
  if (/task/.test(t) && /last meeting/.test(t)) return tasksFromLastMeeting(state, now)
  if (/\bicp\b|ideal customer/.test(t)) return icp(state)

  const acc = findAccountInText(state, text)
  if (acc) return accountSummary(state, acc)

  return {
    blocks: [
      { type: 'text', text: 'I can help with your accounts, deals, tasks and meetings. Try one of these:' },
      { type: 'bullets', items: SUGGESTIONS.slice(0, 5) },
    ],
  }
}

// ---------- groups ----------
export function findGroupInText(state, text) {
  const t = text.toLowerCase()
  const full = state.groups.find((g) => t.includes(g.name.toLowerCase()))
  if (full) return full
  return state.groups.find((g) => {
    const w = g.name.toLowerCase().split(/\s+/)[0]
    return w.length > 4 && t.split(/[^a-z0-9]+/).includes(w)
  }) || null
}

function draftGroup(state, group, now) {
  const members = groupMembers(state, group).filter((m) => !/closed/i.test(m.status || ''))
  const pending = new Set(state.outbox.filter((d) => d.status === 'pending' && d.channel === 'email').map((d) => d.contactId))
  const targets = members.filter((m) => m.contact.email && !pending.has(m.contactId))
  const steps = [{ label: `people in ${group.name}` }, { label: 'last interactions' }]
  if (!targets.length) {
    return { steps, blocks: [{ type: 'text', text: `Everyone open in **${group.name}** already has a draft waiting, or has no email. Nothing new to draft.` }, { type: 'outbox' }] }
  }
  const drafts = targets.map((m) => {
    const d = composeDraft(state, m.contact, { channel: 'email', group })
    return { id: uid('out'), contactId: m.contactId, channel: 'email', to: m.contact.email, subject: d.subject, body: d.body, groupId: group.id }
  })
  const skipped = members.length - targets.length
  return {
    steps,
    blocks: [
      { type: 'text', text: `I drafted **${drafts.length} follow-up email${drafts.length === 1 ? '' : 's'}** for ${group.name}, one per person, using their status and company. **Nothing is sent** until you approve each one.` },
      { type: 'bullets', items: targets.map((m) => `${m.contact.name} (${m.status || 'No status'})`) },
      ...(skipped ? [{ type: 'text', text: `Skipped ${skipped}: no email, closed, or a draft is already waiting.` }] : []),
      { type: 'outbox' },
    ],
    actions: [{ type: 'queueDrafts', drafts, groupName: group.name }],
  }
}

function enrichGroup(state, group) {
  const members = groupMembers(state, group)
  const found = members.map((m) => ({ id: m.contactId, name: m.contact.name, fields: Object.keys(enrichPatch(m.contact)) })).filter((x) => x.fields.length)
  const steps = [{ label: `people in ${group.name}` }, { label: 'public profiles' }]
  if (!found.length) return { steps, blocks: [{ type: 'text', text: `Everyone in **${group.name}** is already up to date. Nothing to add.` }] }
  const batchId = uid('en')
  return {
    steps,
    blocks: [{ type: 'text', text: `I filled empty fields on **${found.length} ${found.length === 1 ? 'person' : 'people'}** in ${group.name}. I only fill blanks, never overwrite, and every change is logged with an undo.` }, { type: 'peopleEnrich', batchId, items: found }],
    actions: [{ type: 'enrichContacts', ids: found.map((x) => x.id), batchId }],
  }
}

function groupSummary(state, group, now) {
  const members = groupMembers(state, group)
  const stats = groupStats(state, group).filter((s) => s.count)
  const quiet = members.filter((m) => {
    const last = state.interactions.filter((i) => i.contactId === m.contactId).reduce((mx, i) => Math.max(mx, i.at), 0)
    return !/closed/i.test(m.status || '') && last < now - 7 * DAY
  })
  return {
    steps: [{ label: `people in ${group.name}` }, { label: 'last interactions' }],
    blocks: [
      { type: 'text', text: `**${group.name}** has ${members.length} ${members.length === 1 ? 'person' : 'people'}.` },
      ...(stats.length ? [{ type: 'bullets', items: stats.map((s) => `${s.status}: ${s.count}${s.value ? ` (${formatINR(s.value)})` : ''}`) }] : []),
      quiet.length
        ? { type: 'text', text: `No contact in the last 7 days with: ${quiet.map((m) => m.contact.name).join(', ')}. Ask me to "draft follow-ups for ${group.name}" and I'll prepare emails for your approval.` }
        : { type: 'text', text: 'Everyone open has been contacted in the last 7 days.' },
    ],
  }
}

export function chatTitle(text) {
  const clean = text.trim().replace(/\s+/g, ' ')
  return clean.length > 40 ? `${clean.slice(0, 40)}…` : clean || 'New chat'
}
