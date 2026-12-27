import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { COLLECTIONS, articles, grade, prepList, prepPlan, searchArticles } from './learn.js'
import { cycleStats, allDeals } from './cycles.js'

const NOW = Date.UTC(2026, 11, 26, 6)
const seeded = () => ({ ...seedState(NOW), user: { name: 'Asha Rao', email: 'asha.rao@example.in' } })

test('every article is well formed and every quiz answer points at a real option', () => {
  const list = articles(seeded(), NOW)
  const ids = new Set()
  for (const a of list) {
    assert.ok(!ids.has(a.id), `duplicate ${a.id}`); ids.add(a.id)
    assert.ok(COLLECTIONS.some((c) => c.key === a.collection), a.id)
    assert.ok(a.title && a.summary && a.minutes > 0 && a.sections.length, a.id)
    assert.ok(a.quiz.length >= 2, a.id)
    for (const q of a.quiz) {
      assert.ok(q.answer >= 0 && q.answer < q.options.length, `${a.id}: ${q.q}`)
      assert.equal(new Set(q.options).size, q.options.length, `${a.id}: duplicate options in "${q.q}"`)
      assert.ok(q.why, `${a.id}: missing explanation`)
    }
  }
  for (const c of COLLECTIONS) assert.ok(list.some((a) => a.collection === c.key), `empty collection ${c.key}`)
})

test('industry primers use the same numbers as Sales cycles', () => {
  const st = seeded()
  const rows = cycleStats(allDeals(st, NOW))
  const list = articles(st, NOW)
  for (const r of rows) {
    const a = list.find((x) => x.id === `domain-${r.key}`)
    assert.ok(a, r.key)
    assert.match(a.summary, new RegExp(`about ${r.median} days`))
    assert.equal(a.quiz[1].options[a.quiz[1].answer], r.longest)
  }
})

test('grade: pass at 80%, results per question', () => {
  const qs = [{ answer: 0 }, { answer: 1 }, { answer: 2 }, { answer: 3 }, { answer: 0 }]
  assert.equal(grade(qs, [0, 1, 2, 3, 0]).passed, true)
  assert.equal(grade(qs, [0, 1, 2, 3, 1]).passed, true)
  const g = grade(qs, [0, 1, 2, 0, 1])
  assert.equal(g.score, 3); assert.equal(g.passed, false); assert.equal(g.results[3].correct, false)
  assert.equal(grade([], []).passed, false)
})

test('search matches titles and body text, case-insensitively', () => {
  const list = articles(seeded(), NOW)
  assert.ok(searchArticles(list, 'PILOT').some((a) => a.id === 'stage-demo'))
  assert.equal(searchArticles(list, '   ').length, list.length)
  assert.equal(searchArticles(list, 'zzzz-nothing').length, 0)
})

test('prep plan: open deals only, stage + next stage + domain + rival, with a readiness check', () => {
  const st = seeded()
  const plans = prepList(st, NOW)
  assert.ok(plans.length >= 3)
  for (const p of plans) assert.ok(['Discovery', 'Demo', 'Proposal', 'Negotiation'].includes(p.stage))
  assert.equal(prepPlan(st, 'acc_orbit', NOW), null, 'won deal has no prep')
  assert.equal(prepPlan(st, 'nope', NOW), null)
  const k = prepPlan(st, 'acc_kaveri', NOW)
  const ids = k.path.map((s) => s.article.id)
  assert.equal(ids[0], 'certis-basics')
  assert.ok(ids.includes('stage-proposal') && ids.includes('stage-negotiation'), ids.join())
  assert.ok(ids.includes('domain-fmcg'), ids.join())
  assert.ok(ids.some((x) => x.startsWith('rival-')), ids.join())
  assert.equal(k.check.length, k.path.length)
  assert.equal(k.status, 'todo')
  assert.ok(k.meeting && k.meeting.id === 'mtg_today')
  assert.equal(k.minutesLeft, k.path.reduce((a, s) => a + s.article.minutes, 0))
})

test('reading and the readiness check move a deal from "train first" to "ready", and log it', () => {
  let st = seeded()
  const p0 = prepPlan(st, 'acc_kaveri', NOW)
  st = reduce(st, { type: 'learnRead', id: p0.path[0].article.id }, NOW)
  assert.equal(prepPlan(st, 'acc_kaveri', NOW).status, 'progress')
  for (const s of p0.path) st = reduce(st, { type: 'learnRead', id: s.article.id }, NOW)
  st = reduce(st, { type: 'learnReady', accountId: 'acc_kaveri', score: 2, total: p0.check.length }, NOW)
  assert.equal(prepPlan(st, 'acc_kaveri', NOW).status, 'progress', 'a failed check is not ready')
  st = reduce(st, { type: 'learnReady', accountId: 'acc_kaveri', score: p0.check.length, total: p0.check.length }, NOW)
  const p = prepPlan(st, 'acc_kaveri', NOW)
  assert.equal(p.status, 'ready'); assert.equal(p.left, 0); assert.equal(p.minutesLeft, 0)
  assert.match(st.activity[0].text, /passed the call readiness check/)
  assert.equal(st.activity[0].accountId, 'acc_kaveri')
  // A full-marks article quiz also counts as read; a partial one does not.
  let s2 = reduce(seeded(), { type: 'learnQuiz', id: 'stage-demo', score: 1, total: 2 }, NOW)
  assert.ok(!s2.learning.read['stage-demo'])
  s2 = reduce(s2, { type: 'learnQuiz', id: 'stage-demo', score: 2, total: 2 }, NOW)
  assert.ok(s2.learning.read['stage-demo'])
  // Saved state from before the knowledge base existed still works.
  const old = { ...seeded() }; delete old.learning
  assert.equal(prepPlan(old, 'acc_kaveri', NOW).status, 'todo')
  assert.ok(reduce(old, { type: 'learnRead', id: 'objections' }, NOW).learning.read.objections)
})
