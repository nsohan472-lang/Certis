import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { winsBetween } from './mascot.js'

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

test('a confirmed team is a win; a requested team, sign-in and reset are not', () => {
  const s = seeded()
  const req = act(s, { type: 'setProjectStatus', id: 'prj_sgm', status: 'requested' })
  assert.deepEqual(winsBetween(s, req), [])
  const conf = act(req, { type: 'setProjectStatus', id: 'prj_sgm', status: 'confirmed' })
  assert.deepEqual(winsBetween(req, conf).map((w) => w.key), ['team:prj_sgm'])
  assert.deepEqual(winsBetween({ ...s, user: null }, s), [], 'signing in is not a win')
  assert.deepEqual(winsBetween(conf, act(conf, { type: 'reset' })), [], 'resetting demo data is not a win')
})
