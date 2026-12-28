// Rival playbook: how rival firms closed deals like ours in the past, and what could still go wrong in an
// open deal. Pure functions only. The rivals are named consulting and IT services firms that compete for
// CRM rollouts, but EVERYTHING about them here (moves, prices, win shares, past deals) is SYNTHETIC sample
// data made up for this prototype; none of it describes how these firms actually sell.
import { CYCLE_STAGES, DOMAIN_LABEL, bandOf, domainOf, estimateClose, quantile, sampleDeals } from './cycles.js'
import { buildStory, mainOpportunity } from './story.js'

const DAY = 24 * 3600 * 1000

// `how` is the rival's usual sequence of moves; `at` is the share of the deal's length when it happens.
export const RIVALS = [
  {
    key: 'deloitte', label: 'Deloitte', kind: 'Big Four advisory', phrase: 'Deloitte', color: '#4f46e5', strikes: 'Discovery', gap: [20, 45],
    how: [
      { at: 0.1, text: 'Already advises the CFO or the audit committee' },
      { at: 0.35, text: 'Runs a leadership workshop on the future of sales' },
      { at: 0.7, text: 'Widens the brief into a transformation programme' },
      { at: 1, text: 'Signs through an existing framework agreement' },
    ],
    signals: ['The CFO mentions an ongoing advisory engagement', 'The brief suddenly grows into "sales transformation"', 'A partner-level meeting is asked for'],
    counter: 'Stay small and specific: a fixed-price rollout with a dated go-live, a named team and a reference from the same industry.',
    weights: { bfsi: 3, pharma: 2.6, mfg: 1.8, it: 1.2, fintech: 1.2, logistics: 1, fmcg: 0.8, auto: 0.6 },
  },
  {
    key: 'accenture', label: 'Accenture', kind: 'Global IT services', phrase: 'Accenture', color: '#0f766e', strikes: 'Proposal', gap: [10, 30],
    how: [
      { at: 0.15, text: 'Is already running the IT or cloud contract' },
      { at: 0.4, text: 'Brings an industry lead and a platform demo' },
      { at: 0.7, text: 'Bundles the rollout into a larger managed-services deal' },
      { at: 1, text: 'Offers blended onshore and offshore rates' },
    ],
    signals: ['IT asks whether we can work inside their existing vendor setup', '"Can this sit inside our managed services contract?"', 'A security questionnaire arrives early'],
    counter: 'Show time to value: live in weeks, not quarters, with the field team on WhatsApp. Price the first phase on its own so it never waits for a bigger contract.',
    weights: { it: 3, bfsi: 2, pharma: 2, logistics: 1.6, mfg: 1.6, fintech: 1.2, fmcg: 0.8, auto: 0.5 },
  },
  {
    key: 'ey', label: 'EY', kind: 'Big Four advisory', phrase: 'EY', color: '#0891b2', strikes: 'Proposal', gap: [15, 35],
    how: [
      { at: 0.2, text: 'Starts with a risk or compliance review' },
      { at: 0.45, text: 'Finds data-privacy gaps in the current process' },
      { at: 0.7, text: 'Proposes a fixed-fee assessment first' },
      { at: 1, text: 'Turns the assessment into the rollout' },
    ],
    signals: ['Compliance or legal joins the conversation', 'The buyer asks for a "current state assessment"', 'Data privacy questions come up before the demo'],
    counter: 'Answer privacy and audit questions up front with a one-page data note, and offer the assessment as week one of our own plan.',
    weights: { pharma: 2.8, bfsi: 2.6, fintech: 2, it: 1, mfg: 1, logistics: 0.8, fmcg: 0.8, auto: 0.5 },
  },
  {
    key: 'tcs', label: 'TCS', kind: 'Indian IT services', phrase: 'TCS', color: '#d97706', strikes: 'Negotiation', gap: [-30, -12],
    how: [
      { at: 0.2, text: 'Is already the IT vendor under a master agreement' },
      { at: 0.5, text: 'Offers to add the rollout as a change request' },
      { at: 0.8, text: 'Quotes lower day rates from an offshore team' },
      { at: 1, text: 'Closes through procurement at the existing rate card' },
    ],
    signals: ['Procurement asks to compare our day rates', '"Our IT vendor can do this under the current contract"', 'The buyer asks for an offshore option'],
    counter: 'Compare cost per outcome, not day rates: our team, our timeline and our go-live date, against a change request with no date.',
    weights: { mfg: 2.6, logistics: 2.4, auto: 2, fmcg: 2, it: 1.6, bfsi: 1.4, fintech: 1, pharma: 1 },
  },
  {
    key: 'infosys', label: 'Infosys', kind: 'Indian IT services', phrase: 'Infosys', color: '#db2777', strikes: 'Demo', gap: [-20, -5],
    how: [
      { at: 0.2, text: 'Shows a ready-made accelerator in the first meeting' },
      { at: 0.45, text: 'Offers a free proof of concept for one team' },
      { at: 0.7, text: 'Prices per user per month with no setup fee' },
      { at: 1, text: 'Converts the proof of concept within two weeks' },
    ],
    signals: ['The buyer asks for a free proof of concept', 'Field staff mention another demo', 'The manager wants a ready-made template'],
    counter: 'Run a short paid pilot on their own data, with success criteria and an end date agreed up front.',
    weights: { fintech: 2.6, auto: 2.2, fmcg: 2.2, logistics: 1.8, it: 1.4, mfg: 1.2, bfsi: 1, pharma: 0.8 },
  },
  {
    key: 'none', label: 'No decision (stays on spreadsheets)', kind: 'No decision', phrase: 'no decision (the buyer stayed on spreadsheets)', color: '#64748b', strikes: 'Negotiation', gap: null,
    how: [
      { at: 0.4, text: 'Interest fades after the demo' },
      { at: 0.65, text: 'The decision moves to next quarter' },
      { at: 0.85, text: 'Budget goes to another project' },
      { at: 1, text: 'The deal closes as "not now"' },
    ],
    signals: ['No reply for 10 days or more', 'Our champion stops looping in the decision maker', '"Let us revisit after the financial year"'],
    counter: 'Tie the decision to a dated cost, such as leads lost each week without follow-up, and agree the next step on every call.',
    weights: { auto: 1.5, fmcg: 1.5, logistics: 1.5, mfg: 1.5, fintech: 1.5, it: 1.5, bfsi: 1.5, pharma: 1.5 },
  },
]
export const RIVAL_NOTE = 'Rival names are real firms, used for illustration only. Every figure, move and past deal shown for them is synthetic, made up for this prototype, and does not describe how these firms actually sell.'
export const RIVAL = Object.fromEntries(RIVALS.map((r) => [r.key, r]))

// What could still go wrong. `test` says whether an open deal already shows the warning sign.
export const EDGE_CASES = [
  { key: 'undercut', title: 'A rival undercuts at the last minute', stage: 'Negotiation', rival: 'tcs', signal: 'Procurement asks for your "best and final" price', response: 'Hold the price and trade scope: fewer seats now, more later.', test: (c) => c.text(/cheaper|quoted|below|discount|budget|day rate/) },
  { key: 'silent', title: 'The buyer goes silent', stage: 'Any stage', rival: 'none', signal: 'No reply for 10 days or more', response: 'Send one short note with a dated reason to talk, then call the decision maker.', test: (c) => c.gaps > 0 },
  { key: 'single', title: 'Only one person on their side knows us', stage: 'Any stage', rival: 'none', signal: 'Every message goes to the same contact', response: 'Meet the budget owner before Proposal; ask your contact to introduce them.', test: (c) => c.theirPeople <= 1 },
  { key: 'pilot', title: 'A free proof of concept that never converts', stage: 'Demo', rival: 'infosys', signal: 'The proof of concept is extended without success criteria', response: 'Agree success criteria and an end date before any pilot starts.', test: (c) => c.text(/pilot|free trial|proof of concept/) },
  { key: 'gap', title: 'A must-have we do not offer', stage: 'Proposal', rival: 'accenture', signal: 'A requirement keeps coming back that is not on our roadmap', response: 'Say plainly what we do not do, offer the nearest workaround, and price the rest.', test: (c) => c.text(/not on our roadmap|we do not offer|we don't offer/) },
  { key: 'retender', title: 'Procurement reopens the deal to other vendors', stage: 'Proposal', rival: 'ey', signal: 'A new shortlist or RFP arrives', response: 'Ask what changed, and offer a reference call with a similar customer.', test: (c) => c.text(/procurement|rfp|shortlist|tender/) },
  { key: 'fy', title: 'Budget freeze at financial year end', stage: 'Negotiation', rival: 'none', signal: '"Let us revisit after March"', response: 'Offer to start work now and begin billing in April.', test: (c) => c.text(/after march|financial year|year[- ]end|budget freeze|next quarter|revisit in april/i),
    // No sign in the story yet, but the forecast close lands in January to March, so keep an eye on it.
    watch: (c) => (c.closeMonth >= 0 && c.closeMonth <= 2 ? `The forecast close is in ${['January', 'February', 'March'][c.closeMonth]}, before the financial year ends` : null) },
  { key: 'bundle', title: 'The incumbent IT vendor adds it to their contract', stage: 'Discovery', rival: 'accenture', signal: '"Our IT vendor offered to do this too"', response: 'Compare the cost over a year, including whether the field team will actually use it.', test: (c) => c.text(/erp|already use|bundle|it vendor|existing contract/) },
]

// Seeded random numbers keyed by a deal id, so tags never change between loads.
function rngFor(id) {
  let h = 2166136261
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pickWeighted = (r, items) => {
  const sum = items.reduce((n, [, w]) => n + w, 0)
  let x = r() * sum
  for (const [k, w] of items) { x -= w; if (x <= 0) return k }
  return items[items.length - 1][0]
}

// The sample history, each deal tagged with the rival in it, how the rival moved and what went wrong.
export function rivalDeals(now) {
  return sampleDeals(now).map((d) => {
    const r = rngFor(d.id)
    const rival = pickWeighted(r, RIVALS.map((x) => [x.key, x.weights[d.domain] || 1]))
    const contested = d.outcome === 'lost' || r() < 0.65
    const lostStage = CYCLE_STAGES[d.stageDays.length - 1]
    const R = RIVAL[rival]
    const gap = R.gap ? Math.round(R.gap[0] + (R.gap[1] - R.gap[0]) * r()) : null
    const moves = R.how.map((m) => ({ ...m, day: Math.max(1, Math.round(d.total * Math.min(1, m.at + (r() - 0.5) * 0.12))) }))
    const enteredDay = moves[0].day
    const edges = EDGE_CASES.filter((e) => r() < (e.rival === rival ? 0.42 : 0.12) * (d.outcome === 'lost' ? 1.4 : 0.8)).map((e) => e.key)
    return { ...d, rival: contested ? rival : null, gap, moves, enteredDay, lostStage: d.outcome === 'lost' ? lostStage : null, edges }
  })
}

// Deals lost in Certis join the history when the reason points to a rival type.
export function rivalOfReason(text = '') {
  const named = RIVALS.find((R) => R.key !== 'none' && new RegExp(`\\b${R.label}\\b`, 'i').test(text))
  if (named) return named.key
  if (/cheaper|price|lower quote|budget|day rate|offshore/i.test(text)) return 'tcs'
  if (/erp|existing vendor|suite|bundle|managed services/i.test(text)) return 'accenture'
  if (/compliance|audit|assessment|risk review/i.test(text)) return 'ey'
  if (/advis|transformation|consult/i.test(text)) return 'deloitte'
  if (/whatsapp|pilot|startup|proof of concept/i.test(text)) return 'infosys'
  if (/not now|later|no decision|postpone|spreadsheet/i.test(text)) return 'none'
  return null
}
export function liveLosses(state, now) {
  const out = []
  for (const a of state.accounts) {
    const opp = mainOpportunity(state, a.id)
    if (!opp || opp.stage !== 'Lost') continue
    const rival = opp.lostTo || rivalOfReason(opp.lostReason)
    const st = buildStory(state, a.id, now)
    const lostStage = [...(st?.chapters || [])].reverse().find((c) => CYCLE_STAGES.includes(c.stage))?.stage || 'Discovery'
    out.push({ accountId: a.id, name: a.name, domain: domainOf(a), value: opp.value, rival, lostStage, reason: opp.lostReason || '', days: st?.days || 0, signals: (st?.signals || []).filter((s) => s.kind === 'risk').map((s) => s.text) })
  }
  return out
}

// Lost deals recorded in Certis, shaped like history rows so they count in the shares.
export function liveLossRows(state, now) {
  return liveLosses(state, now).filter((l) => l.rival).map((l) => ({
    id: `live_${l.accountId}`, live: true, accountId: l.accountId, domain: l.domain, outcome: 'lost', rival: l.rival,
    lostStage: l.lostStage, value: l.value, total: l.days, enteredDay: null, gap: null, edges: [],
  }))
}

// One summary per rival type, optionally for one domain.
export function rivalSummary(deals, domain = '') {
  const pool = domain ? deals.filter((d) => d.domain === domain) : deals
  const lost = pool.filter((d) => d.outcome === 'lost')
  return RIVALS.map((R) => {
    const theirs = pool.filter((d) => d.rival === R.key)
    const beat = theirs.filter((d) => d.outcome === 'lost')
    const stageCount = {}
    for (const d of beat) stageCount[d.lostStage] = (stageCount[d.lostStage] || 0) + 1
    const where = Object.entries(stageCount).sort((a, b) => b[1] - a[1])[0]?.[0] || R.strikes
    const byDomain = {}
    for (const d of beat) byDomain[d.domain] = (byDomain[d.domain] || 0) + 1
    return {
      ...R,
      contested: theirs.length,
      beatUs: beat.length,
      shareOfLosses: lost.length ? beat.length / lost.length : 0,
      ourWinRate: theirs.length ? (theirs.length - beat.length) / theirs.length : 0,
      where,
      closeAfterEntry: quantile(beat.filter((d) => d.enteredDay != null).map((d) => d.total - d.enteredDay), 0.5),
      medianGap: R.gap ? quantile(beat.filter((d) => d.gap != null).map((d) => d.gap), 0.5) : null,
      live: beat.filter((d) => d.live).length,
      topDomains: Object.entries(byDomain).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => ({ key: k, label: DOMAIN_LABEL[k], n })),
    }
  }).sort((a, b) => b.beatUs - a.beatUs)
}

export function rivalHeadline(rows) {
  const top = rows[0]
  if (!top || !top.beatUs) return 'Not enough lost deals to compare rivals'
  const gap = top.medianGap == null ? '' : `, ${top.medianGap < 0 ? `about ${-top.medianGap}% cheaper` : `about ${top.medianGap}% dearer`}`
  return `${top.label} took ${Math.round(top.shareOfLosses * 100)}% of the deals we lost, mostly at ${top.where}${gap}`
}

// The facts about an open deal that the edge-case tests read.
function dealContext(state, accountId, now) {
  const st = buildStory(state, accountId, now)
  const words = [...(st?.events || []).map((e) => `${e.title} ${e.body || ''}`), ...(st?.signals || []).map((s) => s.text)].join(' \n ')
  const us = new Set([state.user?.name, 'Asha Rao', 'Karan Malhotra', 'Neha Joshi'].filter(Boolean))
  return { st, words, gaps: (st?.signals || []).filter((s) => s.channel === 'gap').length, theirPeople: (st?.people || []).filter((p) => !us.has(p)).length }
}

// Everything the playbook shows for one open deal.
export function dealPlaybook(state, accountId, now = Date.now()) {
  const a = state.accounts.find((x) => x.id === accountId)
  const opp = a && mainOpportunity(state, accountId)
  if (!a || !opp) return null
  const domain = domainOf(a)
  const all = rivalDeals(now)
  const band = bandOf(opp.value)
  let similar = all.filter((d) => d.domain === domain && bandOf(d.value) === band)
  let basis = 'domain and size'
  if (similar.length < 12) { similar = all.filter((d) => d.domain === domain); basis = 'domain' }
  const ctx = dealContext(state, accountId, now)
  const daysOpen = ctx.st ? Math.max(0, Math.round((now - ctx.st.first) / DAY)) : 0
  const stage = opp.stage
  const stageStart = ctx.st?.chapters.filter((c) => c.stage === stage).at(-1)?.start ?? ctx.st?.first ?? now
  const est = domain && CYCLE_STAGES.includes(stage) ? estimateClose(all, { domain, band, stage, daysInStage: Math.max(0, Math.round((now - stageStart) / DAY)), now }) : null
  const lost = similar.filter((d) => d.outcome === 'lost')
  const won = similar.filter((d) => d.outcome === 'won')
  const lostTo = RIVALS.map((R) => ({ key: R.key, label: R.label, n: lost.filter((d) => d.rival === R.key).length })).sort((x, y) => y.n - x.n)
  const likely = lostTo[0]?.n ? RIVAL[lostTo[0].key] : null
  // The likely rival's moves in similar losses, as median days from first contact.
  const theirLosses = likely ? lost.filter((d) => d.rival === likely.key) : []
  const replay = likely ? likely.how.map((m, i) => ({ text: m.text, day: quantile(theirLosses.map((d) => d.moves[i].day), 0.5) })) : []
  const doneByNow = likely ? replay.filter((m) => m.day <= daysOpen) : []
  const vsThem = likely ? similar.filter((d) => d.rival === likely.key) : []
  const ourWin = vsThem.length ? vsThem.filter((d) => d.outcome === 'won').length / vsThem.length : 0
  const text = (re) => re.test(ctx.words)
  const c = { text, gaps: ctx.gaps, theirPeople: ctx.theirPeople, closeMonth: est ? new Date(est.likely).getMonth() : -1 }
  const edges = EDGE_CASES.map((e) => {
    const hit = similar.filter((d) => d.edges.includes(e.key))
    const lostWhen = hit.filter((d) => d.outcome === 'lost').length
    const seen = !!e.test(c)
    return { ...e, test: undefined, watch: undefined, seen, watchWhy: !seen && e.watch ? e.watch(c) : null, share: similar.length ? hit.length / similar.length : 0, lossRate: hit.length ? lostWhen / hit.length : 0, n: hit.length }
  }).sort((x, y) => (Number(y.seen) - Number(x.seen)) || (Number(!!y.watchWhy) - Number(!!x.watchWhy)) || (y.lossRate * y.share) - (x.lossRate * x.share))
  const examples = theirLosses.slice().sort((x, y) => y.closedAt - x.closedAt).slice(0, 4)
  return {
    account: a, opp, domain, domainLabel: DOMAIN_LABEL[domain] || 'Unknown domain', band, basis, stage, daysOpen, est,
    similar: similar.length, won: won.length, lost: lost.length, lostTo, likely, replay, doneByNow, ourWin, vsThem: vsThem.length,
    edges, examples, open: CYCLE_STAGES.includes(stage),
  }
}

export function openPlaybooks(state, now) {
  return state.accounts
    .map((a) => mainOpportunity(state, a.id) && CYCLE_STAGES.includes(mainOpportunity(state, a.id).stage) ? dealPlaybook(state, a.id, now) : null)
    .filter(Boolean)
}

// A counter-move draft for this deal and edge case that is still waiting for approval, if any.
export const pendingCounter = (state, accountId, edgeKey) =>
  state.outbox.find((d) => d.status === 'pending' && d.source === `rival:${accountId}:${edgeKey}`) || null

// A counter-move message for the deal's main contact. It only drafts; a person approves it in Messages.
export function counterDraft(state, pb, edge) {
  const contact = state.contacts.find((x) => x.id === pb.opp.contactId)
  if (!contact?.email) return null
  const first = contact.name.split(' ')[0]
  const me = state.user?.name || 'Asha Rao'
  const lines = {
    undercut: 'I know price matters. Rather than a smaller discount on everything, could we start with a first phase that fits your budget and add the rest once your team sees results?',
    silent: 'I have not heard from you in a while, so a quick check: is this still a priority this quarter? If it helps, I can hold 20 minutes on Thursday to agree the next step.',
    single: 'Would it help if I walked whoever owns the budget through the plan? A 20-minute call would let me answer their questions directly.',
    pilot: 'Before we start a pilot or proof of concept, could we agree what success looks like and the date we decide? That keeps it short and useful for your team.',
    gap: 'You asked for something that is not on our roadmap yet. Here is how other teams handle it today, and what it would cost to add.',
    retender: 'I hear the deal may go to a wider shortlist. Could you tell me what changed? I can also set up a call with a customer in your industry.',
    fy: 'If the budget is tight before March, we could start the work now and begin billing in April, so your team does not lose the quarter.',
    bundle: 'If your IT vendor offered to add this to their contract, I would be glad to compare the cost over a year, including how your field team would use it.',
  }
  return {
    contactId: contact.id, channel: 'email', to: contact.email, source: `rival:${pb.account.id}:${edge.key}`,
    subject: `${pb.account.name}: next steps`,
    body: `Hi ${first},\n\n${lines[edge.key] || 'Following up on our last conversation.'}\n\nThanks,\n${me}`,
  }
}
