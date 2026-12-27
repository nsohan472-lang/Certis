// Sales cycles by domain: how long deals take to close, stage by stage.
// Pure functions only. The history below is SYNTHETIC sample data, generated with a fixed seed so it is the
// same on every load. It is not an industry benchmark. Deals won or lost in Certis are added to it live.
import { buildStory, mainOpportunity } from './story.js'

const DAY = 24 * 3600 * 1000
export const CYCLE_STAGES = ['Discovery', 'Demo', 'Proposal', 'Negotiation']
export const SIZE_BANDS = [
  { key: 'small', label: 'Under ₹5L', min: 0, max: 500000 },
  { key: 'mid', label: '₹5L to ₹25L', min: 500000, max: 2500000 },
  { key: 'large', label: 'Over ₹25L', min: 2500000, max: Infinity },
]
export const bandOf = (value) => SIZE_BANDS.find((b) => value >= b.min && value < b.max)?.key || 'small'

// Medians in days for each stage, how wide deals spread around them, deal sizes, win rate, buying group and
// the delays seen in these sample deals.
export const DOMAINS = [
  { key: 'fintech', label: 'Fintech', stages: [9, 11, 14, 12], spread: 0.35, size: [150000, 1800000], win: 0.42, buyers: '2 to 3', delays: ['Integration with the lending stack', 'Founder availability', 'Pilot before contract'] },
  { key: 'auto', label: 'Automotive', stages: [7, 9, 12, 10], spread: 0.3, size: [120000, 900000], win: 0.48, buyers: '2', delays: ['Dealer principal availability', 'OEM portal approval', 'Month-end sales push'] },
  { key: 'fmcg', label: 'FMCG and agri', stages: [11, 13, 18, 14], spread: 0.35, size: [200000, 2200000], win: 0.38, buyers: '3', delays: ['Distributor onboarding', 'Festive-season freeze', 'Price negotiation with procurement'] },
  { key: 'logistics', label: 'Logistics', stages: [12, 14, 20, 17], spread: 0.35, size: [250000, 3000000], win: 0.36, buyers: '3 to 4', delays: ['Fleet integration pilot', 'Branch rollout planning', 'Procurement comparison'] },
  { key: 'it', label: 'IT and engineering services', stages: [17, 21, 31, 28], spread: 0.4, size: [600000, 6000000], win: 0.31, buyers: '4 to 6', delays: ['Security questionnaire', 'Global procurement sign-off', 'Pilot extended'] },
  { key: 'mfg', label: 'Manufacturing', stages: [19, 24, 36, 31], spread: 0.4, size: [500000, 5000000], win: 0.33, buyers: '4 to 5', delays: ['Plant head sign-off', 'ERP integration scoping', 'Financial-year budget cycle'] },
  { key: 'bfsi', label: 'Banking and finance', stages: [24, 29, 46, 44], spread: 0.4, size: [1000000, 12000000], win: 0.27, buyers: '5 to 8', delays: ['Vendor risk and InfoSec review', 'Data residency checks', 'Committee approval'] },
  { key: 'pharma', label: 'Pharma and life sciences', stages: [27, 31, 56, 46], spread: 0.4, size: [800000, 9000000], win: 0.29, buyers: '5 to 7', delays: ['System validation and audit trail review', 'Quality and compliance sign-off', 'Procurement panel'] },
]
export const DOMAIN_LABEL = Object.fromEntries(DOMAINS.map((d) => [d.key, d.label]))

// Which domain an account belongs to, from its industry tags.
const RULES = [
  [/pharma|life science|biotech|health/i, 'pharma'],
  [/fintech|financial tech|lending|payments/i, 'fintech'],
  [/bank|insurance|nbfc|finance|bfsi/i, 'bfsi'],
  [/software|it services|engineering services|ites|saas|technology/i, 'it'],
  [/auto|dealer|two-wheeler|ev\b/i, 'auto'],
  [/logistic|freight|transport|warehous/i, 'logistics'],
  [/fmcg|food|agri|consumer|beverage/i, 'fmcg'],
  [/manufactur|ceramic|building material|steel|textile|chemical|industrial/i, 'mfg'],
]
export function domainOf(account) {
  const text = [account?.name, ...(account?.industry || [])].join(' ')
  // Industry tags are checked first so a name like "Pragati Pharma" still matches when tags are empty.
  for (const [re, key] of RULES) if ((account?.industry || []).some((t) => re.test(t))) return key
  for (const [re, key] of RULES) if (re.test(text)) return key
  return null
}

// Small seeded random generator, so the sample history never changes.
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const SIZE_FACTOR = { small: 0.85, mid: 1.1, large: 1.45 }

export function sampleDeals(now) {
  const deals = []
  DOMAINS.forEach((d, di) => {
    const r = rng(1009 + di * 7919)
    for (let i = 0; i < 40; i++) {
      const value = Math.round((d.size[0] + (d.size[1] - d.size[0]) * r() ** 1.6) / 10000) * 10000
      const f = SIZE_FACTOR[bandOf(value)]
      const won = r() < d.win
      const lostAt = won ? 4 : 1 + Math.floor(r() * 3) // lost deals stop in Demo, Proposal or Negotiation
      const stageDays = d.stages.map((m) => Math.max(2, Math.round(m * f * (1 + (r() * 2 - 1) * (d.spread + 0.15)))))
      const reached = won ? stageDays : stageDays.slice(0, lostAt + 1)
      const total = reached.reduce((a, b) => a + b, 0)
      const closedAt = now - Math.floor(r() * 720) * DAY - 3 * DAY
      deals.push({
        id: `cyc_${d.key}_${i}`, domain: d.key, value, outcome: won ? 'won' : 'lost', stageDays: reached, total,
        closedAt, startedAt: closedAt - total * DAY, delay: d.delays[Math.floor(r() * d.delays.length)], sample: true,
      })
    }
  })
  return deals
}

// Deals closed in Certis itself join the history (their stage timing comes from the case story).
export function liveDeals(state, now) {
  const out = []
  for (const a of state.accounts) {
    const opp = mainOpportunity(state, a.id)
    const domain = domainOf(a)
    if (!opp || !domain || (opp.stage !== 'Won' && opp.stage !== 'Lost')) continue
    const st = buildStory(state, a.id, now)
    if (!st || !st.events.length) continue
    const stageDays = []
    const chapters = st.chapters.filter((c) => CYCLE_STAGES.includes(c.stage))
    chapters.forEach((c, i) => {
      const end = (st.chapters[st.chapters.indexOf(c) + 1]?.start) ?? st.lastAt
      stageDays[i] = Math.max(1, Math.round((end - c.start) / DAY))
    })
    out.push({ id: `live_${a.id}`, domain, value: opp.value, outcome: opp.stage === 'Won' ? 'won' : 'lost', stageDays, total: Math.max(1, st.days), closedAt: st.lastAt, startedAt: st.first, delay: null, sample: false, accountId: a.id, name: a.name })
  }
  return out
}

export function allDeals(state, now) { return [...sampleDeals(now), ...liveDeals(state, now)] }

export function quantile(xs, q) {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const pos = (s.length - 1) * q
  const lo = Math.floor(pos), hi = Math.ceil(pos)
  return Math.round(s[lo] + (s[hi] - s[lo]) * (pos - lo))
}

export function filterDeals(deals, { band = 'all', months = 0, now = Date.now() } = {}) {
  return deals.filter((d) => (band === 'all' || bandOf(d.value) === band) && (!months || d.closedAt >= now - months * 30 * DAY))
}

// One row per domain: medians per stage (won deals), total spread, win rate, size, delays.
export function cycleStats(deals) {
  return DOMAINS.map((d) => {
    const mine = deals.filter((x) => x.domain === d.key)
    // Every won deal counts for totals and win rate; stage timing uses won deals that went through all four stages.
    const won = mine.filter((x) => x.outcome === 'won')
    const full = won.filter((x) => x.stageDays.length === 4)
    const stage = CYCLE_STAGES.map((_, i) => quantile(full.map((x) => x.stageDays[i]), 0.5))
    const stage75 = CYCLE_STAGES.map((_, i) => quantile(full.map((x) => x.stageDays[i]), 0.75))
    const stage25 = CYCLE_STAGES.map((_, i) => quantile(full.map((x) => x.stageDays[i]), 0.25))
    const totals = won.map((x) => x.total)
    const delays = {}
    for (const x of mine) if (x.delay && (x.outcome === 'lost' || x.total > quantile(totals, 0.5))) delays[x.delay] = (delays[x.delay] || 0) + 1
    const longest = stage.indexOf(Math.max(...stage))
    const sum = stage.reduce((a, b) => a + b, 0) || 1
    return {
      key: d.key, label: d.label, buyers: d.buyers, n: mine.length, nWon: won.length, thin: won.length < THIN,
      stage, stage25, stage75,
      median: quantile(totals, 0.5), p25: quantile(totals, 0.25), p75: quantile(totals, 0.75),
      winRate: mine.length ? won.length / mine.length : 0,
      avgValue: won.length ? Math.round(won.reduce((a, x) => a + x.value, 0) / won.length) : 0,
      longest: CYCLE_STAGES[longest], longestShare: Math.round((stage[longest] / sum) * 100),
      delays: Object.entries(delays).sort((a, b) => b[1] - a[1]).map(([text, count]) => ({ text, count })),
      bySize: SIZE_BANDS.map((b) => ({ ...b, median: quantile(won.filter((x) => bandOf(x.value) === b.key).map((x) => x.total), 0.5), n: won.filter((x) => bandOf(x.value) === b.key).length })),
    }
  }).filter((r) => r.nWon > 0)
}

// Fewer won deals than this and a domain's figures are shown but flagged, and left out of the headline.
export const THIN = 3
export const reliable = (rows) => (rows.filter((r) => !r.thin).length >= 2 ? rows.filter((r) => !r.thin) : rows)

export function headlineOf(all) {
  const rows = reliable(all)
  if (rows.length < 2) return rows[0] ? `${rows[0].label} deals close in about ${rows[0].median} days` : 'Not enough closed deals to compare'
  const s = [...rows].sort((a, b) => a.median - b.median)
  const fast = s[0], slow = s[s.length - 1]
  const x = fast.median ? (slow.median / fast.median).toFixed(1) : '–'
  // Lowercase the first word only when it is an ordinary word, so IT and FMCG keep their capitals.
  const lower = (t) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t)
  return `${slow.label} deals take longest: ${slow.median} days median, ${x}× ${lower(fast.label)} at ${fast.median} days`
}

// Estimate when a deal will close, from its domain, size and where it is now.
export function estimateClose(deals, { domain, band = 'all', stage = 'Discovery', daysInStage = 0, now = Date.now() }) {
  let pool = deals.filter((d) => d.domain === domain && d.outcome === 'won' && d.stageDays.length === 4)
  const sized = band === 'all' ? pool : pool.filter((d) => bandOf(d.value) === band)
  const usedBand = sized.length >= 4 ? band : 'all'
  if (sized.length >= 4) pool = sized
  if (!pool.length) return null
  const i = Math.max(0, CYCLE_STAGES.indexOf(stage))
  const rem = pool.map((d) => Math.max(0, d.stageDays[i] - daysInStage) + d.stageDays.slice(i + 1).reduce((a, b) => a + b, 0))
  const p50 = quantile(rem, 0.5), p25 = quantile(rem, 0.25), p75 = quantile(rem, 0.75)
  const stageMedian = quantile(pool.map((d) => d.stageDays[i]), 0.5)
  const stage75 = quantile(pool.map((d) => d.stageDays[i]), 0.75)
  return {
    n: pool.length, usedBand, p25, p50, p75,
    early: now + p25 * DAY, likely: now + p50 * DAY, late: now + p75 * DAY,
    stageMedian, stage75, overStage: daysInStage > stage75,
  }
}

// Open deals in Certis, measured against the history for their domain.
export function openDealsCheck(state, deals, now) {
  const out = []
  for (const a of state.accounts) {
    const opp = mainOpportunity(state, a.id)
    if (!opp || !CYCLE_STAGES.includes(opp.stage)) continue
    const domain = domainOf(a)
    const st = buildStory(state, a.id, now)
    const started = st?.first ?? a.createdAt
    const stageStart = st?.chapters.filter((c) => c.stage === opp.stage).at(-1)?.start ?? started
    const daysOpen = Math.max(0, Math.round((now - started) / DAY))
    const daysInStage = Math.max(0, Math.round((now - stageStart) / DAY))
    const est = domain ? estimateClose(deals, { domain, band: bandOf(opp.value), stage: opp.stage, daysInStage, now }) : null
    let status = 'unknown'
    if (est) status = est.overStage ? 'stuck' : daysOpen + est.p50 > (cycleStats(deals.filter((d) => d.domain === domain))[0]?.p75 ?? Infinity) ? 'long' : 'ok'
    out.push({ accountId: a.id, account: a.name, opp, domain, daysOpen, daysInStage, est, status })
  }
  return out
}

export const STATUS_TEXT = { ok: 'On track', long: 'Running long', stuck: 'Stuck in stage', unknown: 'No domain set' }
