import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { DOMAINS, allDeals, cycleStats, domainOf, estimateClose, filterDeals, headlineOf, openDealsCheck, quantile, sampleDeals } from './cycles.js'

const NOW = Date.UTC(2026, 11, 26, 6)

test('sample history is stable and covers every domain', () => {
  const a = sampleDeals(NOW), b = sampleDeals(NOW)
  assert.deepEqual(a, b)
  for (const d of DOMAINS) assert.ok(a.filter((x) => x.domain === d.key).length >= 30, d.key)
  assert.ok(a.every((x) => x.total === x.stageDays.reduce((s, n) => s + n, 0)))
  assert.ok(a.filter((x) => x.outcome === 'lost').every((x) => x.stageDays.length >= 2 && x.stageDays.length <= 4))
})

test('domains differ: pharma and banking are slowest, automotive and fintech fastest', () => {
  const rows = cycleStats(allDeals(seedState(), NOW)).sort((x, y) => x.median - y.median)
  assert.deepEqual(rows.slice(0, 2).map((r) => r.key).sort(), ['auto', 'fintech'])
  assert.deepEqual(rows.slice(-2).map((r) => r.key).sort(), ['bfsi', 'pharma'])
  for (const r of rows) assert.ok(r.p25 <= r.median && r.median <= r.p75, r.key)
  assert.match(headlineOf(rows), /deals take longest: \d+ days median, [\d.]+× /)
})

test('bigger deals take longer within a domain', () => {
  const r = cycleStats(allDeals(seedState(), NOW)).find((x) => x.key === 'mfg')
  const mid = r.bySize.find((b) => b.key === 'mid').median, large = r.bySize.find((b) => b.key === 'large').median
  assert.ok(large > mid)
})

test('industry tags map to domains', () => {
  assert.equal(domainOf({ industry: ['Financial Technology', 'Lending'] }), 'fintech')
  assert.equal(domainOf({ industry: ['Automotive', 'Dealership'] }), 'auto')
  assert.equal(domainOf({ name: 'Pragati Pharma', industry: [] }), 'pharma')
  assert.equal(domainOf({ industry: ['Building Materials', 'Retail'] }), 'mfg')
  assert.equal(domainOf({ industry: ['IT Services'] }), 'it')
  assert.equal(domainOf({ industry: ['Banking'] }), 'bfsi')
  assert.equal(domainOf({ name: 'Acme', industry: [] }), null)
})

test('estimate moves later with an earlier stage and flags a stalled stage', () => {
  const deals = allDeals(seedState(), NOW)
  const early = estimateClose(deals, { domain: 'pharma', stage: 'Discovery', daysInStage: 0, now: NOW })
  const late = estimateClose(deals, { domain: 'pharma', stage: 'Negotiation', daysInStage: 0, now: NOW })
  assert.ok(early.p50 > late.p50)
  assert.ok(early.p25 <= early.p50 && early.p50 <= early.p75)
  const stuck = estimateClose(deals, { domain: 'auto', stage: 'Demo', daysInStage: 200, now: NOW })
  assert.equal(stuck.overStage, true)
  assert.equal(estimateClose(deals, { domain: 'nope', now: NOW }), null)
})

test('filters, open deals and a live won deal joining the history', () => {
  const s0 = seedState()
  const deals = allDeals(s0, NOW)
  assert.ok(filterDeals(deals, { band: 'large', now: NOW }).every((d) => d.value >= 2500000))
  assert.ok(filterDeals(deals, { months: 6, now: NOW }).length < deals.length)
  const open = openDealsCheck(s0, deals, NOW)
  assert.deepEqual(open.map((o) => o.accountId).sort(), ['acc_kaveri', 'acc_nimbus', 'acc_sgm'])
  assert.ok(open.every((o) => ['ok', 'long', 'stuck', 'unknown'].includes(o.status)))
  const before = allDeals(s0, NOW).filter((d) => !d.sample).length
  const s1 = reduce(s0, { type: 'updateRecord', kind: 'opportunity', id: 'opp_kaveri', patch: { stage: 'Won' }, logText: 'moved "x" to Won' })
  assert.equal(allDeals(s1, NOW).filter((d) => !d.sample).length, before + 1)
  assert.equal(quantile([], 0.5), 0)
})
