// Outreach: automatic reminders to clients, and festive greetings.
// Pure functions only, so node --test can cover them.
// Guardrail: Certis drafts every message on its own, but nothing reaches a client until a person
// approves it in Messages. Approved messages with a later send time wait as "scheduled".

import { contactCompany } from './people.js'

const HOUR = 3600 * 1000
const DAY = 24 * HOUR

// ---------- reminder rules ----------
export const RULES = [
  {
    key: 'meeting', label: 'Meeting reminder', icon: 'calendar',
    what: 'Emails the client before a meeting in Certis, with the date and time.',
    param: { label: 'Send', unit: 'hours before the meeting', options: [2, 24, 48], default: 24 },
    subject: 'Reminder: {meeting} on {date}',
    body: 'Hi {first},\n\nA quick reminder that we are meeting on {date} at {time}: {meeting}.\n\nIf the time no longer works, reply to this email and I will find another slot.\n\nThanks,\n{me}',
  },
  {
    key: 'noreply', label: 'Follow-up when a deal goes quiet', icon: 'clock',
    what: 'Drafts a short check-in when a deal in Discovery or Demo has had no contact for a while.',
    param: { label: 'After', unit: 'days with no contact', options: [3, 5, 7, 10], default: 5 },
    subject: '{company}: checking in',
    body: 'Hi {first},\n\nI wanted to check in on {deal}. Is there anything you need from us to take the next step?\n\nHappy to set up a short call this week.\n\nThanks,\n{me}',
  },
  {
    key: 'proposal', label: 'Proposal follow-up', icon: 'note',
    what: 'Follows up on a deal in Proposal or Negotiation that has had no contact for a while.',
    param: { label: 'After', unit: 'days with no contact', options: [3, 5, 7, 10], default: 7 },
    subject: '{company}: any questions on the proposal?',
    body: 'Hi {first},\n\nI am following up on the proposal for {deal}. Do you have any questions, or would it help if I walked your team through it?\n\nThanks,\n{me}',
  },
  {
    key: 'checkin', label: 'Check-in after a win', icon: 'check',
    what: 'Asks a won client how the work is going, some time after the deal closed.',
    param: { label: 'After', unit: 'days after the win', options: [14, 30, 60], default: 30 },
    subject: '{company}: how is {deal} going?',
    body: 'Hi {first},\n\nIt has been a while since we started {deal}. How is it going for your team? If anything needs attention, I would like to hear about it.\n\nThanks,\n{me}',
  },
]
export const RULE = Object.fromEntries(RULES.map((r) => [r.key, r]))

export const EMPTY_OUTREACH = { rules: {}, notify: true, optOut: {}, campaigns: [] }
export const outreachOf = (state) => ({ ...EMPTY_OUTREACH, ...(state.outreach || {}) })

// A rule's settings: the defaults, with the team's changes on top.
export function ruleOf(state, key) {
  const r = RULE[key]
  const saved = outreachOf(state).rules[key] || {}
  return { ...r, on: saved.on ?? true, value: saved.value ?? r.param.default, subject: saved.subject ?? r.subject, body: saved.body ?? r.body, edited: saved.subject != null || saved.body != null }
}

export const optedOut = (state, contactId, kind) => !!outreachOf(state).optOut[contactId]?.[kind]

const fmtDate = (ts) => new Date(ts).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
const fmtTime = (ts) => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })

// Fill {first}, {company}, {me}, {deal}, {meeting}, {date}, {time}.
export function fill(text, vars) {
  return String(text || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null && vars[k] !== '' ? vars[k] : k === 'company' ? 'your company' : m))
}

export function varsFor(state, contact, extra = {}) {
  return { first: contact.name.split(' ')[0], company: contactCompany(state, contact), me: state.user?.name || 'Asha Rao', ...extra }
}

// The person a deal or meeting reminder goes to.
function contactForOpp(state, opp) {
  return state.contacts.find((c) => c.id === opp.contactId) || state.contacts.find((c) => c.accountId === opp.accountId && c.email)
}
function contactForMeeting(state, m) {
  const names = (m.attendees || []).map((n) => n.toLowerCase())
  const own = state.user?.name?.toLowerCase() || 'asha rao'
  return state.contacts.find((c) => c.accountId === m.accountId && names.includes(c.name.toLowerCase()) && c.name.toLowerCase() !== own)
    || state.contacts.find((c) => c.accountId === m.accountId && c.email)
}

const OPEN_EARLY = ['Discovery', 'Demo']
const OPEN_LATE = ['Proposal', 'Negotiation']

// Every reminder the rules would make, now or later: { rule, key, source, contact, at, sendAt, ref, label }.
// `at` is when Certis drafts it. Reminders whose draft already exists (in any status) are marked `done`.
export function reminderPlan(state, now = Date.now()) {
  const out = []
  const sources = new Map(state.outbox.filter((d) => d.source).map((d) => [d.source, d]))
  const add = (item) => {
    if (!item.contact) return
    const blocked = !item.contact.email ? 'No email address' : optedOut(state, item.contact.id, 'reminders') ? 'Opted out of reminders' : ''
    out.push({ ...item, blocked, draft: sources.get(item.source) || null })
  }
  const meeting = ruleOf(state, 'meeting')
  if (meeting.on) {
    for (const m of state.meetings) {
      if (!m.accountId || m.start <= now) continue
      const sendAt = m.start - meeting.value * HOUR
      // Draft a day before it should go out, so there is time to approve it.
      add({ rule: 'meeting', ref: m.id, source: `rem:meeting:${m.id}:${m.start}`, contact: contactForMeeting(state, m), at: sendAt - DAY, sendAt: sendAt > now ? sendAt : null, label: m.title, vars: { meeting: m.title, date: fmtDate(m.start), time: fmtTime(m.start) } })
    }
  }
  for (const o of state.opportunities) {
    const last = o.lastInteraction || o.createdAt || now
    let rule = null
    if (OPEN_EARLY.includes(o.stage)) rule = 'noreply'
    else if (OPEN_LATE.includes(o.stage)) rule = 'proposal'
    else if (o.stage === 'Won') rule = 'checkin'
    if (!rule) continue
    const r = ruleOf(state, rule)
    if (!r.on) continue
    const base = rule === 'checkin' ? (o.wonAt || last) : last
    add({ rule, ref: o.id, source: rule === 'checkin' ? `rem:checkin:${o.id}` : `rem:${rule}:${o.id}:${base}`, contact: contactForOpp(state, o), at: base + r.value * DAY, sendAt: null, label: o.name, vars: { deal: o.name } })
  }
  return out.sort((a, b) => a.at - b.at)
}

// The reminders to draft now: due, not drafted before (even if discarded), and allowed.
export function dueReminders(state, now = Date.now()) {
  return reminderPlan(state, now).filter((p) => p.at <= now && !p.draft && !p.blocked)
}

export function reminderDraft(state, p) {
  const r = ruleOf(state, p.rule)
  const vars = varsFor(state, p.contact, p.vars)
  return { contactId: p.contact.id, channel: 'email', to: p.contact.email, subject: fill(r.subject, vars), body: fill(r.body, vars), source: p.source, sendAt: p.sendAt, kind: 'reminder', rule: p.rule, createdBy: 'Certis' }
}

// ---------- festivals ----------
// Dates for 2027 from published festival calendars (sources in the README). Festivals set by the
// moon can move by a day; those are marked `variable`. Two are worked out from nearby dates and
// marked `approx`. Regions are Indian states where the festival is a major public celebration.
const F = (key, name, date, tags, fields = {}) => ({ key, name, date, tags, regions: null, variable: false, approx: false, ...fields })
export const FESTIVALS = [
  F('newyear27', 'New Year', '2027-01-01', ['global', 'india'], { wish: 'a happy New Year', line: 'Thank you for working with us this year. Here is to a good year ahead.' }),
  F('lohri', 'Lohri', '2027-01-13', ['india'], { regions: ['Punjab', 'Haryana', 'Delhi', 'Himachal Pradesh'], wish: 'a happy Lohri', line: 'May the bonfire bring warmth and a good harvest season to you and your family.' }),
  F('sankranti', 'Makar Sankranti and Pongal', '2027-01-14', ['india'], { variable: true, note: 'Pongal runs 14 to 17 January; Magh Bihu falls on 15 January.', wish: 'a happy Makar Sankranti and Pongal', line: 'May the harvest season bring you and your family good health and prosperity.' }),
  F('republic', 'Republic Day', '2027-01-26', ['india'], { wish: 'a happy Republic Day', line: 'Thank you for the trust you place in us.' }),
  F('lunar', 'Lunar New Year', '2027-02-06', ['global'], { wish: 'a happy Lunar New Year', line: 'May the new year bring you good health and good fortune.' }),
  F('womensday', "International Women's Day", '2027-03-08', ['global', 'india'], { wish: "a happy International Women's Day", line: 'Thank you to the women on your team who make our work together a success.' }),
  F('eidfitr', 'Eid al-Fitr', '2027-03-10', ['india', 'global'], { variable: true, note: 'Depends on the moon sighting; it may be 9 or 10 March.', wish: 'Eid Mubarak and a joyful Eid al-Fitr', line: 'May this Eid bring peace and happiness to you and your loved ones.' }),
  F('holi', 'Holi', '2027-03-22', ['india'], { variable: true, note: 'Holika Dahan is the evening before.', wish: 'a happy and colourful Holi', line: 'May the festival of colours bring joy to you and your family.' }),
  F('easter', 'Easter', '2027-03-28', ['global'], { note: 'Orthodox Easter falls on 2 May.', wish: 'a happy Easter', line: 'Warm wishes to you and your family this Easter.' }),
  F('ugadi', 'Ugadi and Gudi Padwa', '2027-04-07', ['india'], { variable: true, regions: ['Karnataka', 'Andhra Pradesh', 'Telangana', 'Maharashtra', 'Goa'], wish: 'a happy Ugadi and Gudi Padwa', line: 'May the new year bring you fresh beginnings and success.' }),
  F('baisakhi', 'Baisakhi, Bihu and Puthandu', '2027-04-14', ['india'], { regions: ['Punjab', 'Haryana', 'Assam', 'Tamil Nadu', 'Kerala', 'West Bengal'], note: 'New year and harvest festivals across many states (Vishu, Poila Boishakh) fall on 14 to 15 April.', wish: 'a happy new year and harvest season', line: 'May the season bring you and your family good fortune.' }),
  F('eidadha', 'Eid al-Adha', '2027-05-17', ['india', 'global'], { variable: true, note: 'Depends on the moon sighting; it may be 16 or 17 May.', wish: 'Eid Mubarak', line: 'May this Eid al-Adha bring peace and blessings to you and your family.' }),
  F('independence', 'Independence Day', '2027-08-15', ['india'], { wish: 'a happy Independence Day', line: 'Thank you for the trust you place in us.' }),
  F('rakhi', 'Raksha Bandhan', '2027-08-17', ['india'], { variable: true, wish: 'a happy Raksha Bandhan', line: 'Warm wishes to you and your family on this festival of togetherness.' }),
  F('janmashtami', 'Janmashtami', '2027-08-25', ['india'], { variable: true, wish: 'a happy Janmashtami', line: 'Warm wishes to you and your family.' }),
  F('ganesh', 'Ganesh Chaturthi', '2027-09-04', ['india'], { variable: true, regions: ['Maharashtra', 'Karnataka', 'Goa', 'Telangana', 'Andhra Pradesh'], wish: 'a happy Ganesh Chaturthi', line: 'May Ganpati Bappa bring good beginnings to you and your family.' }),
  F('onam', 'Onam', '2027-09-12', ['india'], { variable: true, regions: ['Kerala'], wish: 'a happy Onam', line: 'May the harvest festival bring joy and plenty to you and your family.' }),
  F('navratri', 'Navratri', '2027-09-30', ['india'], { variable: true, note: 'Sharad Navratri may begin on 30 September or 1 October.', regions: ['Gujarat', 'Maharashtra', 'Rajasthan', 'Uttar Pradesh', 'Delhi', 'Madhya Pradesh'], wish: 'a happy Navratri', line: 'May these nine nights bring joy and good health to you and your family.' }),
  F('durgapuja', 'Durga Puja', '2027-10-05', ['india'], { approx: true, note: 'Worked out from Dussehra (Shashthi is about 4 days before). Confirm with a local calendar.', regions: ['West Bengal', 'Assam', 'Odisha', 'Tripura', 'Bihar'], wish: 'a happy Durga Puja', line: 'Warm wishes to you and your family this Pujo.' }),
  F('dussehra', 'Dussehra', '2027-10-09', ['india'], { variable: true, wish: 'a happy Dussehra', line: 'May the festival bring success and good health to you and your family.' }),
  F('diwali', 'Diwali', '2027-10-29', ['india', 'global'], { variable: true, wish: 'a happy and bright Diwali', line: 'May the festival of lights bring good health and success in the year ahead.' }),
  F('chhath', 'Chhath Puja', '2027-11-04', ['india'], { approx: true, note: 'Worked out from Diwali (about 6 days after). Confirm with a local calendar.', regions: ['Bihar', 'Jharkhand', 'Uttar Pradesh'], wish: 'a happy Chhath Puja', line: 'Warm wishes to you and your family.' }),
  F('gurpurab', 'Guru Nanak Jayanti', '2027-11-14', ['india'], { approx: true, note: 'Falls on Kartik Purnima, about mid-November. Confirm the date with a local calendar.', regions: ['Punjab', 'Haryana', 'Delhi'], wish: 'a happy Gurpurab', line: 'Warm wishes to you and your family on Guru Nanak Jayanti.' }),
  F('thanksgiving', 'Thanksgiving (US)', '2027-11-25', ['global'], { wish: 'a happy Thanksgiving', line: 'We are thankful for working with you and your team.' }),
  F('hanukkah', 'Hanukkah', '2027-12-24', ['global'], { note: 'Begins at sundown on 24 December.', wish: 'a happy Hanukkah', line: 'Warm wishes to you and your family for the festival of lights.' }),
  F('christmas', 'Christmas', '2027-12-25', ['global', 'india'], { wish: 'a merry Christmas', line: 'Warm wishes to you and your family this festive season.' }),
]
export const FESTIVAL = Object.fromEntries(FESTIVALS.map((f) => [f.key, f]))

// Midnight local time on the festival date.
export const festDay = (f) => { const [y, m, d] = f.date.split('-').map(Number); return new Date(y, m - 1, d).getTime() }

export function festivalTemplate(f) {
  return {
    subject: `Warm wishes for ${f.name}`,
    body: `Dear {first},\n\nWishing you and everyone at {company} ${f.wish}. ${f.line}\n\nWarm regards,\n{me}`,
  }
}

export function upcomingFestivals(now = Date.now(), { days = 90, tag = 'all' } = {}) {
  const from = new Date(now); from.setHours(0, 0, 0, 0)
  const to = from.getTime() + days * DAY
  return FESTIVALS.filter((f) => festDay(f) >= from.getTime() && festDay(f) <= to && (tag === 'all' || f.tags.includes(tag)))
}

// ---------- audience ----------
// Region comes from the person's city, or their company's. Certis never guesses religion or
// community from a name: regional festivals go by state, and the team picks who gets what.
const CITY_STATE = {
  pune: 'Maharashtra', mumbai: 'Maharashtra', nashik: 'Maharashtra', kolhapur: 'Maharashtra', ratnagiri: 'Maharashtra', nagpur: 'Maharashtra',
  bengaluru: 'Karnataka', bangalore: 'Karnataka', mysuru: 'Karnataka', hubballi: 'Karnataka', mangaluru: 'Karnataka',
  kochi: 'Kerala', thiruvananthapuram: 'Kerala', chennai: 'Tamil Nadu', coimbatore: 'Tamil Nadu', madurai: 'Tamil Nadu',
  hyderabad: 'Telangana', visakhapatnam: 'Andhra Pradesh', vijayawada: 'Andhra Pradesh', kolkata: 'West Bengal', guwahati: 'Assam',
  patna: 'Bihar', ranchi: 'Jharkhand', bhubaneswar: 'Odisha', ahmedabad: 'Gujarat', surat: 'Gujarat', morbi: 'Gujarat', vadodara: 'Gujarat',
  jaipur: 'Rajasthan', indore: 'Madhya Pradesh', bhopal: 'Madhya Pradesh', lucknow: 'Uttar Pradesh', noida: 'Uttar Pradesh',
  delhi: 'Delhi', 'new delhi': 'Delhi', gurugram: 'Haryana', chandigarh: 'Punjab', ludhiana: 'Punjab', amritsar: 'Punjab', panaji: 'Goa',
}
// Head-office cities for the sample companies (synthetic).
const ACCOUNT_CITY = { acc_sgm: 'Pune', acc_kaveri: 'Mysuru', acc_nimbus: 'Bengaluru', acc_coastal: 'Mumbai', acc_deccan: 'Kochi', acc_orbit: 'Morbi', acc_pragati: 'Hyderabad' }

export function cityOf(state, c) {
  const acc = c.accountId && state.accounts.find((a) => a.id === c.accountId)
  return c.location || acc?.location || ACCOUNT_CITY[c.accountId] || ''
}
export function regionOf(state, c) {
  return CITY_STATE[cityOf(state, c).trim().toLowerCase()] || ''
}

// Client: a person at a company with a won deal. Prospect: everyone else we sell to.
export function relationOf(state, c) {
  const opps = state.opportunities.filter((o) => (c.accountId && o.accountId === c.accountId) || o.contactId === c.id)
  if (opps.some((o) => o.stage === 'Won')) return 'client'
  if (opps.length && opps.every((o) => o.stage === 'Lost')) return 'lost'
  return 'prospect'
}

export const AUDIENCES = [
  { key: 'all', label: 'Clients and prospects' },
  { key: 'client', label: 'Clients only' },
  { key: 'prospect', label: 'Prospects only' },
  { key: 'region', label: 'People in the festival regions' },
]

export const festSource = (f, contactId) => `fest:${f.key}:${f.date.slice(0, 4)}:${contactId}`

// Everyone the greeting could go to, each with the reason they are left out (if any).
export function audienceFor(state, f, { audience = f.regions ? 'region' : 'all', groupId = '' } = {}) {
  const sources = new Set(state.outbox.filter((d) => d.source && d.status !== 'discarded').map((d) => d.source))
  const groupIds = groupId ? new Set((state.groups.find((g) => g.id === groupId)?.members || []).map((m) => m.contactId)) : null
  return state.contacts
    .filter((c) => !c.mergedInto)
    .map((c) => {
      const relation = relationOf(state, c)
      const region = regionOf(state, c)
      let inScope = relation !== 'lost'
      if (audience === 'client') inScope = relation === 'client'
      if (audience === 'prospect') inScope = relation === 'prospect'
      if (audience === 'region') inScope = inScope && !!f.regions && f.regions.includes(region)
      if (groupIds) inScope = inScope && groupIds.has(c.id)
      const skip = !c.email ? 'No email address' : optedOut(state, c.id, 'festive') ? 'Opted out of festive greetings' : sources.has(festSource(f, c.id)) ? 'Already greeted for this festival' : ''
      return { contact: c, relation, region, city: cityOf(state, c), inScope, skip }
    })
    .filter((r) => r.inScope)
}

// Default send time: 9 AM on the festival day. If that has passed, it goes out on approval.
export function defaultSendAt(f, now = Date.now()) {
  const t = festDay(f) + 9 * HOUR
  return t > now ? t : null
}

// A festive greeting written as a sales pitch reads badly. These words trigger a gentle warning.
const PITCH = /\b(offer|discount|deal|pricing|price|demo|buy|purchase|upgrade|limited time|proposal)\b/i
export const pitchWarning = (text) => (PITCH.test(text) ? 'This reads like a sales message. Festive greetings work best as a simple wish.' : '')

export function campaignStats(state, campaignId) {
  const drafts = state.outbox.filter((d) => d.campaignId === campaignId)
  const n = (s) => drafts.filter((d) => d.status === s).length
  return { total: drafts.length, pending: n('pending'), scheduled: n('scheduled'), sent: n('sent'), discarded: n('discarded') }
}

// ---------- reducer ----------
export const OUTREACH_ACTIONS = ['setRule', 'resetRule', 'setOutreachNotify', 'setOptOut', 'createCampaign', 'draftReminderNow', 'runOutreach']

export function reduceOutreach(state, action, now, { uid, log, notify, sendDue, actor = 'Asha Rao' }) {
  if (!OUTREACH_ACTIONS.includes(action.type)) return null
  const O = outreachOf(state)
  const put = (patch) => ({ ...state, outreach: { ...O, ...patch } })
  switch (action.type) {
    case 'setRule': {
      const next = put({ rules: { ...O.rules, [action.key]: { ...(O.rules[action.key] || {}), ...action.patch } } })
      const r = RULE[action.key]
      const what = 'on' in action.patch ? `turned ${action.patch.on ? 'on' : 'off'} the ${r.label.toLowerCase()} rule` : 'value' in action.patch ? `set the ${r.label.toLowerCase()} rule to ${action.patch.value} ${r.param.unit}` : `edited the ${r.label.toLowerCase()} email`
      return { ...next, activity: [log(null, what), ...state.activity] }
    }
    case 'resetRule': {
      const rest = { ...(O.rules[action.key] || {}) }
      delete rest.subject; delete rest.body
      return put({ rules: { ...O.rules, [action.key]: rest } })
    }
    case 'setOutreachNotify':
      return put({ notify: !!action.on })
    case 'setOptOut': {
      const cur = O.optOut[action.contactId] || {}
      const c = state.contacts.find((x) => x.id === action.contactId)
      const next = put({ optOut: { ...O.optOut, [action.contactId]: { ...cur, [action.kind]: !!action.value } } })
      const label = action.kind === 'festive' ? 'festive greetings' : 'automatic reminders'
      return { ...next, activity: [log(c?.accountId || null, `${action.value ? 'stopped' : 'resumed'} ${label} for ${c?.name}`), ...state.activity] }
    }
    case 'createCampaign': {
      const f = FESTIVAL[action.festKey]
      if (!f) return state
      const id = action.id || uid('cmp')
      const people = action.contactIds.map((cid) => state.contacts.find((c) => c.id === cid)).filter((c) => c && c.email && !optedOut(state, c.id, 'festive'))
      const taken = new Set(state.outbox.filter((d) => d.source && d.status !== 'discarded').map((d) => d.source))
      const fresh = people.filter((c) => !taken.has(festSource(f, c.id)))
      if (!fresh.length) return state
      const drafts = fresh.map((c) => {
        const vars = varsFor(state, c)
        return { id: uid('out'), status: 'pending', createdAt: now, createdBy: action.actor || actor, contactId: c.id, channel: 'email', to: c.email, subject: fill(action.subject, vars), body: fill(action.body, vars), source: festSource(f, c.id), sendAt: action.sendAt || null, kind: 'festive', festKey: f.key, campaignId: id }
      })
      const campaign = { id, festKey: f.key, name: `${f.name} ${f.date.slice(0, 4)}`, subject: action.subject, body: action.body, sendAt: action.sendAt || null, audience: action.audience || 'all', count: drafts.length, createdAt: now, createdBy: action.actor || actor }
      return {
        ...state,
        outreach: { ...O, campaigns: [campaign, ...O.campaigns] },
        outbox: [...drafts, ...state.outbox],
        activity: [log(null, `drafted ${drafts.length} ${f.name} greeting${drafts.length === 1 ? '' : 's'}, waiting for approval`), ...state.activity],
      }
    }
    case 'draftReminderNow': {
      // Draft an upcoming reminder early, so it can be approved ahead and go out on time.
      const p = reminderPlan(state, now).find((x) => x.source === action.source)
      if (!p || p.draft || p.blocked) return state
      const d = { id: uid('out'), status: 'pending', createdAt: now, ...reminderDraft(state, p), createdBy: action.actor || actor }
      return { ...state, outbox: [d, ...state.outbox], activity: [log(p.contact.accountId, `drafted a ${RULE[p.rule].label.toLowerCase()} for ${p.contact.name} early, waiting for approval`), ...state.activity] }
    }
    case 'runOutreach': {
      // The automation pass: draft due reminders, and send approved messages whose time has come.
      let next = state
      const due = dueReminders(state, now)
      const notes = []
      if (due.length) {
        const drafts = due.map((p) => ({ id: uid('out'), status: 'pending', createdAt: now, ...reminderDraft(state, p) }))
        next = { ...next, outbox: [...drafts, ...next.outbox], activity: [log(null, `drafted ${drafts.length} automatic reminder${drafts.length === 1 ? '' : 's'}, waiting for approval`, 'Certis'), ...next.activity] }
        notes.push({ text: `Certis drafted ${drafts.length} reminder${drafts.length === 1 ? '' : 's'} to clients. ${drafts.length === 1 ? 'It waits' : 'They wait'} for your approval.`, link: '#/messages' })
      }
      const goingOut = next.outbox.filter((d) => d.status === 'scheduled' && d.sendAt <= now)
      if (goingOut.length) {
        next = sendDue(next)
        notes.push({ text: `${goingOut.length} scheduled message${goingOut.length === 1 ? '' : 's'} went out (simulated).`, link: '#/messages' })
      }
      if (next === state) return state
      if (O.notify && notes.length) next = { ...next, notifications: [...notes.map((n) => notify(n)), ...next.notifications] }
      return next
    }
    default:
      return null
  }
}

// Sample data for Outreach: one meeting tomorrow (so a reminder shows up), and empty settings.
export function seedOutreach(now) {
  const t = new Date(now + DAY); t.setHours(11, 0, 0, 0)
  return {
    outreach: { ...EMPTY_OUTREACH },
    meetings: [{ id: 'mtg_sgm_review', title: 'Shree Ganesh: rollout plan review', accountId: 'acc_sgm', start: t.getTime(), attendees: ['Asha Rao', 'Ravi Kulkarni'], notes: '' }],
  }
}
