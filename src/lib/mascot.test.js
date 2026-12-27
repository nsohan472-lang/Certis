import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { winsBetween } from './mascot.js'
import { prepPlan } from './learn.js'

const NOW = Date.UTC(2026, 11, 26, 6)
const seeded = () => ({ ...seedState(NOW), user: { name: 'Asha Rao', email: 'asha.rao@example.in' } })
const act = (s, a) => reduce(s, a, NOW)

test('Certis celebrates a deal moving to Won, once, and not other stage moves', () => {
  const s0 = seeded()
  const demo = act(s0, { type: 'updateRecord', kind: 'opportunity', id: 'opp_kaveri', patch: { stage: 'Negotiation' } })
  assert.deepEqual(winsBetween(s0, demo), [])
  const won = act(demo, { type: 'updateRecord', kind: 'opportunity', id: 'opp_kaveri', patch: { stage: 'Won' } })
  const w = winsBetween(demo, won)
  assert.equal(w.length, 1); assert.equal(w[0].kind, 'won'); assert.equal(w[0].key, 'won:opp_kaveri')
  assert.match(w[0].body, /Kaveri Agro Foods/)
  const edit = act(won, { type: 'updateRecord', kind: 'opportunity', id: 'opp_kaveri', patch: { value: 300000 } })
  assert.deepEqual(winsBetween(won, edit), [], 'editing a won deal is not a new win')
  const lost = act(demo, { type: 'updateRecord', kind: 'opportunity', id: 'opp_kaveri', patch: { stage: 'Lost' } })
  assert.deepEqual(winsBetween(demo, lost), [])
})

test('a passed readiness check and a confirmed team are wins; a failed check, sign-in and reset are not', () => {
  let s = seeded()
  const p0 = prepPlan(s, 'acc_kaveri', NOW)
  const fail = act(s, { type: 'learnReady', accountId: 'acc_kaveri', score: 0, total: p0.check.length })
  assert.deepEqual(winsBetween(s, fail), [])
  const pass = act(s, { type: 'learnReady', accountId: 'acc_kaveri', score: p0.check.length, total: p0.check.length })
  assert.deepEqual(winsBetween(s, pass).map((w) => w.kind), ['ready'])
  const req = act(s, { type: 'setProjectStatus', id: 'prj_sgm', status: 'requested' })
  const conf = act(req, { type: 'setProjectStatus', id: 'prj_sgm', status: 'confirmed' })
  assert.deepEqual(winsBetween(req, conf).map((w) => w.key), ['team:prj_sgm'])
  assert.deepEqual(winsBetween({ ...s, user: null }, s), [], 'signing in is not a win')
  assert.deepEqual(winsBetween(conf, act(conf, { type: 'reset' })), [], 'resetting demo data is not a win')
})
