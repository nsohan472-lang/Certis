// Case story: one client's history across Gmail, Slack, WhatsApp, calls, meetings, notes and
// deal-stage changes, turned into chapters (one per deal stage), warning signs and an outcome.
// Pure functions only. All clients, people, messages and numbers are synthetic; phone numbers use
// the +91 00000 range. "Gmail", "Slack" and "WhatsApp" events are seeded here as if synced from
// those tools: the connectors are simulated in this prototype.

import { DAY, HOUR, formatINR, relTime } from './store.js'
import { personDefaults } from './people.js'

export const STORY_CHANNELS = [
  { key: 'gmail', label: 'Gmail', icon: 'mail' },
  { key: 'slack', label: 'Slack', icon: 'slack' },
  { key: 'whatsapp', label: 'WhatsApp', icon: 'whatsapp' },
  { key: 'call', label: 'Calls', icon: 'phone' },
  { key: 'meeting', label: 'Meetings', icon: 'calendar' },
  { key: 'note', label: 'Notes', icon: 'note' },
  { key: 'stage', label: 'Deal stage', icon: 'rings' },
]
export const CHANNEL_LABEL = Object.fromEntries(STORY_CHANNELS.map((c) => [c.key, c.label]))
export const CUSTOMER_FACING = ['gmail', 'whatsapp', 'call', 'meeting']
export const STAGE_PATH = ['Discovery', 'Demo', 'Proposal', 'Negotiation']

export const CHAPTER_META = {
  Discovery: { title: 'First contact', image: '/story/first-contact.jpg' },
  Demo: { title: 'The demo', image: '/story/demo.jpg' },
  Proposal: { title: 'The proposal', image: '/story/proposal.jpg' },
  Negotiation: { title: 'Negotiation', image: '/story/negotiation.jpg' },
  Won: { title: 'Won', image: '/story/won.jpg' },
  Lost: { title: 'Lost', image: '/story/lost.jpg' },
  Open: { title: 'Where things stand', image: '/story/in-progress.jpg' },
}

// ---------- seed ----------
export function seedStory(now, owner) {
  const sod = new Date(now); sod.setHours(0, 0, 0, 0)
  const at = (daysAgo, hour = 11) => sod.getTime() - daysAgo * DAY + hour * HOUR
  const d = personDefaults(now, owner)
  const accounts = [
    { id: 'acc_deccan', name: 'Deccan Spice Exports', industry: ['Agri Exports', 'FMCG'], lastInteraction: at(57, 10), revenue: '₹100 Cr to ₹1,000 Cr', headcount: '201-1000', lastFunding: 'Bootstrapped', linkedin: 'deccanspice', website: 'deccanspice.example.in', owner, createdAt: at(118, 9), summary: '', about: 'Spice exporter with 40 field agents across Kochi and Mangaluru.' },
    { id: 'acc_orbit', name: 'Orbit Tiles & Ceramics', industry: ['Building Materials', 'Retail'], lastInteraction: at(97, 15), revenue: '₹10 Cr to ₹100 Cr', headcount: '201-1000', lastFunding: 'Private Equity', linkedin: 'orbittiles', website: 'orbittiles.example.in', owner, createdAt: at(150, 9), summary: '', about: 'Tile maker with 12 company showrooms in Gujarat and Maharashtra.' },
  ]
  const contacts = [
    { ...d, id: 'con_sunil', name: 'Sunil Hegde', title: 'Head of Sales', accountId: 'acc_deccan', email: 'sunil.h@deccanspice.example.in', phone: '+91 00000 00301', channel: 'Website', dealValue: 600000, createdAt: at(118, 9) },
    { ...d, id: 'con_lata', name: 'Lata Menon', title: 'CFO', accountId: 'acc_deccan', email: 'lata.m@deccanspice.example.in', channel: 'Website', createdAt: at(96, 9) },
    { ...d, id: 'con_kavya', name: 'Kavya Nambiar', title: 'Managing Director', accountId: 'acc_orbit', email: 'kavya@orbittiles.example.in', phone: '+91 00000 00302', channel: 'Referral', dealValue: 350000, tags: ['Champion'], createdAt: at(150, 9) },
    { ...d, id: 'con_imran', name: 'Imran Qureshi', title: 'Head of IT', accountId: 'acc_orbit', email: 'imran.q@orbittiles.example.in', channel: 'Referral', createdAt: at(140, 9) },
  ]
  const opportunities = [
    { id: 'opp_deccan', name: 'Export sales CRM (40 agents)', accountId: 'acc_deccan', stage: 'Lost', value: 600000, lastInteraction: at(57, 10), contactId: 'con_sunil', lostReason: 'Signed with a cheaper vendor after 3 weeks without a revised option from us' },
    { id: 'opp_orbit', name: 'Showroom lead tracking (12 stores)', accountId: 'acc_orbit', stage: 'Won', value: 350000, lastInteraction: at(97, 15), contactId: 'con_kavya', wonReason: 'Security answers in 3 days, and a 4-store pilot that proved the value first' },
  ]
  // Opportunity reasons for the existing seeded deals.
  const oppPatches = { opp_coastal: { wonReason: 'Legal redlines turned around in a week; ops lead championed it internally' } }

  const E = (id, accountId, daysAgo, hour, channel, fields) => ({ id: `st_${id}`, accountId, at: at(daysAgo, hour), channel, ...fields })
  const team = { asha: owner, karan: 'Karan Malhotra (Sales manager)', neha: 'Neha Joshi (Solutions)' }
  const storyEvents = [
    // Deccan Spice Exports: LOST
    E('d1', 'acc_deccan', 118, 10, 'gmail', { direction: 'in', from: 'Sunil Hegde', to: team.asha, title: 'Enquiry: CRM for our export agents', body: 'We have 40 agents across Kochi and Mangaluru. Leads come in on WhatsApp and get lost. Can we talk this week?', key: true }),
    E('d2', 'acc_deccan', 116, 15, 'call', { direction: 'out', from: team.asha, to: 'Sunil Hegde', title: 'Discovery call (35 min)', body: 'No follow-up visibility across agents; managers chase on phone. Must have WhatsApp lead capture. Decision by Sunil and the CFO.' }),
    E('d3', 'acc_deccan', 115, 12, 'slack', { direction: 'internal', thread: '#deal-deccan-spice', from: team.asha, title: 'Strong fit, WhatsApp-first', body: 'Strong fit. They want WhatsApp lead capture for 40 agents. @Neha can you run the demo next week?' }),
    E('d4', 'acc_deccan', 109, 10, 'stage', { stage: 'Demo', title: 'Moved to Demo', from: team.asha }),
    E('d5', 'acc_deccan', 108, 16, 'meeting', { direction: 'out', from: team.neha, to: 'Sunil Hegde + 3 team leads', title: 'Product demo (Google Meet)', body: 'Team leads loved the shared WhatsApp inbox. Asked whether the agent app supports Malayalam.', signal: 'positive', signalText: 'Team leads loved the WhatsApp inbox in the demo', key: true }),
    E('d6', 'acc_deccan', 104, 19, 'whatsapp', { direction: 'in', from: 'Sunil Hegde', to: team.asha, title: '"Can you share pricing for 40 seats?"', body: 'Team liked it. Can you share pricing for 40 seats? CFO will want it in writing.' }),
    E('d7', 'acc_deccan', 101, 11, 'stage', { stage: 'Proposal', title: 'Moved to Proposal', from: team.asha }),
    E('d8', 'acc_deccan', 101, 12, 'gmail', { direction: 'out', from: team.asha, to: 'Sunil Hegde, Lata Menon', title: 'Proposal: Export sales CRM, 40 agents', body: '₹6,00,000 a year for 40 seats, onboarding included. Valid for 30 days.', key: true }),
    E('d9', 'acc_deccan', 96, 9, 'gmail', { direction: 'in', from: 'Lata Menon (CFO)', to: team.asha, title: 'Re: Proposal: above our budget', body: 'This is above our budget of ₹4.5 lakh. Is there any flexibility on price or seat count?', signal: 'risk', signalText: 'CFO said the price was above a ₹4.5L budget', key: true }),
    E('d10', 'acc_deccan', 95, 17, 'slack', { direction: 'internal', thread: '#deal-deccan-spice', from: team.asha, title: 'Asking for a 20% discount', body: 'Need approval for 20% on Deccan to get under their budget. @Karan?' }),
    E('d11', 'acc_deccan', 95, 18, 'slack', { direction: 'internal', thread: '#deal-deccan-spice', from: team.karan, title: '"Let\'s discuss Monday"', body: "Let's discuss Monday at the pricing review." }),
    E('d12', 'acc_deccan', 88, 12, 'slack', { direction: 'internal', thread: '#deal-deccan-spice', from: team.karan, title: 'Approved 12%, not 20%', body: 'Approved 12%. 20% breaks our floor for this tier.', signal: 'risk', signalText: 'Discount approval took 8 days internally, and came in below the ask' }),
    E('d13', 'acc_deccan', 87, 10, 'stage', { stage: 'Negotiation', title: 'Moved to Negotiation', from: team.asha }),
    E('d14', 'acc_deccan', 87, 11, 'gmail', { direction: 'out', from: team.asha, to: 'Lata Menon, Sunil Hegde', title: 'Revised quote: ₹5,28,000', body: 'We can do ₹5,28,000 a year for 40 seats (12% off), price locked for two years.' }),
    E('d15', 'acc_deccan', 80, 20, 'whatsapp', { direction: 'in', from: 'Sunil Hegde', to: team.asha, title: '"Another vendor quoted ₹3.9L"', body: 'CFO still finds it high. Another vendor quoted ₹3.9L for the same seats.', signal: 'risk', signalText: 'A competitor quoted ₹3.9L, 26% below our revised price', key: true }),
    E('d16', 'acc_deccan', 79, 12, 'call', { direction: 'out', from: team.asha, to: 'Sunil Hegde', title: 'Call: asked for two weeks', body: 'Told Sunil we would come back with options in two weeks (fewer seats, phased rollout).' }),
    E('d17', 'acc_deccan', 58, 10, 'gmail', { direction: 'out', from: team.asha, to: 'Sunil Hegde', title: 'Checking in: a 30-seat option', body: 'Sorry for the delay. We can start with 30 seats at ₹3,96,000 and add more later.' }),
    E('d18', 'acc_deccan', 57, 10, 'gmail', { direction: 'in', from: 'Sunil Hegde', to: team.asha, title: '"We signed with the other vendor"', body: "Thanks Asha, but we signed with the other vendor last week. Appreciate your time.", key: true }),
    E('d19', 'acc_deccan', 56, 11, 'stage', { stage: 'Lost', title: 'Marked Lost', from: team.asha }),
    E('d20', 'acc_deccan', 55, 16, 'slack', { direction: 'internal', thread: '#deal-deccan-spice', from: team.karan, title: 'Loss review', body: 'We were 8 days slow on the discount, then silent for 3 weeks after promising options. The 30-seat offer came a week too late.' }),

    // Orbit Tiles & Ceramics: WON
    E('o1', 'acc_orbit', 150, 18, 'whatsapp', { direction: 'in', from: 'Kavya Nambiar', to: team.asha, title: '"Fatima suggested I talk to you"', body: 'Fatima at Coastal Freight said your CRM helped her ops team. We lose walk-in leads across 12 showrooms.', signal: 'positive', signalText: 'Warm referral from an existing customer', key: true }),
    E('o2', 'acc_orbit', 149, 11, 'call', { direction: 'out', from: team.asha, to: 'Kavya Nambiar', title: 'Discovery call (40 min)', body: 'Walk-ins logged on paper; no follow-up after the visit. Kavya decides; Imran (IT) must sign off on security.' }),
    E('o3', 'acc_orbit', 145, 10, 'stage', { stage: 'Demo', title: 'Moved to Demo', from: team.asha }),
    E('o4', 'acc_orbit', 144, 15, 'meeting', { direction: 'out', from: team.neha, to: 'Kavya Nambiar, Imran Qureshi', title: 'Demo at Orbit HQ', body: 'Showed walk-in capture on a tablet and the follow-up queue. Imran asked about SSO and where data is stored.', key: true }),
    E('o5', 'acc_orbit', 140, 12, 'slack', { direction: 'internal', thread: '#deal-orbit-tiles', from: team.neha, title: 'IT needs SSO and India data residency', body: 'Imran needs SSO and data stored in India. Both fine. I will answer the questionnaire this week.' }),
    E('o6', 'acc_orbit', 138, 10, 'gmail', { direction: 'in', from: 'Imran Qureshi', to: team.neha, title: 'Security questionnaire (42 questions)', body: 'Please fill the attached questionnaire before we go further.' }),
    E('o7', 'acc_orbit', 135, 17, 'gmail', { direction: 'out', from: team.neha, to: 'Imran Qureshi', title: 'Re: Security questionnaire, all answered', body: 'All 42 answered, with our data-residency note and SSO setup guide.', signal: 'positive', signalText: 'Security questionnaire answered in 3 days', key: true }),
    E('o8', 'acc_orbit', 132, 11, 'stage', { stage: 'Proposal', title: 'Moved to Proposal', from: team.asha }),
    E('o9', 'acc_orbit', 132, 12, 'gmail', { direction: 'out', from: team.asha, to: 'Kavya Nambiar', title: 'Proposal: 12 showrooms', body: '₹3,50,000 a year for 12 showrooms, tablets not included.' }),
    E('o10', 'acc_orbit', 128, 20, 'whatsapp', { direction: 'in', from: 'Kavya Nambiar', to: team.asha, title: '"Can we start with 4 stores?"', body: 'Board wants proof first. Can we start with 4 stores for a month?' }),
    E('o11', 'acc_orbit', 127, 10, 'stage', { stage: 'Negotiation', title: 'Moved to Negotiation', from: team.asha }),
    E('o12', 'acc_orbit', 127, 12, 'slack', { direction: 'internal', thread: '#deal-orbit-tiles', from: team.karan, title: 'Pilot approved', body: 'Yes to a 4-store pilot at no cost if they commit to 12 on success. Approved.', signal: 'positive', signalText: 'Pilot approved internally the same day' }),
    E('o13', 'acc_orbit', 120, 11, 'meeting', { direction: 'out', from: team.asha, to: 'Kavya Nambiar + 4 store managers', title: 'Pilot kickoff', body: 'Four showrooms live. Weekly check-in every Monday.' }),
    E('o14', 'acc_orbit', 100, 16, 'gmail', { direction: 'in', from: 'Kavya Nambiar', to: team.asha, title: 'Pilot results: 31% more follow-ups', body: 'Store managers followed up on 31% more walk-ins in the pilot stores. Let us go to 12.', signal: 'positive', signalText: 'Pilot showed 31% more showroom follow-ups', key: true }),
    E('o15', 'acc_orbit', 98, 12, 'stage', { stage: 'Won', title: 'Marked Won', from: team.asha }),
    E('o16', 'acc_orbit', 97, 15, 'gmail', { direction: 'in', from: 'Kavya Nambiar', to: team.asha, title: 'Signed order form', body: 'Signed order for 12 showrooms attached.', key: true }),
    E('o17', 'acc_orbit', 97, 17, 'slack', { direction: 'internal', thread: '#deal-orbit-tiles', from: team.karan, title: 'Won Orbit', body: 'Won Orbit. What worked: fast security answers and a pilot before the full rollout.' }),

    // Shree Ganesh Motors: OPEN (Demo)
    E('g1', 'acc_sgm', 40, 11, 'gmail', { direction: 'in', from: 'Ravi Kulkarni', to: team.asha, title: 'Dealer CRM for 6 outlets', body: 'We run 6 two-wheeler and EV outlets. Walk-ins and WhatsApp leads are tracked in a register.', key: true }),
    E('g2', 'acc_sgm', 38, 16, 'call', { direction: 'out', from: team.asha, to: 'Ravi Kulkarni', title: 'Discovery call', body: 'Must have: test-ride data export for the OEM every week. Weekend walk-in peaks.' }),
    E('g3', 'acc_sgm', 35, 12, 'slack', { direction: 'internal', thread: '#deal-shree-ganesh', from: team.asha, title: 'Test-ride export is the must-have', body: 'The weekly test-ride export to the OEM decides this. @Neha can we show it in the demo?' }),
    E('g4', 'acc_sgm', 30, 10, 'stage', { stage: 'Demo', title: 'Moved to Demo', from: team.asha }),
    E('g5', 'acc_sgm', 29, 15, 'meeting', { direction: 'out', from: team.neha, to: 'Ravi Kulkarni + 2 outlet managers', title: 'Demo at the Pune outlet', body: 'Showed walk-in capture and the export. Ravi wants a sample file with their own fields.', key: true }),
    E('g6', 'acc_sgm', 18, 12, 'gmail', { direction: 'out', from: team.asha, to: 'Ravi Kulkarni', title: 'Case study: a Nashik dealer', body: 'Sharing how a similar dealer cut missed follow-ups. Happy to connect you.' }),
    E('g7', 'acc_sgm', 2, 19, 'whatsapp', { direction: 'in', from: 'Ravi Kulkarni', to: team.asha, title: '"Can you send the test-ride export sample?"', body: 'Can you send the test-ride export sample before our meeting?', signal: 'risk', signalText: 'The sample export Ravi asked for in the demo is still outstanding' }),

    // Kaveri Agro Foods: OPEN (Proposal, going quiet)
    E('k1', 'acc_kaveri', 25, 10, 'gmail', { direction: 'in', from: 'Meera Iyer', to: team.asha, title: 'Distributor ordering pilot', body: 'We want distributors to place orders without calling the office. Can you help?', key: true }),
    E('k2', 'acc_kaveri', 23, 15, 'meeting', { direction: 'out', from: team.asha, to: 'Meera Iyer', title: 'Discovery meeting', body: '180 distributors in Karnataka. Orders come by phone and WhatsApp.' }),
    E('k3', 'acc_kaveri', 21, 10, 'stage', { stage: 'Demo', title: 'Moved to Demo', from: team.asha }),
    E('k4', 'acc_kaveri', 20, 16, 'meeting', { direction: 'out', from: team.neha, to: 'Meera Iyer + 2 sales officers', title: 'Demo: distributor ordering', body: 'Liked the order form. Asked if distributors can use it in Kannada.' }),
    E('k5', 'acc_kaveri', 18, 10, 'stage', { stage: 'Proposal', title: 'Moved to Proposal', from: team.asha }),
    E('k6', 'acc_kaveri', 16, 12, 'slack', { direction: 'internal', thread: '#deal-kaveri', from: team.neha, title: 'Kannada UI not on the roadmap yet', body: "Meera's boss wants the distributor app in Kannada. It's not on the roadmap this quarter.", signal: 'risk', signalText: 'A Kannada distributor app is wanted but not on our roadmap' }),

    // Coastal Freight Logistics: WON
    E('c1', 'acc_coastal', 92, 11, 'gmail', { direction: 'in', from: 'Fatima Shaikh', to: team.asha, title: 'Fleet partner onboarding', body: 'We onboard 300 fleet partners a quarter on spreadsheets. Looking for a better way.', key: true }),
    E('c2', 'acc_coastal', 86, 10, 'stage', { stage: 'Demo', title: 'Moved to Demo', from: team.asha }),
    E('c3', 'acc_coastal', 85, 15, 'meeting', { direction: 'out', from: team.neha, to: 'Fatima Shaikh + ops team', title: 'Demo: partner onboarding flow', body: 'Ops team mapped their 9-step onboarding onto the checklist feature live.', signal: 'positive', signalText: "Ops team mapped their own process live in the demo" }),
    E('c4', 'acc_coastal', 72, 10, 'stage', { stage: 'Proposal', title: 'Moved to Proposal', from: team.asha }),
    E('c5', 'acc_coastal', 72, 12, 'gmail', { direction: 'out', from: team.asha, to: 'Fatima Shaikh', title: 'Proposal: fleet partner onboarding', body: '₹9,00,000 a year, unlimited partners, dedicated onboarding manager.' }),
    E('c6', 'acc_coastal', 62, 10, 'stage', { stage: 'Negotiation', title: 'Moved to Negotiation', from: team.asha }),
    E('c7', 'acc_coastal', 61, 14, 'slack', { direction: 'internal', thread: '#deal-coastal', from: team.karan, title: 'Legal redlines back in a week', body: 'Their legal sent 14 redlines. Ours turned them around in 6 days.', signal: 'positive', signalText: 'Legal redlines turned around in 6 days' }),
    E('c8', 'acc_coastal', 46, 11, 'stage', { stage: 'Won', title: 'Marked Won', from: team.asha }),
    E('c9', 'acc_coastal', 45, 12, 'gmail', { direction: 'in', from: 'Fatima Shaikh', to: team.asha, title: 'Signed', body: 'Signed contract attached. Looking forward to kickoff.', key: true }),
    E('c10', 'acc_coastal', 28, 18, 'whatsapp', { direction: 'in', from: 'Fatima Shaikh', to: team.asha, title: '"Onboarding is going well"', body: 'First 80 partners onboarded in the new flow. The team is happy.' }),
  ]
  return { accounts, contacts, opportunities, oppPatches, storyEvents }
}

// ---------- building a story ----------
const INT_CHANNEL = { email: 'gmail', whatsapp: 'whatsapp', call: 'call' }

// Every event for a client: seeded channel history plus what happens live in Certis
// (approved emails and WhatsApp messages, logged calls, meetings, notes, stage moves).
export function storyEventsFor(state, accountId) {
  const people = state.contacts.filter((c) => c.accountId === accountId)
  const ids = new Set(people.map((c) => c.id))
  const name = (id) => people.find((c) => c.id === id)?.name || ''
  const live = [
    ...state.interactions.filter((i) => ids.has(i.contactId)).map((i) => ({
      id: i.id, accountId, at: i.at, channel: INT_CHANNEL[i.kind] || 'call', direction: 'out', from: i.by, to: name(i.contactId),
      title: i.text.replace(/^(Email sent|WhatsApp sent|WhatsApp|Call|Email):\s*/i, ''), body: i.text, live: true,
    })),
    ...state.meetings.filter((m) => m.accountId === accountId).map((m) => ({
      id: m.id, accountId, at: m.start, channel: 'meeting', direction: 'out', from: m.attendees?.[0] || '', to: (m.attendees || []).slice(1).join(', '), title: m.title, body: m.notes || '', live: true,
    })),
    ...state.notes.filter((n) => n.accountId === accountId).map((n) => ({
      id: n.id, accountId, at: n.createdAt, channel: 'note', direction: 'internal', from: '', title: n.title, body: n.body, live: true,
    })),
    ...state.activity.filter((e) => e.accountId === accountId).map((e) => {
      const m = /^moved "(.+)" to (\w+)$/.exec(e.text)
      return m ? { id: e.id, accountId, at: e.at, channel: 'stage', stage: m[2], title: m[2] === 'Won' || m[2] === 'Lost' ? `Marked ${m[2]}` : `Moved to ${m[2]}`, from: e.actor, live: true } : null
    }).filter(Boolean),
  ]
  const seeded = (state.storyEvents || []).filter((e) => e.accountId === accountId)
  return [...seeded, ...live].sort((a, b) => a.at - b.at)
}

export function mainOpportunity(state, accountId) {
  const opps = state.opportunities.filter((o) => o.accountId === accountId)
  return opps.sort((a, b) => b.value - a.value)[0] || null
}

export function outcomeOf(opp) {
  if (!opp) return 'open'
  return opp.stage === 'Won' ? 'won' : opp.stage === 'Lost' ? 'lost' : 'open'
}

const fmtDay = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

export function buildStory(state, accountId, now = Date.now()) {
  const account = state.accounts.find((a) => a.id === accountId)
  if (!account) return null
  const opp = mainOpportunity(state, accountId)
  const outcome = outcomeOf(opp)
  const all = storyEventsFor(state, accountId)
  const past = all.filter((e) => e.at <= now)
  const upcoming = all.filter((e) => e.at > now)

  // One chapter per deal stage, in the order the deal moved through them.
  const chapters = []
  let cur = { stage: 'Discovery', events: [] }
  for (const e of past) {
    if (e.channel === 'stage') {
      if (cur.events.length) chapters.push(cur)
      cur = { stage: e.stage, events: [e] }
    } else cur.events.push(e)
  }
  if (cur.events.length || !chapters.length) chapters.push(cur)
  chapters.forEach((c, i) => {
    const meta = CHAPTER_META[c.stage] || { title: c.stage, image: CHAPTER_META.Open.image }
    c.index = i + 1
    c.title = meta.title
    c.image = meta.image
    c.start = c.events[0]?.at ?? account.createdAt
    c.end = chapters[i + 1]?.events[0]?.at ?? (c.events[c.events.length - 1]?.at ?? c.start)
    const key = c.events.find((e) => e.key && e.channel !== 'stage') || c.events.find((e) => e.channel !== 'stage')
    c.caption = key ? key.title : 'No conversations in this stage'
    c.channels = [...new Set(c.events.map((e) => e.channel).filter((ch) => ch !== 'stage'))]
  })

  const signals = []
  for (const e of past) if (e.signal) signals.push({ kind: e.signal, text: e.signalText || e.title, at: e.at, channel: e.channel, eventId: e.id })
  // Silences: more than 10 days between customer-facing touches, or since the last one on an open deal.
  // Not flagged on won deals, where a quiet spell did not cost anything.
  const touches = past.filter((e) => CUSTOMER_FACING.includes(e.channel))
  for (let i = 1; outcome !== 'won' && i < touches.length; i++) {
    const gap = touches[i].at - touches[i - 1].at
    if (gap > 10 * DAY) signals.push({ kind: 'risk', text: `${Math.round(gap / DAY)} days without contact (${fmtDay(touches[i - 1].at)} to ${fmtDay(touches[i].at)})`, at: touches[i - 1].at + 1, channel: 'gap' })
  }
  const lastTouch = touches[touches.length - 1]
  if (outcome === 'open' && lastTouch && now - lastTouch.at > 10 * DAY) {
    signals.push({ kind: 'risk', text: `No contact for ${Math.round((now - lastTouch.at) / DAY)} days`, at: now, channel: 'gap' })
  }
  signals.sort((a, b) => a.at - b.at)

  const first = past[0]?.at ?? account.createdAt
  const lastAt = past[past.length - 1]?.at ?? first
  const people = [...new Set(past.flatMap((e) => [e.from, ...(String(e.to || '').split(/,\s*/))]).filter(Boolean).map((p) => p.replace(/\s*\(.*\)$/, '').replace(/\s*\+.*$/, '')))]
  const byChannel = Object.fromEntries(STORY_CHANNELS.map((c) => [c.key, past.filter((e) => e.channel === c.key).length]))
  const openTasks = state.tasks.filter((t) => t.accountId === accountId && !t.done)
  const days = Math.max(1, Math.round(((outcome === 'open' ? now : lastAt) - first) / DAY))

  let headline
  if (outcome === 'lost') headline = `Lost on ${fmtDay(lastAt)}: ${opp.lostReason || 'no reason recorded'}`
  else if (outcome === 'won') headline = `Won ${formatINR(opp.value)} in ${days} days`
  else headline = `${opp ? opp.stage : 'Early conversations'}${lastTouch ? `, last touch ${relTime(lastTouch.at, now)}` : ''}`

  return {
    account, opp, outcome, chapters, signals, upcoming, events: past, headline, days, people, byChannel, openTasks,
    first, lastAt, lastTouch, stage: opp?.stage || 'Discovery',
  }
}

export function matchesEvent(e, filters) {
  if (filters.channels?.length && !filters.channels.includes(e.channel)) return false
  if (filters.q) {
    const q = filters.q.toLowerCase()
    if (![e.title, e.body, e.from, e.to, e.thread].some((v) => String(v || '').toLowerCase().includes(q))) return false
  }
  return true
}

// Plain-text version of a story, for pasting into a loss review or handover.
export function storyText(story) {
  const lines = [`${story.account.name}: ${story.headline}`, '']
  for (const c of story.chapters) {
    lines.push(`Scene ${c.index}. ${c.title} (${fmtDay(c.start)} to ${fmtDay(c.end)})`)
    for (const e of c.events) if (e.channel !== 'stage') lines.push(`  - ${fmtDay(e.at)} · ${CHANNEL_LABEL[e.channel]} · ${e.title}`)
  }
  if (story.signals.length) {
    lines.push('', story.outcome === 'won' ? 'What made it work / watch-outs:' : 'Warning signs:')
    for (const s of story.signals) lines.push(`  - ${fmtDay(s.at)} · ${s.text}`)
  }
  return lines.join('\n')
}
