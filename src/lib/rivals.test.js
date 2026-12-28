import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { EDGE_CASES, RIVALS, counterDraft, dealPlaybook, liveLossRows, liveLosses, openPlaybooks, pendingCounter, rivalDeals, rivalHeadline, rivalOfReason, rivalSummary } from './rivals.js'

const NOW = Date.UTC(2026, 11, 26, 6)

test('tagged history is stable; every lost deal has a rival type and a stage', () => {
  const a = rivalDeals(NOW), b = rivalDeals(NOW)
  assert.deepEqual(a, b)
  for (const d of a.filter((x) => x.outcome === 'lost')) { assert.ok(d.rival, d.id); assert.ok(d.lostStage, d.id) }
  for (const d of a) for (let i = 1; i < d.moves.length; i++) assert.ok(d.moves[i].day >= 1)
})

test('rival summary adds up and the headline names the top rival', () => {
  const deals = rivalDeals(NOW)
  const rows = rivalSummary(deals)
  assert.equal(rows.length, RIVALS.length)
  assert.equal(rows.reduce((n, r) => n + r.beatUs, 0), deals.filter((d) => d.outcome === 'lost').length)
  assert.ok(Math.abs(rows.reduce((n, r) => n + r.shareOfLosses, 0) - 1) < 1e-9)
  assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].beatUs >= r.beatUs))
  assert.match(rivalHeadline(rows), new RegExp(`^${rows[0].label} took \\d+% of the deals we lost, mostly at \\w+`))
  // Banking and pharma losses go mostly to the global and Big Four firms; automotive mostly to cheaper rivals.
  const global = ['deloitte', 'accenture', 'ey']
  assert.ok(global.includes(rivalSummary(deals, 'bfsi')[0].key))
  assert.ok(global.includes(rivalSummary(deals, 'pharma')[0].key))
  assert.ok(!global.includes(rivalSummary(deals, 'auto')[0].key))
})

test('a deal playbook: similar deals, likely rival, moves in order, warning signs read from the story', () => {
  const pb = dealPlaybook(seedState(), 'acc_sgm', NOW)
  assert.equal(pb.domain, 'auto'); assert.ok(pb.open)
  assert.equal(pb.won + pb.lost, pb.similar)
  assert.equal(pb.likely.key, pb.lostTo[0].key)
  assert.ok(pb.replay.every((m, i) => i === 0 || m.day >= pb.replay[i - 1].day))
  const seen = Object.fromEntries(pb.edges.map((e) => [e.key, e.seen]))
  assert.equal(seen.silent, true)   // the story has gaps of 11 and 13 days
  assert.equal(seen.single, true)   // only Ravi on their side
  assert.equal(seen.retender, false)
  assert.equal(pb.edges.length, EDGE_CASES.length)
  assert.ok(pb.edges.every((e) => e.share >= 0 && e.share <= 1 && e.lossRate >= 0 && e.lossRate <= 1))
  assert.equal(dealPlaybook(seedState(), 'acc_deccan', NOW).open, false)
  assert.equal(dealPlaybook(seedState(), 'nope', NOW), null)
})

test('open playbooks, live losses and reasons', () => {
  const s = seedState()
  assert.deepEqual(openPlaybooks(s, NOW).map((p) => p.account.id).sort(), ['acc_kaveri', 'acc_nimbus', 'acc_sgm'])
  assert.deepEqual(liveLosses(s, NOW).map((l) => [l.accountId, l.rival]), [['acc_deccan', 'tcs']])
  assert.equal(rivalOfReason('They chose a cheaper vendor'), 'tcs')
  assert.equal(rivalOfReason('Our ERP vendor bundled it'), 'accenture')
  assert.equal(rivalOfReason('Went with EY after a compliance review'), 'ey')
  assert.equal(rivalOfReason('Signed with Infosys'), 'infosys')
  assert.ok(RIVALS.every((R) => R.label && R.kind && R.color && R.how.length === 4))
  assert.equal(rivalOfReason('Not now, maybe next year'), 'none')
  assert.equal(rivalOfReason('Unknown'), null)
  const s2 = reduce(s, { type: 'updateRecord', kind: 'opportunity', id: 'opp_kaveri', patch: { stage: 'Lost' }, logText: 'moved "x" to Lost' })
  assert.equal(openPlaybooks(s2, NOW).length, 2)
  assert.equal(liveLosses(s2, NOW).find((l) => l.accountId === 'acc_kaveri').rival, null)
})

test('a counter-move only drafts, for the main contact, and needs an email', () => {
  const s = seedState()
  const pb = dealPlaybook(s, 'acc_sgm', NOW)
  const d = counterDraft(s, pb, EDGE_CASES.find((e) => e.key === 'silent'))
  assert.equal(d.contactId, pb.opp.contactId); assert.equal(d.channel, 'email'); assert.ok(d.body.includes('Hi Ravi'))
  const s2 = reduce(s, { type: 'queueDrafts', drafts: [d] })
  assert.equal(s2.outbox[0].status, 'pending')
  assert.equal(s2.interactions.length, s.interactions.length) // nothing sent
  const noMail = { ...s, contacts: s.contacts.map((c) => (c.id === pb.opp.contactId ? { ...c, email: '' } : c)) }
  assert.equal(counterDraft(noMail, pb, EDGE_CASES[0]), null)
})

test('financial-year freeze: "Showing now" needs a sign in the story; a Jan to Mar forecast only means "Watch"', () => {
  const s = seedState()
  for (const p of openPlaybooks(s, NOW)) {
    const fy = p.edges.find((e) => e.key === 'fy')
    const m = p.est ? new Date(p.est.likely).getMonth() : -1
    assert.equal(fy.seen, false, `${p.account.id}: no FY words in the story`)
    assert.equal(!!fy.watchWhy, m >= 0 && m <= 2, p.account.id)
  }
  const said = reduce(s, { type: 'createRecord', kind: 'note', record: { title: 'Call', accountId: 'acc_sgm', body: 'Ravi said let us revisit after March, budget freeze.' } }, NOW - 3600 * 1000)
  const fy = dealPlaybook(said, 'acc_sgm', NOW).edges.find((e) => e.key === 'fy')
  assert.equal(fy.seen, true); assert.equal(fy.watchWhy, null)
})

test('deals lost in Certis count in the rival shares', () => {
  const s = seedState()
  const live = liveLossRows(s, NOW)
  assert.deepEqual(live.map((d) => [d.accountId, d.rival, d.outcome]), [['acc_deccan', 'tcs', 'lost']])
  assert.ok(['Discovery', 'Demo', 'Proposal', 'Negotiation'].includes(live[0].lostStage))
  const deals = rivalDeals(NOW)
  const before = rivalSummary(deals).find((r) => r.key === 'tcs')
  const after = rivalSummary([...deals, ...live]).find((r) => r.key === 'tcs')
  assert.equal(after.beatUs, before.beatUs + 1); assert.equal(after.live, 1)
  assert.equal(after.closeAfterEntry > 0 && Number.isFinite(after.closeAfterEntry), true)
  assert.equal(Number.isFinite(after.medianGap), true)
})

test('a counter-move draft is tagged by deal and edge case, so it can be found and not queued twice', () => {
  const s = seedState()
  const pb = dealPlaybook(s, 'acc_sgm', NOW)
  const d = counterDraft(s, pb, EDGE_CASES.find((e) => e.key === 'silent'))
  assert.equal(d.source, 'rival:acc_sgm:silent')
  assert.equal(pendingCounter(s, 'acc_sgm', 'silent'), null)
  const s2 = reduce(s, { type: 'queueDrafts', drafts: [d] })
  assert.ok(pendingCounter(s2, 'acc_sgm', 'silent'))
  assert.equal(pendingCounter(s2, 'acc_sgm', 'single'), null)
  const s3 = reduce(s2, { type: 'discardDraft', id: s2.outbox[0].id })
  assert.equal(pendingCounter(s3, 'acc_sgm', 'silent'), null, 'a discarded draft can be drafted again')
})
