import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import {
  DEFAULT_FILTERS, REPS, accessOf, allLeads, closureRows, filterLeads, forecast, funnel, leaderboard, lossReasons, sampleLeads, salesCost, sourceRows, toCSV, winRate,
} from './reports.js'

const NOW = new Date(2026, 11, 28, 10).getTime()
const DAY = 24 * 3600 * 1000
const seeded = () => ({ ...seedState(NOW), user: { name: 'Asha Rao', email: 'asha.rao@example.in' } })
const act = (s, a, at = NOW) => reduce(s, a, at)

test('sample leads are fixed, synthetic, and never in the future', () => {
  const a = sampleLeads(NOW); const b = sampleLeads(NOW)
  assert.equal(a.length, b.length)
  assert.deepEqual(a.slice(0, 5), b.slice(0, 5))
  assert.ok(a.length > 1000)
  assert.ok(a.every((l) => l.createdAt <= NOW && (l.closedAt == null || l.closedAt <= NOW)))
  assert.ok(a.every((l) => l.sample && REPS.some((r) => r.id === l.repId)))
})

test('deals in Certis join with their contact channel as the source', () => {
  const s = seeded()
  const live = allLeads(s, NOW).filter((l) => !l.sample)
  assert.equal(live.length, s.opportunities.length)
  assert.equal(live.find((l) => l.oppId === 'opp_sgm_dms').source, 'referral') // Ravi came by referral
  assert.equal(live.find((l) => l.oppId === 'opp_coastal').source, 'cold') // Fatima: outbound
  // Marking a deal Won shows up in closures.
  const s2 = act(s, { type: 'updateRecord', kind: 'opportunity', id: 'opp_kaveri', patch: { stage: 'Won', lastInteraction: NOW } })
  const won = filterLeads(allLeads(s2, NOW), { ...DEFAULT_FILTERS, period: '30' }, NOW, 'closed').filter((l) => l.oppId === 'opp_kaveri')
  assert.equal(won[0].outcome, 'won')
})

test('source rows add up and filters narrow them', () => {
  const leads = allLeads(seeded(), NOW)
  const f = DEFAULT_FILTERS
  const created = filterLeads(leads, f, NOW)
  const rows = sourceRows(created, f, NOW)
  assert.equal(rows.reduce((a, r) => a + r.leads, 0), created.length)
  assert.equal(rows.reduce((a, r) => a + r.won, 0), created.filter((l) => l.outcome === 'won').length)
  for (const r of rows) assert.equal(r.won + r.open + r.lost, r.leads)
  const mfg = filterLeads(leads, { ...f, domain: 'mfg', size: 'medium' }, NOW)
  assert.ok(mfg.length > 0 && mfg.length < created.length && mfg.every((l) => l.domain === 'mfg' && l.size === 'medium'))
  const shorter = filterLeads(leads, { ...f, period: '30' }, NOW)
  assert.ok(shorter.every((l) => l.createdAt >= NOW - 30 * DAY))
  // Referral wins more often than cold calls in the sample.
  const by = Object.fromEntries(rows.map((r) => [r.key, r]))
  assert.ok(by.referral.winRate > by.cold.winRate)
})

test('closures: revenue shares sum to 1; win rate is won out of won or lost', () => {
  const leads = allLeads(seeded(), NOW)
  const closed = filterLeads(leads, DEFAULT_FILTERS, NOW, 'closed')
  const rows = closureRows(closed, filterLeads(leads, DEFAULT_FILTERS, NOW))
  assert.ok(Math.abs(rows.reduce((a, r) => a + r.revenueShare, 0) - 1) < 1e-9)
  const w = closed.filter((l) => l.outcome === 'won').length
  const d = closed.filter((l) => l.outcome === 'won' || l.outcome === 'lost').length
  assert.equal(winRate(closed), w / d)
  assert.ok(lossReasons(closed).reduce((a, r) => a + r.n, 0) === closed.filter((l) => l.outcome === 'lost').length)
})

test('leaderboard ranks every rep, shares ranks on ties, and lower is better for reply time', () => {
  const leads = allLeads(seeded(), NOW)
  const rev = leaderboard(leads, { period: '365', metric: 'revenue' }, NOW)
  assert.equal(rev.length, REPS.length)
  for (let i = 1; i < rev.length; i++) assert.ok(rev[i - 1].value >= rev[i].value)
  const resp = leaderboard(leads, { period: '365', metric: 'response' }, NOW).filter((r) => r.value != null)
  for (let i = 1; i < resp.length; i++) assert.ok(resp[i - 1].value <= resp[i].value)
  const west = leaderboard(leads, { period: '90', metric: 'won', team: 'West' }, NOW)
  assert.ok(west.every((r) => r.rep.team === 'West') && west.some((r) => r.rep.you))
  const tied = leaderboard([], { period: '90', metric: 'won' }, NOW)
  assert.ok(tied.every((r) => r.rank === 1), 'everyone on 0 shares rank 1')
})

test('funnel only narrows; forecast adds up', () => {
  const leads = allLeads(seeded(), NOW)
  const rows = funnel(filterLeads(leads, DEFAULT_FILTERS, NOW))
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].n <= rows[i - 1].n)
  const fc = forecast(leads, DEFAULT_FILTERS, NOW, 'next')
  assert.equal(fc.won, 0)
  assert.equal(fc.likely, fc.won + fc.weighted)
  assert.ok(fc.best >= fc.likely && fc.target > 0)
  assert.ok(fc.velocity.perDay > 0)
})

test('sales cost: medium manufacturing only; cost = fixed + incentives', () => {
  const leads = allLeads(seeded(), NOW)
  const sc = salesCost(leads, '365', NOW)
  assert.ok(sc.rows.length >= 4 && sc.won > 0)
  for (const r of sc.rows) assert.equal(r.cost, r.fixed + r.incentives)
  assert.equal(sc.cost, sc.rows.reduce((a, r) => a + r.cost, 0))
  assert.ok(sc.ratio > 0 && sc.ratio < 1)
  assert.ok(sc.rows.filter((r) => r.rep.mfg).every((r) => r.share === 1))
})

test('private report: request, approve for a limited time, views logged, expiry, end', () => {
  let s = seeded()
  assert.equal(accessOf(s, 'salesCost', NOW).status, 'none')
  assert.equal(act(s, { type: 'requestReportAccess', report: 'salesCost', reason: 'too short', days: 1 }), s, 'needs a real reason')
  s = act(s, { type: 'requestReportAccess', report: 'salesCost', reason: 'Quarterly review of the incentive plan', days: 1 })
  assert.equal(accessOf(s, 'salesCost', NOW).status, 'requested')
  assert.match(s.notifications[0].text, /requested/)
  assert.equal(act(s, { type: 'logReportView', report: 'salesCost' }), s, 'no view logged before approval')
  s = act(s, { type: 'decideReportAccess', report: 'salesCost', approve: true })
  assert.equal(accessOf(s, 'salesCost', NOW).status, 'granted')
  s = act(s, { type: 'logReportView', report: 'salesCost' })
  assert.match(s.activity[0].text, /viewed the Sales cost to closures report/)
  assert.equal(accessOf(s, 'salesCost', NOW + 2 * DAY).status, 'expired')
  s = act(s, { type: 'endReportAccess', report: 'salesCost' })
  assert.equal(accessOf(s, 'salesCost', NOW).status, 'none')
  // Declined requests can be made again.
  s = act(s, { type: 'requestReportAccess', report: 'salesCost', reason: 'Quarterly review of the incentive plan', days: 7 })
  s = act(s, { type: 'decideReportAccess', report: 'salesCost', approve: false })
  assert.equal(accessOf(s, 'salesCost', NOW).status, 'declined')
})

test('CSV escapes commas and quotes', () => {
  assert.equal(toCSV([['a', 'b,c'], ['say "hi"', 3]]), 'a,"b,c"\n"say ""hi""",3')
})
