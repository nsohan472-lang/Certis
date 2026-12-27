// Knowledge base and call prep. Pure functions only (node --test covers them).
// The articles are an internal sales playbook written for this prototype. Industry and rival
// articles are built from the same synthetic history as Sales cycles and the Rival playbook,
// so the numbers always match those pages. Rivals are competitor TYPES, never real companies.
import { CYCLE_STAGES, DOMAINS, allDeals, cycleStats, domainOf } from './cycles.js'
import { RIVALS, EDGE_CASES, dealPlaybook } from './rivals.js'
import { buildStory, mainOpportunity } from './story.js'

const HOUR = 3600 * 1000
export const PASS = 0.8

export const COLLECTIONS = [
  { key: 'start', label: 'Start here', blurb: 'What Certis does and what we promise customers.' },
  { key: 'stages', label: 'Stage playbooks', blurb: 'How to run each round of a deal, and what to leave with.' },
  { key: 'domains', label: 'Industry primers', blurb: 'How long deals take, who signs off and what slows them, by industry.' },
  { key: 'rivals', label: 'Rival playbooks', blurb: 'How each type of competitor wins, and what works against them.' },
  { key: 'objections', label: 'Objections and edge cases', blurb: 'What buyers say, the tricky moments, and how to answer.' },
]

// Each quiz question: q, options, answer (index), why.
const STATIC = [
  {
    id: 'certis-basics', collection: 'start', title: 'Certis in five minutes', minutes: 5,
    summary: 'What Certis does, who it is for, and the promise we make about every customer message.',
    sections: [
      { h: 'What it does', items: [
        'Certis is a CRM where an assistant does the busywork: it logs calls, drafts follow-ups, updates deals and preps meetings.',
        'Sales people ask in plain words, such as “Prep me for my meetings today”.',
      ] },
      { h: 'Who it is for', items: [
        'Sales teams in India that sell over WhatsApp, calls and visits, from dealer networks to B2B field teams.',
        'Managers who want a true pipeline without chasing people for updates.',
      ] },
      { h: 'Our promise', items: [
        'Nothing reaches a customer until a person approves it in Messages.',
        'Every change the assistant makes is logged and can be undone.',
      ] },
      { h: 'Say plainly what we do not do', items: [
        'We do not send messages on our own, take payments, or replace an ERP.',
        'In this prototype, Gmail, Slack and WhatsApp are simulated.',
      ] },
    ],
    quiz: [
      { q: 'Can the assistant send a message to a customer on its own?', options: ['Yes, whenever it thinks it should', 'No. A person approves every message first', 'Only on WhatsApp', 'Only outside office hours'], answer: 1, why: 'Every customer message waits in Messages for a person to approve it, and the action is logged.' },
      { q: 'Who is Certis built for?', options: ['Accounts teams closing the books', 'HR teams hiring staff', 'Sales teams that sell over WhatsApp, calls and visits', 'Only large global enterprises'], answer: 2, why: 'It is built for sales teams that work across WhatsApp, calls and field visits.' },
    ],
  },
  {
    id: 'stage-discovery', collection: 'stages', stage: 'Discovery', title: 'Running a discovery call', minutes: 4,
    summary: 'Understand how they sell today, and what it costs them, before you show anything.',
    sections: [
      { h: 'Before the call', items: ['Read the client’s case story and their industry primer.', 'Write down three questions you need answered.'] },
      { h: 'Questions that work', items: [
        '“Walk me through what happened with your last lead.”',
        '“Where do leads get lost today?”',
        '“Who else decides, and who signs?”',
        '“What happens if nothing changes by March?”',
      ] },
      { h: 'Leave the call with', items: ['Their problem in their own words.', 'The decision maker named.', 'A demo date with the right people invited.'] },
      { h: 'Avoid', items: ['Demoing in the first call.', 'Talking price before you understand the problem.'] },
    ],
    quiz: [
      { q: 'What should you leave a discovery call with?', options: ['A booked demo with the decision maker invited', 'A signed proposal', 'An agreed discount', 'A free pilot already running'], answer: 0, why: 'Discovery ends when you know the problem, the decision maker, and the demo date.' },
      { q: 'When do you show the product?', options: ['In the first five minutes', 'In the demo, once you understand their process', 'Only after the price is agreed', 'Never; send a brochure'], answer: 1, why: 'Showing it before you understand their process turns the demo into a feature tour.' },
    ],
  },
  {
    id: 'stage-demo', collection: 'stages', stage: 'Demo', title: 'Giving a demo that sells', minutes: 4,
    summary: 'Show their workflow in their words, in three moments, and agree what success looks like.',
    sections: [
      { h: 'Open with their problem', items: ['Start with the pain they described in discovery, in their words.'] },
      { h: 'Three moments, not every feature', items: [
        'A lead comes in on WhatsApp and is logged without typing.',
        'The assistant drafts the follow-up.',
        'The manager approves it, and the log shows who did what.',
      ] },
      { h: 'Hand over the controls', items: ['Ask: “Where would this break for your team?”', 'Write down every objection; answer it in the proposal.'] },
      { h: 'If they ask for a pilot', items: ['Agree success criteria and an end date before it starts.', 'Prefer a short paid pilot on their own numbers.'] },
    ],
    quiz: [
      { q: 'A buyer asks for a free pilot. What do you agree first?', options: ['A bigger discount', 'Nothing; start straight away', 'Success criteria and an end date', 'A longer pilot'], answer: 2, why: 'Pilots without criteria and an end date are how deals stall.' },
      { q: 'What should a demo open with?', options: ['The pain they described in discovery', 'Our company history', 'Every feature we have', 'Pricing'], answer: 0, why: 'Opening with their problem keeps the demo about them.' },
    ],
  },
  {
    id: 'stage-proposal', collection: 'stages', stage: 'Proposal', title: 'Writing a proposal they can sign', minutes: 4,
    summary: 'One page: their problem, the outcome, the plan, the price and the date. Walk the budget owner through it.',
    sections: [
      { h: 'Keep it to one page', items: ['Their problem, the outcome, the plan, the price, the start date.', 'Name what is not included, plainly.'] },
      { h: 'When the budget is tight', items: ['Offer a smaller first phase at the same price per user, and add the rest once results show.', 'Do not cut the price on the whole deal.'] },
      { h: 'How to send it', items: ['Walk the budget owner through it in a meeting; do not just email it.', 'Agree the next step and date before you leave.'] },
      { h: 'Watch for', items: ['A new vendor shortlist or RFP: ask what changed and offer a reference call.'] },
    ],
    quiz: [
      { q: 'The budget is tight. What is the better move?', options: ['Cut the price on everything', 'Offer a smaller first phase at the same price per user', 'Add free features', 'Wait for them to come back'], answer: 1, why: 'Phasing keeps the price intact and lets results sell the rest.' },
      { q: 'How should you send the proposal?', options: ['Email it and wait', 'Send it only to your champion', 'Post it on WhatsApp', 'Walk the budget owner through it in a meeting'], answer: 3, why: 'A proposal explained to the person who owns the budget is far more likely to be signed.' },
    ],
  },
  {
    id: 'stage-negotiation', collection: 'stages', stage: 'Negotiation', title: 'Negotiating without giving it away', minutes: 4,
    summary: 'Trade instead of cave, hold the price, and know who signs and how.',
    sections: [
      { h: 'Trade, do not cave', items: ['Every give gets a get: a longer term, a reference, or a faster signature.', 'Hold the price; change the scope or the timing instead.'] },
      { h: 'Financial year end', items: ['If they say “after March”, offer to start now and begin billing in April.'] },
      { h: 'Before the call', items: ['Know your walk-away point.', 'Confirm who signs, and the paperwork: vendor registration and the purchase order.'] },
    ],
    quiz: [
      { q: 'Procurement asks for your “best and final” price. What do you do?', options: ['Hold the price and trade scope or timing', 'Drop 20% straight away', 'Refuse to talk', 'Match the cheapest rival'], answer: 0, why: 'Hold the price; trade scope, term or timing so you get something back.' },
      { q: 'The buyer says “let us revisit after March”. What can you offer?', options: ['A bigger discount', 'To wait until April', 'To start work now and begin billing in April', 'To close the deal as lost'], answer: 2, why: 'Starting now with billing in the new financial year removes the budget blocker.' },
    ],
  },
  {
    id: 'objections', collection: 'objections', title: 'Answering common objections', minutes: 5,
    summary: 'The five things buyers say most often, and answers that move the deal forward.',
    sections: [
      { h: '“We already manage on WhatsApp and spreadsheets.”', items: ['Ask what happened to last month’s lost leads. Certis works on top of WhatsApp; it does not replace it.'] },
      { h: '“It is too expensive.”', items: ['Compare it to one lost deal a month. Offer a smaller first phase rather than a lower price.'] },
      { h: '“My team will not use another app.”', items: ['Show the assistant doing the logging for them. Pilot with one branch, with success criteria.'] },
      { h: '“Is our data safe?”', items: ['Explain approvals and the change log. Ask for the security questionnaire early.'] },
      { h: '“Our ERP vendor gives us a CRM for free.”', items: ['Compare the cost over a year, including whether the field team will actually use it.'] },
    ],
    quiz: [
      { q: '“My team will not use another app.” What is the best answer?', options: ['Tell them to make it mandatory', 'Show that the assistant does the logging, and pilot with one branch', 'Offer a discount', 'Agree and move on'], answer: 1, why: 'Adoption fears are answered by less work for the team and a small, measured pilot.' },
      { q: '“It is too expensive.” What do you offer?', options: ['A smaller first phase at the same price per user', 'A 30% discount', 'A free year', 'Nothing; end the call'], answer: 0, why: 'Phasing protects the price and lowers the first commitment.' },
    ],
  },
]

const CARES = {
  fintech: ['Speed, and integration with their lending or payments stack.', 'An audit trail for every customer message.'],
  auto: ['Walk-in and test-ride leads that arrive on WhatsApp.', 'Month-end sales targets.'],
  fmcg: ['Ordering across many small distributors and outlets.', 'Seasonal peaks such as the festive season and harvest.'],
  logistics: ['Branch-level visibility across a large field team.', 'Shipment and fleet details next to the customer record.'],
  it: ['Security reviews and global procurement rules.', 'Long pilots with many people involved.'],
  mfg: ['Dealer and distributor networks, and links to the ERP.', 'Plant-level sign-off and the financial-year budget.'],
  bfsi: ['Vendor risk, InfoSec and data residency reviews.', 'Committee decisions that take weeks.'],
  pharma: ['Validation, audit trails and compliance review.', 'Large medical-rep teams in the field.'],
}

// A fixed, readable shuffle so the right answer is not always in the same place.
function place(correct, wrong, seed) {
  const opts = [...wrong.slice(0, 3)]
  const at = seed % (opts.length + 1)
  opts.splice(at, 0, correct)
  return { options: opts, answer: at }
}
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
const lowerFirst = (s) => (/^[A-Z]{2,}/.test(s) ? s : s[0].toLowerCase() + s.slice(1))

function domainArticles(rows) {
  return rows.map((r) => {
    const others = rows.filter((x) => x.key !== r.key && Math.abs(x.median - r.median) >= 6).map((x) => x.median)
    const uniq = [...new Set(others)].sort((a, b) => Math.abs(a - r.median) - Math.abs(b - r.median))
    const q1 = place(`About ${r.median} days`, uniq.slice(0, 3).map((m) => `About ${m} days`), hash(r.key))
    const buyers = [...new Set(DOMAINS.map((d) => d.buyers).filter((b) => b !== r.buyers))]
    const q3 = place(r.buyers, buyers.slice(0, 3), hash(r.key + 'b'))
    return {
      id: `domain-${r.key}`, collection: 'domains', domain: r.key, title: `Selling to ${lowerFirst(r.label)}`, minutes: 3,
      summary: `Won deals take about ${r.median} days. ${r.buyers} people usually sign off, and ${r.longest} takes the longest.`,
      sections: [
        { h: 'How long it takes', items: [
          `About ${r.median} days from first contact to a signed deal (most take ${r.p25} to ${r.p75} days).`,
          ...CYCLE_STAGES.map((s, i) => `${s}: about ${r.stage[i]} days`),
        ] },
        { h: 'Who decides', items: [`Usually ${r.buyers} people sign off.`, 'Meet the budget owner before you send a proposal.'] },
        { h: 'What slows deals', items: (r.delays.length ? r.delays.slice(0, 3).map((d) => d.text) : DOMAINS.find((d) => d.key === r.key).delays) },
        { h: 'What they care about', items: CARES[r.key] || [] },
      ],
      quiz: [
        { q: `About how long does a won ${lowerFirst(r.label)} deal take?`, ...q1, why: `The typical ${lowerFirst(r.label)} deal takes about ${r.median} days (see Sales cycles).` },
        { q: `Which stage takes the longest in ${lowerFirst(r.label)}?`, options: CYCLE_STAGES, answer: CYCLE_STAGES.indexOf(r.longest), why: `${r.longest} takes about ${r.longestShare}% of the time.` },
        { q: `How many people usually sign off on a ${lowerFirst(r.label)} deal?`, ...q3, why: `Usually ${r.buyers} people.` },
      ],
    }
  })
}

function rivalArticles() {
  return RIVALS.map((R) => {
    const price = R.gap ? (() => { const m = Math.round(Math.abs((R.gap[0] + R.gap[1]) / 2)); return R.gap[0] < 0 ? `about ${m}% cheaper than us` : `about ${m}% dearer than us` })() : null
    const q2 = place(R.counter, RIVALS.filter((x) => x.key !== R.key).map((x) => x.counter), hash(R.key))
    const isNone = R.key === 'none'
    return {
      id: `rival-${R.key}`, collection: 'rivals', rival: R.key, title: isNone ? 'When the buyer makes no decision' : `Up against ${R.phrase}`, minutes: 3,
      summary: isNone ? 'Deals that fade into “not now”, usually at Negotiation, and how to keep them moving.' : `They usually strike at ${R.strikes}${price ? `, priced ${price}` : ''}.`,
      sections: [
        { h: isNone ? 'How the deal fades' : 'How they close', items: R.how.map((m) => m.text) },
        { h: isNone ? 'Signs it is happening' : 'Signs they are in the deal', items: R.signals },
        { h: 'What works', items: [R.counter] },
      ],
      quiz: [
        { q: isNone ? 'At which stage do “no decision” deals usually stall?' : `Where does ${R.phrase} usually strike?`, options: CYCLE_STAGES, answer: CYCLE_STAGES.indexOf(R.strikes), why: `${isNone ? 'They stall' : 'They strike'} at ${R.strikes}.` },
        { q: isNone ? 'What keeps a fading deal moving?' : `What works against ${R.phrase}?`, ...q2, why: R.counter },
      ],
    }
  })
}

// A question about one edge case: the right first move among three others.
export function edgeQuestion(key) {
  const e = EDGE_CASES.find((x) => x.key === key)
  if (!e) return null
  const others = EDGE_CASES.filter((x) => x.key !== key)
  const start = hash(key) % others.length
  const wrong = [0, 1, 2].map((i) => others[(start + i * 2) % others.length].response)
  return { q: `Warning sign: ${e.signal}. What do you do first?`, ...place(e.response, wrong, hash(key + 'q')), why: e.response }
}

function edgeArticle() {
  const pick = ['undercut', 'pilot', 'fy']
  return {
    id: 'edge-cases', collection: 'objections', title: 'Eight tricky moments in a deal', minutes: 5,
    summary: 'The warning signs that a deal is about to go wrong, and the first thing to do about each.',
    sections: EDGE_CASES.map((e) => ({ h: e.title, items: [`Watch for: ${e.signal}.`, `Do this: ${e.response}`, `Usually at: ${e.stage}.`] })),
    quiz: pick.map(edgeQuestion),
  }
}

export function articles(state, now = Date.now()) {
  const rows = cycleStats(allDeals(state, now))
  return [...STATIC, ...domainArticles(rows), ...rivalArticles(), edgeArticle()]
}

export const EMPTY_LEARNING = { read: {}, quiz: {}, ready: {} }
export const learningOf = (state) => ({ ...EMPTY_LEARNING, ...(state.learning || {}) })

export function grade(questions, answers) {
  const results = questions.map((q, i) => ({ correct: answers[i] === q.answer, chosen: answers[i] }))
  const score = results.filter((r) => r.correct).length
  return { score, total: questions.length, passed: questions.length > 0 && score / questions.length >= PASS, results }
}

export function searchArticles(list, q) {
  const t = q.trim().toLowerCase()
  if (!t) return list
  return list.filter((a) => [a.title, a.summary, ...a.sections.flatMap((s) => [s.h, ...s.items])].join(' ').toLowerCase().includes(t))
}

// ---------- call prep ----------
export function nextMeeting(state, accountId, now) {
  return state.meetings
    .filter((m) => m.accountId === accountId && m.start >= now - HOUR)
    .sort((a, b) => a.start - b.start)[0] || null
}

const nextStage = (s) => CYCLE_STAGES[CYCLE_STAGES.indexOf(s) + 1] || null

export function prepPlan(state, accountId, now = Date.now(), list = articles(state, now)) {
  const account = state.accounts.find((a) => a.id === accountId)
  const opp = account && mainOpportunity(state, accountId)
  if (!account || !opp || !CYCLE_STAGES.includes(opp.stage)) return null
  const L = learningOf(state)
  const byId = Object.fromEntries(list.map((a) => [a.id, a]))
  const pb = dealPlaybook(state, accountId, now)
  const story = buildStory(state, accountId, now)
  const stage = opp.stage
  const next = nextStage(stage)
  const domain = domainOf(account)
  const domainArt = domain && byId[`domain-${domain}`]
  const seen = (pb?.edges || []).filter((e) => e.seen)
  const steps = []
  const add = (id, why) => { if (byId[id] && !steps.some((s) => s.article.id === id)) steps.push({ article: byId[id], why }) }
  add('certis-basics', 'Know what we promise: every message is approved by a person and logged.')
  add(`stage-${stage.toLowerCase()}`, `This deal is in ${stage}. Finish this round well.`)
  if (next) add(`stage-${next.toLowerCase()}`, `The next round is ${next}. Know what it takes.`)
  if (domainArt) add(domainArt.id, `${account.name} is in ${lowerFirst(pb?.domainLabel || '')}. ${domainArt.summary}`)
  if (pb?.likely) add(`rival-${pb.likely.key}`, pb.likely.key === 'none'
    ? 'Similar deals we lost most often ended with no decision.'
    : `Similar deals we lost most often went to ${pb.likely.phrase}.`)
  if (seen.length) add('edge-cases', `${seen.length} warning sign${seen.length === 1 ? '' : 's'} showing now: ${seen.map((e) => lowerFirst(e.title)).join('; ')}.`)
  const path = steps.map((s) => ({ ...s, done: !!L.read[s.article.id] }))
  // One question per article. For the edge-case article, ask about a sign this deal shows now.
  const check = path.map((s) => ({ ...((s.article.id === 'edge-cases' && seen.length && edgeQuestion(seen[0].key)) || s.article.quiz[0]), from: s.article.id, fromTitle: s.article.title }))
  const ready = L.ready[accountId] || null
  const left = path.filter((s) => !s.done)
  const passed = !!ready && ready.total > 0 && ready.score / ready.total >= PASS
  const status = passed && !left.length ? 'ready' : (path.some((s) => s.done) || ready) ? 'progress' : 'todo'
  return {
    account, opp, stage, next, domain, domainLabel: pb?.domainLabel, likely: pb?.likely || null, seen,
    meeting: nextMeeting(state, accountId, now), story, path, check, ready, passed, status,
    left: left.length, minutesLeft: left.reduce((a, s) => a + s.article.minutes, 0),
  }
}

export const STATUS_LABEL = { ready: 'Ready for the call', progress: 'Training in progress', todo: 'Train before the call' }

export function prepList(state, now = Date.now()) {
  const list = articles(state, now)
  return state.accounts
    .map((a) => prepPlan(state, a.id, now, list))
    .filter(Boolean)
    .sort((x, y) => (x.meeting?.start ?? Infinity) - (y.meeting?.start ?? Infinity))
}
