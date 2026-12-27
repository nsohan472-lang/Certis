// Reports: lead sources, closures by source, leaderboard, funnel and forecast, win and loss, and the
// private sales-cost report. Pure functions only, so node --test can cover them.
// The lead history is SYNTHETIC sample data from a fixed seed (same on every load), with deals in Certis
// joined live. Salaries are synthetic too. Nothing here is a real company, person or benchmark.

import { CYCLE_STAGES, DOMAINS, DOMAIN_LABEL, domainOf } from './cycles.js'

const HOUR = 3600 * 1000
const DAY = 24 * HOUR

// ---------- sources ----------
// qual: share of leads that qualify; win: share of qualified leads that are won; spend: monthly cost of
// running the channel in ₹ (tools, ads, events, referral rewards). Salaries are not included.
export const SOURCES = [
  { key: 'cold', label: 'Cold call', qual: 0.2, win: 0.2, spend: 40000 },
  { key: 'referral', label: 'Referral', qual: 0.58, win: 0.46, spend: 10000 },
  { key: 'website', label: 'Website enquiry', qual: 0.36, win: 0.3, spend: 60000 },
  { key: 'whatsapp', label: 'WhatsApp', qual: 0.32, win: 0.26, spend: 20000 },
  { key: 'event', label: 'Trade show or event', qual: 0.34, win: 0.3, spend: 120000 },
  { key: 'linkedin', label: 'LinkedIn', qual: 0.28, win: 0.24, spend: 45000 },
  { key: 'partner', label: 'Partner or channel', qual: 0.48, win: 0.38, spend: 25000 },
  { key: 'email', label: 'Email campaign', qual: 0.18, win: 0.2, spend: 15000 },
  { key: 'walkin', label: 'Walk-in', qual: 0.5, win: 0.34, spend: 0 },
]
export const SOURCE_LABEL = { ...Object.fromEntries(SOURCES.map((s) => [s.key, s.label])), unknown: 'Not recorded' }
const CHANNEL_SOURCE = { Referral: 'referral', Website: 'website', WhatsApp: 'whatsapp', 'Walk-in': 'walkin', LinkedIn: 'linkedin', Event: 'event', Outbound: 'cold' }

// Company size by annual turnover, following India's MSME limits revised from 1 April 2025
// (micro up to ₹10 Cr, small up to ₹100 Cr, medium up to ₹500 Cr).
export const SIZES = [
  { key: 'micro', label: 'Micro (turnover up to ₹10 Cr)', short: 'Micro' },
  { key: 'small', label: 'Small (up to ₹100 Cr)', short: 'Small' },
  { key: 'medium', label: 'Medium (up to ₹500 Cr)', short: 'Medium' },
  { key: 'large', label: 'Large (over ₹500 Cr)', short: 'Large' },
]
export const SIZE_LABEL = Object.fromEntries(SIZES.map((s) => [s.key, s.short]))
const SIZE_VALUE = { micro: 0.45, small: 0.75, medium: 1, large: 1.6 }
const REVENUE_SIZE = { 'Less than ₹1 Cr': 'micro', '₹1 Cr to ₹10 Cr': 'micro', '₹10 Cr to ₹100 Cr': 'small', '₹100 Cr to ₹1,000 Cr': 'medium', 'More than ₹1,000 Cr': 'large' }

export const LOSS_REASONS = ['Price', 'Chose a rival', 'No decision', 'Budget or timing', 'Missing feature', 'Went quiet']

// ---------- the sales team (synthetic) ----------
// monthly: fixed monthly CTC in ₹. incentive: share of revenue won paid as incentive.
// quota: quarterly target in ₹. The manufacturing desk sells to medium manufacturing companies.
export const TEAMS = ['West', 'South', 'North', 'East', 'Manufacturing desk']
export const REPS = [
  { id: 'rep_asha', name: 'Asha Rao', team: 'West', city: 'Pune', level: 'Senior', monthly: 95000, incentive: 0.02, quota: 4700000, you: true },
  { id: 'rep_rohit', name: 'Rohit Deshmukh', team: 'West', city: 'Mumbai', level: 'Executive', monthly: 58000, incentive: 0.025, quota: 3200000 },
  { id: 'rep_sneha', name: 'Sneha Patil', team: 'West', city: 'Nashik', level: 'Executive', monthly: 52000, incentive: 0.025, quota: 3000000 },
  { id: 'rep_karthik', name: 'Karthik Raman', team: 'South', city: 'Chennai', level: 'Senior', monthly: 92000, incentive: 0.02, quota: 4600000 },
  { id: 'rep_divya', name: 'Divya Menon', team: 'South', city: 'Kochi', level: 'Executive', monthly: 55000, incentive: 0.025, quota: 3100000 },
  { id: 'rep_arvind', name: 'Arvind Shetty', team: 'South', city: 'Bengaluru', level: 'Executive', monthly: 60000, incentive: 0.025, quota: 3400000 },
  { id: 'rep_manpreet', name: 'Manpreet Kaur', team: 'North', city: 'Delhi', level: 'Senior', monthly: 98000, incentive: 0.02, quota: 4700000 },
  { id: 'rep_aman', name: 'Aman Verma', team: 'North', city: 'Lucknow', level: 'Executive', monthly: 50000, incentive: 0.025, quota: 2800000 },
  { id: 'rep_sourav', name: 'Sourav Das', team: 'East', city: 'Kolkata', level: 'Executive', monthly: 54000, incentive: 0.025, quota: 3000000 },
  { id: 'rep_vikas', name: 'Vikas Joshi', team: 'Manufacturing desk', city: 'Ahmedabad', level: 'Lead', monthly: 140000, incentive: 0.015, quota: 6800000, mfg: true },
  { id: 'rep_pooja', name: 'Pooja Shah', team: 'Manufacturing desk', city: 'Vadodara', level: 'Senior', monthly: 105000, incentive: 0.02, quota: 5700000, mfg: true },
  { id: 'rep_nitin', name: 'Nitin Kulkarni', team: 'Manufacturing desk', city: 'Pune', level: 'Executive', monthly: 62000, incentive: 0.025, quota: 4100000, mfg: true },
  { id: 'rep_ritu', name: 'Ritu Agarwal', team: 'Manufacturing desk', city: 'Coimbatore', level: 'Executive', monthly: 58000, incentive: 0.025, quota: 3800000, mfg: true },
]
export const REP = Object.fromEntries(REPS.map((r) => [r.id, r]))
const TEAM_STATE = { Pune: 'Maharashtra', Mumbai: 'Maharashtra', Nashik: 'Maharashtra', Chennai: 'Tamil Nadu', Kochi: 'Kerala', Bengaluru: 'Karnataka', Delhi: 'Delhi', Lucknow: 'Uttar Pradesh', Kolkata: 'West Bengal', Ahmedabad: 'Gujarat', Vadodara: 'Gujarat', Coimbatore: 'Tamil Nadu' }

// ---------- generator ----------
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
const pick = (r, list, weights) => {
  const total = weights.reduce((a, b) => a + b, 0)
  let x = r() * total
  for (let i = 0; i < list.length; i++) { x -= weights[i]; if (x <= 0) return list[i] }
  return list[list.length - 1]
}
export const startOfDay = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime() }

const MIX_GENERAL = [14, 12, 16, 14, 8, 10, 8, 10, 8]
const MIX_MFG = [16, 14, 8, 6, 22, 8, 16, 6, 4]
const DOMAIN_KEYS = DOMAINS.map((d) => d.key).filter((k) => k !== 'mfg')
export const HISTORY_MONTHS = 18

// About 1,400 synthetic leads over the last 18 months, anchored to the start of today.
export function sampleLeads(now = Date.now()) {
  const today = startOfDay(now)
  const r = rng(424242)
  const leads = []
  let n = 0
  for (const rep of REPS) {
    const perMonth = rep.mfg ? 5 : 6
    for (let m = 0; m < HISTORY_MONTHS; m++) {
      const count = perMonth + Math.floor(r() * 4) - 1
      for (let i = 0; i < count; i++) {
        const createdAt = today - (m * 30 + Math.floor(r() * 30)) * DAY - Math.floor(r() * 9 + 9) * HOUR
        if (createdAt > now) continue
        const source = pick(r, SOURCES, rep.mfg ? MIX_MFG : MIX_GENERAL)
        const domain = rep.mfg ? 'mfg' : r() < 0.12 ? 'mfg' : DOMAIN_KEYS[Math.floor(r() * DOMAIN_KEYS.length)]
        const size = rep.mfg ? (r() < 0.85 ? 'medium' : 'small') : pick(r, ['micro', 'small', 'medium', 'large'], [2, 4, 3, 1])
        const d = DOMAINS.find((x) => x.key === domain)
        const value = Math.round(((d.size[0] + (d.size[1] - d.size[0]) * r() ** 1.7) * SIZE_VALUE[size]) / 10000) * 10000
        const firstResponseHrs = Math.max(0.2, Math.round((source.key === 'walkin' ? r() * 2 : r() ** 2 * 40 + 0.3) * 10) / 10)
        const speed = firstResponseHrs <= 2 ? 1.15 : firstResponseHrs <= 24 ? 1 : 0.85
        const skill = rep.level === 'Lead' ? 1.15 : rep.level === 'Senior' ? 1.08 : 0.96 + (rep.id.length % 3) * 0.04
        const qualified = r() < source.qual * (size === 'micro' ? 0.85 : 1)
        const cycle = Math.round(d.stages.reduce((a, b) => a + b, 0) * (0.7 + r() * 0.7))
        let outcome; let closedAt; let stageReached; let lossReason = null
        if (!qualified) {
          outcome = 'disqualified'; stageReached = -1; closedAt = createdAt + Math.floor(2 + r() * 10) * DAY
          lossReason = source.key === 'cold' || source.key === 'email' ? 'Went quiet' : null
        } else {
          const won = r() < Math.min(0.85, source.win * (d.win / 0.34) * speed * skill)
          if (won) { outcome = 'won'; stageReached = 4; closedAt = createdAt + cycle * DAY } else {
            outcome = 'lost'; stageReached = Math.floor(r() * 4)
            closedAt = createdAt + Math.round(cycle * (0.25 + stageReached * 0.2)) * DAY
            lossReason = pick(r, LOSS_REASONS, source.key === 'cold' ? [3, 2, 3, 2, 1, 5] : source.key === 'referral' ? [4, 2, 2, 3, 2, 1] : [4, 4, 3, 3, 2, 2])
          }
        }
        if (closedAt > now) {
          const share = (now - createdAt) / (closedAt - createdAt)
          stageReached = outcome === 'disqualified' ? -1 : Math.min(3, Math.floor(share * 4))
          outcome = outcome === 'disqualified' ? 'new' : 'open'
          lossReason = null
        }
        const touches = Math.round(2 + r() * 6 + Math.max(0, stageReached) * 3)
        leads.push({
          id: `ld_${n++}`, createdAt, source: source.key, repId: rep.id, team: rep.team, state: TEAM_STATE[rep.city], domain, size, value,
          firstResponseHrs, outcome, stageReached, closedAt: outcome === 'open' || outcome === 'new' ? null : closedAt, expectedClose: outcome === 'open' ? closedAt : null,
          cycleDays: outcome === 'won' ? cycle : null, lossReason,
          calls: Math.round(touches * 0.45), emails: Math.round(touches * 0.4), meetings: Math.max(0, Math.round(touches * 0.15)), sample: true,
        })
      }
    }
  }
  return leads.sort((a, b) => b.createdAt - a.createdAt)
}

// Deals in Certis join the reports: the source is the primary contact's Channel; the owner is the user.
export function liveLeads(state, now = Date.now()) {
  const me = REPS.find((r) => r.you)
  return state.opportunities.map((o) => {
    const a = state.accounts.find((x) => x.id === o.accountId)
    const c = state.contacts.find((x) => x.id === o.contactId) || state.contacts.find((x) => x.accountId === o.accountId)
    const domain = domainOf(a) || 'other'
    const stageIdx = CYCLE_STAGES.indexOf(o.stage)
    const closed = o.stage === 'Won' || o.stage === 'Lost'
    const createdAt = Math.min(a?.createdAt || now, o.lastInteraction || now)
    const closedAt = closed ? (o.closedAt || o.lastInteraction || now) : null
    return {
      id: `live_${o.id}`, oppId: o.id, accountId: o.accountId, name: a?.name || o.name, createdAt, source: CHANNEL_SOURCE[c?.channel] || 'unknown', repId: me.id, team: me.team,
      state: 'Maharashtra', domain, size: REVENUE_SIZE[a?.revenue] || 'small', value: o.value || 0, firstResponseHrs: null,
      outcome: o.stage === 'Won' ? 'won' : o.stage === 'Lost' ? 'lost' : 'open', stageReached: o.stage === 'Won' ? 4 : stageIdx >= 0 ? stageIdx : 1,
      closedAt, expectedClose: closed ? null : now + 30 * DAY, cycleDays: o.stage === 'Won' ? Math.max(1, Math.round((closedAt - createdAt) / DAY)) : null,
      lossReason: o.stage === 'Lost' ? (o.lostReason ? 'Chose a rival' : 'No decision') : null, calls: 0, emails: 0, meetings: 0, sample: false,
    }
  })
}

export function allLeads(state, now = Date.now()) { return [...liveLeads(state, now), ...sampleLeads(now)] }

// ---------- filters ----------
export const PERIODS = [
  { key: '30', label: 'Last 30 days', days: 30 },
  { key: '90', label: 'Last 90 days', days: 90 },
  { key: '180', label: 'Last 6 months', days: 180 },
  { key: '365', label: 'Last 12 months', days: 365 },
  { key: 'all', label: 'All 18 months', days: HISTORY_MONTHS * 30 + 31 },
]
export const DEFAULT_FILTERS = { period: '365', source: 'all', domain: 'all', team: 'all', rep: 'all', size: 'all' }
export const periodDays = (key) => PERIODS.find((p) => p.key === key)?.days || 90
export const periodStart = (key, now) => startOfDay(now) - (periodDays(key) - 1) * DAY

// basis 'created': leads that came in during the period. basis 'closed': leads won or lost in the period.
export function filterLeads(leads, f, now = Date.now(), basis = 'created') {
  const from = periodStart(f.period, now)
  const to = now
  return leads.filter((l) => {
    const t = basis === 'closed' ? l.closedAt : l.createdAt
    if (t == null || t < from || t > to) return false
    if (f.source !== 'all' && l.source !== f.source) return false
    if (f.domain !== 'all' && l.domain !== f.domain) return false
    if (f.team !== 'all' && l.team !== f.team) return false
    if (f.rep !== 'all' && l.repId !== f.rep) return false
    if (f.size !== 'all' && l.size !== f.size) return false
    return true
  })
}
export const activeFilterCount = (f) => Object.keys(DEFAULT_FILTERS).filter((k) => k !== 'period' && f[k] !== DEFAULT_FILTERS[k]).length

// ---------- helpers ----------
export const median = (xs) => {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b)
  if (!s.length) return null
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const sum = (xs) => xs.reduce((a, b) => a + b, 0)
const isClosed = (l) => l.outcome === 'won' || l.outcome === 'lost'
// Win rate: won out of qualified leads that are decided (won or lost). Needs at least 1 decided lead.
export const winRate = (ls) => { const d = ls.filter(isClosed); return d.length ? ls.filter((l) => l.outcome === 'won').length / d.length : null }
export const qualRate = (ls) => { const d = ls.filter((l) => l.outcome !== 'new'); return d.length ? d.filter((l) => l.outcome !== 'disqualified').length / d.length : null }
export const THIN = 8 // fewer decided leads than this: too few to rely on

// Months in a period, for channel spend.
const monthsIn = (key) => periodDays(key) / 30

// ---------- lead sources ----------
export function sourceRows(leads, f, now = Date.now()) {
  const keys = [...SOURCES.map((s) => s.key), 'unknown']
  const months = monthsIn(f.period)
  const total = leads.length
  return keys.map((key) => {
    const ls = leads.filter((l) => l.source === key)
    if (!ls.length && key === 'unknown') return null
    const won = ls.filter((l) => l.outcome === 'won')
    const decided = ls.filter(isClosed).length
    const spend = Math.round((SOURCES.find((s) => s.key === key)?.spend || 0) * months * (f.source === 'all' || f.source === key ? 1 : 0))
    const revenue = sum(won.map((l) => l.value))
    return {
      key, label: SOURCE_LABEL[key], leads: ls.length, share: total ? ls.length / total : 0,
      qualified: ls.filter((l) => l.outcome !== 'disqualified' && l.outcome !== 'new').length, qualRate: qualRate(ls),
      open: ls.filter((l) => l.outcome === 'open' || l.outcome === 'new').length, lost: ls.filter((l) => l.outcome === 'lost' || l.outcome === 'disqualified').length,
      won: won.length, decided, winRate: winRate(ls), revenue, avgDeal: won.length ? Math.round(revenue / won.length) : null,
      daysToClose: median(won.map((l) => l.cycleDays)), response: median(ls.map((l) => l.firstResponseHrs)),
      spend, cpl: ls.length && spend ? Math.round(spend / ls.length) : null, cpw: won.length && spend ? Math.round(spend / won.length) : null,
      roi: spend ? revenue / spend : null, thin: decided < THIN,
    }
  }).filter(Boolean)
}

// Monthly lead counts for the last n months (oldest first), for sparklines and trends.
export function monthlyCounts(leads, now = Date.now(), months = 12, pickTime = (l) => l.createdAt, weight = () => 1) {
  const end = new Date(now)
  const out = []
  for (let i = months - 1; i >= 0; i--) {
    const s = new Date(end.getFullYear(), end.getMonth() - i, 1).getTime()
    const e = new Date(end.getFullYear(), end.getMonth() - i + 1, 1).getTime()
    const label = new Date(s).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
    const ls = leads.filter((l) => { const t = pickTime(l); return t != null && t >= s && t < e })
    out.push({ start: s, label, n: ls.length, value: sum(ls.map(weight)), leads: ls })
  }
  return out
}

export function sourceHeadline(rows) {
  const solid = rows.filter((r) => !r.thin && r.winRate != null)
  if (!rows.some((r) => r.leads)) return 'No leads match these filters'
  const most = [...rows].sort((a, b) => b.leads - a.leads)[0]
  if (solid.length < 2) return `${most.label} brought the most leads (${most.leads})`
  const best = [...solid].sort((a, b) => b.winRate - a.winRate)[0]
  const worst = [...solid].sort((a, b) => a.winRate - b.winRate)[0]
  return best.key === most.key
    ? `${best.label} brings the most leads and wins the most often (${Math.round(best.winRate * 100)}%)`
    : `${best.label} leads win most often (${Math.round(best.winRate * 100)}%); ${most.label} brings the most leads (${most.leads}), and ${worst.label} wins least (${Math.round(worst.winRate * 100)}%)`
}

// ---------- closures by source ----------
export function closureRows(closedLeads, createdLeads) {
  const won = closedLeads.filter((l) => l.outcome === 'won')
  const revenue = sum(won.map((l) => l.value))
  const totalLeads = createdLeads.length
  return [...SOURCES.map((s) => s.key), 'unknown'].map((key) => {
    const w = won.filter((l) => l.source === key)
    const decided = closedLeads.filter((l) => l.source === key && isClosed(l))
    const leadsN = createdLeads.filter((l) => l.source === key).length
    if (key === 'unknown' && !w.length && !leadsN) return null
    const rev = sum(w.map((l) => l.value))
    return {
      key, label: SOURCE_LABEL[key], won: w.length, revenue: rev, revenueShare: revenue ? rev / revenue : 0, leadShare: totalLeads ? leadsN / totalLeads : 0,
      winRate: decided.length ? w.length / decided.length : null, decided: decided.length, avgDeal: w.length ? Math.round(rev / w.length) : null,
      cycle: median(w.map((l) => l.cycleDays)), thin: decided.length < THIN,
    }
  }).filter(Boolean)
}

export function closureHeadline(rows) {
  const won = sum(rows.map((r) => r.won))
  if (!won) return 'No deals were won with these filters'
  const top = [...rows].sort((a, b) => b.revenue - a.revenue).slice(0, 2)
  const share = Math.round((top[0].revenueShare + (top[1]?.revenueShare || 0)) * 100)
  const leadShare = Math.round((top[0].leadShare + (top[1]?.leadShare || 0)) * 100)
  return `${top[0].label}${top[1] ? ` and ${top[1].label.toLowerCase()}` : ''} brought ${share}% of the revenue won, from ${leadShare}% of the leads`
}

// Win rate by source and domain, for the heatmap.
export function winHeat(leads) {
  const domains = [...new Set(leads.map((l) => l.domain))].filter((d) => DOMAIN_LABEL[d])
    .sort((a, b) => DOMAINS.findIndex((x) => x.key === a) - DOMAINS.findIndex((x) => x.key === b))
  return {
    domains,
    rows: SOURCES.map((s) => ({
      key: s.key, label: s.label,
      cells: domains.map((d) => { const ls = leads.filter((l) => l.source === s.key && l.domain === d); const dec = ls.filter(isClosed).length; return { domain: d, n: dec, rate: dec ? ls.filter((l) => l.outcome === 'won').length / dec : null } }),
    })),
  }
}

// ---------- leaderboard ----------
export const METRICS = [
  { key: 'revenue', label: 'Revenue won', higher: true },
  { key: 'won', label: 'Deals won', higher: true },
  { key: 'quota', label: 'Target reached', higher: true },
  { key: 'winRate', label: 'Win rate', higher: true },
  { key: 'activities', label: 'Calls, emails and meetings', higher: true },
  { key: 'response', label: 'First reply time', higher: false },
]

function repStats(leads, rep, from, to, days) {
  const created = leads.filter((l) => l.repId === rep.id && l.createdAt >= from && l.createdAt <= to)
  const closed = leads.filter((l) => l.repId === rep.id && l.closedAt != null && l.closedAt >= from && l.closedAt <= to)
  const won = closed.filter((l) => l.outcome === 'won')
  const revenue = sum(won.map((l) => l.value))
  const target = Math.round(rep.quota * (days / 91))
  return {
    revenue, won: won.length, decided: closed.filter(isClosed).length, winRate: closed.filter(isClosed).length ? won.length / closed.filter(isClosed).length : null,
    quota: target ? revenue / target : null, target, activities: sum(created.map((l) => l.calls + l.emails + l.meetings)), leads: created.length,
    response: median(created.map((l) => l.firstResponseHrs)), cycle: median(won.map((l) => l.cycleDays)),
  }
}

export function leaderboard(leads, { period = '90', metric = 'revenue', team = 'all' } = {}, now = Date.now()) {
  const days = periodDays(period)
  const from = periodStart(period, now)
  const prevFrom = from - days * DAY
  const m = METRICS.find((x) => x.key === metric)
  const rows = REPS.filter((r) => team === 'all' || r.team === team).map((rep) => {
    const cur = repStats(leads, rep, from, now, days)
    const prev = repStats(leads, rep, prevFrom, from - 1, days)
    return { rep, ...cur, value: cur[metric], prevValue: prev[metric] }
  })
  const sorted = rows.sort((a, b) => {
    if (a.value == null && b.value == null) return a.rep.name.localeCompare(b.rep.name)
    if (a.value == null) return 1
    if (b.value == null) return -1
    return m.higher ? b.value - a.value : a.value - b.value
  })
  // Equal values share a rank.
  let rank = 0; let last
  sorted.forEach((r, i) => { if (r.value !== last) { rank = i + 1; last = r.value } r.rank = r.value == null ? null : rank })
  // Previous rank, for the movement arrow.
  const prevSorted = [...sorted].filter((r) => r.prevValue != null).sort((a, b) => (m.higher ? b.prevValue - a.prevValue : a.prevValue - b.prevValue))
  sorted.forEach((r) => { const i = prevSorted.indexOf(r); r.prevRank = i >= 0 ? i + 1 : null })
  return sorted
}

// ---------- funnel and forecast ----------
export const FUNNEL = ['Leads', 'Qualified', 'Demo', 'Proposal', 'Negotiation', 'Won']
export function funnel(leads) {
  const counts = [
    leads.length,
    leads.filter((l) => l.stageReached >= 0).length,
    leads.filter((l) => l.stageReached >= 1).length,
    leads.filter((l) => l.stageReached >= 2).length,
    leads.filter((l) => l.stageReached >= 3).length,
    leads.filter((l) => l.outcome === 'won').length,
  ]
  return FUNNEL.map((label, i) => ({ label, n: counts[i], step: i && counts[i - 1] ? counts[i] / counts[i - 1] : null, overall: counts[0] ? counts[i] / counts[0] : 0 }))
}
export function biggestDrop(rows) {
  return rows.slice(1).filter((r) => r.step != null).sort((a, b) => a.step - b.step)[0] || null
}

// Probability of winning by the stage a deal is in now.
export const STAGE_PROB = { Discovery: 0.1, Demo: 0.25, Proposal: 0.5, Negotiation: 0.7 }
export const quarterOf = (ts) => { const d = new Date(ts); const q = Math.floor(d.getMonth() / 3); return { start: new Date(d.getFullYear(), q * 3, 1).getTime(), end: new Date(d.getFullYear(), q * 3 + 3, 1).getTime() - 1, label: `${['Jan to Mar', 'Apr to Jun', 'Jul to Sep', 'Oct to Dec'][q]} ${d.getFullYear()}` } }

// which: 'this' quarter or the 'next' one.
export function forecast(leads, filters, now = Date.now(), which = 'this') {
  const q = which === 'next' ? quarterOf(quarterOf(now).end + DAY) : quarterOf(now)
  const reps = REPS.filter((r) => (filters.team === 'all' || r.team === filters.team) && (filters.rep === 'all' || r.id === filters.rep))
  const target = sum(reps.map((r) => r.quota))
  const scoped = leads.filter((l) => (filters.source === 'all' || l.source === filters.source) && (filters.domain === 'all' || l.domain === filters.domain) && (filters.size === 'all' || l.size === filters.size) && reps.some((r) => r.id === l.repId))
  const won = sum(scoped.filter((l) => l.outcome === 'won' && l.closedAt >= q.start && l.closedAt <= now).map((l) => l.value))
  // This quarter takes every open deal expected by its end (late ones included); next quarter only its own.
  const open = scoped.filter((l) => l.outcome === 'open' && l.expectedClose != null && l.expectedClose <= q.end && (which === 'this' || l.expectedClose >= q.start))
  const byStage = CYCLE_STAGES.map((s, i) => {
    const ls = open.filter((l) => l.stageReached === i)
    return { stage: s, n: ls.length, value: sum(ls.map((l) => l.value)), weighted: Math.round(sum(ls.map((l) => l.value)) * STAGE_PROB[s]) }
  })
  const commit = sum(byStage.filter((s) => s.stage === 'Negotiation').map((s) => s.value))
  const weighted = sum(byStage.map((s) => s.weighted))
  // Sales velocity: open deals × win rate × average deal size ÷ median cycle (₹ a day).
  const decided = scoped.filter((l) => isClosed(l) && l.closedAt >= now - 365 * DAY)
  const wr = decided.length ? decided.filter((l) => l.outcome === 'won').length / decided.length : 0
  const wonYear = decided.filter((l) => l.outcome === 'won')
  const avgDeal = wonYear.length ? sum(wonYear.map((l) => l.value)) / wonYear.length : 0
  const cycle = median(wonYear.map((l) => l.cycleDays)) || 1
  const openAll = scoped.filter((l) => l.outcome === 'open').length
  return {
    quarter: q, target, won, commit, weighted, likely: won + weighted, best: won + sum(byStage.map((s) => s.value)), byStage, openInQuarter: open.length,
    velocity: { openDeals: openAll, winRate: wr, avgDeal: Math.round(avgDeal), cycle, perDay: Math.round((openAll * wr * avgDeal) / cycle) },
    gap: target - (won + weighted), daysLeft: Math.max(0, Math.ceil((q.end - Math.max(now, q.start)) / DAY)), which,
  }
}

// ---------- win and loss ----------
export function lossReasons(closedLeads) {
  const lost = closedLeads.filter((l) => l.outcome === 'lost')
  return LOSS_REASONS.map((reason) => {
    const ls = lost.filter((l) => l.lossReason === reason)
    return { reason, n: ls.length, share: lost.length ? ls.length / lost.length : 0, value: sum(ls.map((l) => l.value)), stage: ls.length ? CYCLE_STAGES[Math.round(median(ls.map((l) => l.stageReached)))] : null }
  }).sort((a, b) => b.n - a.n)
}
export function lostAtStage(closedLeads) {
  const lost = closedLeads.filter((l) => l.outcome === 'lost')
  return CYCLE_STAGES.map((s, i) => ({ stage: s, n: lost.filter((l) => l.stageReached === i).length }))
}
export function quarterlyWinRate(leads, now = Date.now(), quarters = 6) {
  const out = []
  let q = quarterOf(now)
  for (let i = 0; i < quarters; i++) {
    const ls = leads.filter((l) => l.closedAt != null && l.closedAt >= q.start && l.closedAt <= q.end)
    const dec = ls.filter(isClosed)
    out.unshift({ label: q.label, start: q.start, decided: dec.length, won: dec.filter((l) => l.outcome === 'won').length, rate: dec.length ? dec.filter((l) => l.outcome === 'won').length / dec.length : null, partial: i === 0 })
    q = quarterOf(q.start - DAY)
  }
  return out
}

// ---------- sales cost (private) ----------
// Scope: manufacturing companies that are medium enterprises. Cost = fixed monthly CTC for the period plus
// incentives on revenue won. Shows how much salary it takes to close business in that segment.
export const COST_SCOPE = 'Manufacturing companies that are medium enterprises (turnover over ₹100 Cr and up to ₹500 Cr)'
export function salesCost(leads, period = '365', now = Date.now()) {
  const from = periodStart(period, now)
  const months = periodDays(period) / 30.4
  const scope = leads.filter((l) => l.domain === 'mfg' && l.size === 'medium')
  const reps = REPS.filter((r) => scope.some((l) => l.repId === r.id))
  const rows = reps.map((rep) => {
    const won = scope.filter((l) => l.repId === rep.id && l.outcome === 'won' && l.closedAt >= from && l.closedAt <= now)
    const all = leads.filter((l) => l.repId === rep.id && l.outcome === 'won' && l.closedAt >= from && l.closedAt <= now)
    const revenue = sum(won.map((l) => l.value))
    // Salary is shared across segments by the rep's revenue mix; the desk sells only to this segment.
    const share = rep.mfg ? 1 : (sum(all.map((l) => l.value)) ? revenue / sum(all.map((l) => l.value)) : 0)
    const fixed = Math.round(rep.monthly * months * share)
    const incentives = Math.round(revenue * rep.incentive)
    const cost = fixed + incentives
    return { rep, share, fixed, incentives, cost, won: won.length, revenue, perClosure: won.length ? Math.round(cost / won.length) : null, ratio: revenue ? cost / revenue : null }
  }).filter((r) => r.share > 0 || r.won).sort((a, b) => (a.ratio ?? 9) - (b.ratio ?? 9))
  const cost = sum(rows.map((r) => r.cost))
  const revenue = sum(rows.map((r) => r.revenue))
  const won = sum(rows.map((r) => r.won))
  return { rows, cost, revenue, won, ratio: revenue ? cost / revenue : null, perClosure: won ? Math.round(cost / won) : null, perRupee: cost ? revenue / cost : null, medianRatio: median(rows.map((r) => r.ratio)) }
}

export function quarterlyCost(leads, now = Date.now(), quarters = 4) {
  const out = []
  let q = quarterOf(now)
  for (let i = 0; i < quarters; i++) {
    const scope = leads.filter((l) => l.domain === 'mfg' && l.size === 'medium' && l.outcome === 'won' && l.closedAt >= q.start && l.closedAt <= Math.min(q.end, now))
    const days = (Math.min(q.end, now) - q.start) / DAY
    const desk = REPS.filter((r) => r.mfg)
    const deskRevenue = sum(scope.filter((l) => REP[l.repId]?.mfg).map((l) => l.value))
    const cost = sum(desk.map((r) => r.monthly * (days / 30.4))) + sum(scope.filter((l) => REP[l.repId]?.mfg).map((l) => l.value * REP[l.repId].incentive))
    out.unshift({ label: q.label, cost: Math.round(cost), revenue: deskRevenue, won: scope.filter((l) => REP[l.repId]?.mfg).length, ratio: deskRevenue ? cost / deskRevenue : null, partial: i === 0 })
    q = quarterOf(q.start - DAY)
  }
  return out
}

// ---------- access to private reports ----------
export const PRIVATE_REPORTS = { salesCost: { label: 'Sales cost to closures', approver: 'Finance and HR (Neha Kapoor, HR business partner)' } }
export const ACCESS_DAYS = [1, 7]

export function accessOf(state, report, now = Date.now()) {
  const a = state.reportAccess?.[report]
  if (!a) return { status: 'none' }
  if (a.status === 'granted' && a.expiresAt <= now) return { ...a, status: 'expired' }
  return a
}

export const REPORT_ACTIONS = ['requestReportAccess', 'decideReportAccess', 'endReportAccess', 'logReportView']
export function reduceReports(state, action, now, { uid, actor, log, notify }) {
  if (!REPORT_ACTIONS.includes(action.type)) return null
  const all = state.reportAccess || {}
  const cur = all[action.report] || {}
  const meta = PRIVATE_REPORTS[action.report]
  if (!meta) return state
  const put = (next, extra = {}) => ({ ...state, reportAccess: { ...all, [action.report]: next }, ...extra })
  switch (action.type) {
    case 'requestReportAccess': {
      const reason = String(action.reason || '').trim()
      if (reason.length < 15 || cur.status === 'requested') return state
      return put({ status: 'requested', reason, days: action.days || 1, requestedBy: actor, requestedAt: now, id: uid('acc_req') }, {
        activity: [log(`asked ${meta.approver} for access to the ${meta.label} report (${action.days || 1} day${(action.days || 1) === 1 ? '' : 's'}): "${reason}"`), ...state.activity],
        notifications: [notify({ text: `Access to "${meta.label}" requested. ${meta.approver} will review it.`, link: '#/dashboards/sales-cost' }), ...state.notifications],
      })
    }
    case 'decideReportAccess': {
      if (cur.status !== 'requested') return state
      const by = action.by || meta.approver
      const next = action.approve
        ? { ...cur, status: 'granted', decidedBy: by, decidedAt: now, expiresAt: now + cur.days * DAY }
        : { ...cur, status: 'declined', decidedBy: by, decidedAt: now, note: action.note || '' }
      return put(next, {
        activity: [log(`${action.approve ? 'granted' : 'declined'} access to the ${meta.label} report for ${cur.requestedBy}`, by), ...state.activity],
        notifications: [notify({ text: action.approve ? `Access to "${meta.label}" granted until ${new Date(next.expiresAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.` : `Access to "${meta.label}" was declined.`, link: '#/dashboards/sales-cost' }), ...state.notifications],
      })
    }
    case 'endReportAccess':
      if (cur.status !== 'granted' && cur.status !== 'declined') return state
      return put({ status: 'none' }, { activity: [log(`ended access to the ${meta.label} report`), ...state.activity] })
    case 'logReportView': {
      if (accessOf(state, action.report, now).status !== 'granted') return state
      const views = [...(cur.views || []), { at: now, by: actor }].slice(-50)
      return put({ ...cur, views }, { activity: [log(`viewed the ${meta.label} report`), ...state.activity] })
    }
    default:
      return null
  }
}

// ---------- CSV ----------
export function toCSV(rows) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  return rows.map((r) => r.map(esc).join(',')).join('\n')
}
