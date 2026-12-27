import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reduce, seedState } from './store.js'
import { loadOf, projectSummary, resOf, rowCost, suggestions, teamView, workdays } from './resources.js'

const NOW = new Date(2026, 11, 28, 10).getTime() // a Monday
const DAY = 24 * 3600 * 1000
const seeded = () => ({ ...seedState(NOW), user: { name: 'Asha Rao', email: 'asha.rao@example.in' } })
const act = (s, a) => reduce(s, a, NOW)

test('workdays skip weekends', () => {
  const mon = new Date(2026, 11, 28).getTime()
  assert.equal(workdays(mon, mon + 4 * DAY), 5)
  assert.equal(workdays(mon, mon + 6 * DAY), 5)
  assert.equal(workdays(mon, mon + 7 * DAY), 6)
})

test('seed: two projects, synthetic team, one double booking, costs and margins', () => {
  const s = seeded()
  const { employees, projects } = resOf(s)
  assert.equal(projects.length, 2); assert.ok(employees.length >= 12)
  const sgm = projectSummary(s, projects.find((p) => p.id === 'prj_sgm'), NOW)
  assert.equal(sgm.rows.length, 6); assert.equal(sgm.filled, 4); assert.equal(sgm.open, 2)
  assert.equal(sgm.value, 480000)
  assert.equal(sgm.cost, sgm.rows.reduce((a, r) => a + rowCost(s, r), 0))
  assert.ok(sgm.margin > 0 && sgm.margin < 0.3, `SGM margin ${sgm.margin} should be thin`)
  assert.deepEqual(sgm.conflicts.map((c) => [c.employee.name, c.peak]), [['Farhan Qureshi', 150]])
  const coastal = projectSummary(s, projects.find((p) => p.id === 'prj_coastal'), NOW)
  assert.equal(coastal.open, 0); assert.ok(coastal.live)
  assert.ok(coastal.margin >= 0.3, `Coastal margin ${coastal.margin}`)
  const f = teamView(s, NOW).find((t) => t.employee.id === 'emp_farhan')
  assert.equal(f.week, 100); assert.equal(f.next30, 150)
  const sunday = teamView(s, new Date(2026, 11, 27, 10).getTime()).find((t) => t.employee.id === 'emp_ananya')
  assert.equal(sunday.week, 100, 'a weekend does not read as free'); assert.equal(f.over, true)
  assert.equal(f.projects.length, 2)
})

test('suggestions: same role first, people with room before people without', () => {
  const s = seeded()
  const open = resOf(s).resources.find((r) => r.id === 'res_s3') // CRM developer, 50%
  const sug = suggestions(s, open)
  assert.ok(sug[0].sameRole && sug[0].fits, JSON.stringify(sug[0]))
  assert.ok(sug.every((x) => x.sameRole || x.skillHits.length))
  const farhanRow = resOf(s).resources.find((r) => r.id === 'res_s4')
  const forFarhan = suggestions(s, farhanRow).find((x) => x.employee.id === 'emp_farhan')
  assert.equal(forFarhan.free, 0, 'Farhan is fully booked on Coastal during the overlap (this row excluded)')
  assert.equal(forFarhan.fits, false)
})

test('create a project for a new client, add, assign, unassign and remove resources, with a log', () => {
  let s = seeded()
  s = act(s, { type: 'createAccount', id: 'acc_new', name: 'Konkan Cold Chain', guessWebsite: false })
  s = act(s, { type: 'createProject', id: 'prj_new', project: { accountId: 'acc_new', oppId: null, name: 'Cold chain CRM', start: NOW, end: NOW + 27 * DAY, manager: 'Asha Rao' } })
  assert.equal(resOf(s).projects.find((p) => p.id === 'prj_new').status, 'draft')
  assert.match(s.activity[0].text, /created project "Cold chain CRM"/)
  s = act(s, { type: 'addResources', projectId: 'prj_new', count: 2, row: { role: 'Trainer', level: 'Mid', skills: ['Field training'], allocation: 50 } })
  let rows = resOf(s).resources.filter((r) => r.projectId === 'prj_new')
  assert.equal(rows.length, 2); assert.ok(rows.every((r) => r.start === NOW && r.end === NOW + 27 * DAY && !r.employeeId))
  assert.match(s.activity[0].text, /added 2 Trainer roles/)
  s = act(s, { type: 'updateResource', id: rows[0].id, patch: { employeeId: 'emp_lakshmi' } })
  assert.match(s.activity[0].text, /assigned Lakshmi Narayan as Trainer/)
  const sum = projectSummary(s, resOf(s).projects.find((p) => p.id === 'prj_new'), NOW)
  assert.equal(sum.filled, 1); assert.equal(sum.value, 0); assert.equal(sum.margin, null)
  s = act(s, { type: 'updateResource', id: rows[0].id, patch: { employeeId: null } })
  assert.match(s.activity[0].text, /unassigned Lakshmi Narayan/)
  s = act(s, { type: 'removeResource', id: rows[1].id })
  assert.equal(resOf(s).resources.filter((r) => r.projectId === 'prj_new').length, 1)
  assert.equal(s.activity[0].accountId, 'acc_new')
})

test('status: request, confirm, and adding a role to a confirmed project reopens it', () => {
  let s = seeded()
  s = act(s, { type: 'setProjectStatus', id: 'prj_sgm', status: 'requested' })
  assert.match(s.activity[0].text, /requested 6 resources/)
  s = act(s, { type: 'addResources', projectId: 'prj_coastal', row: { role: 'Support specialist', level: 'Junior', skills: [], allocation: 25 } })
  assert.equal(resOf(s).projects.find((p) => p.id === 'prj_coastal').status, 'requested')
  assert.equal(act(s, { type: 'setProjectStatus', id: 'prj_sgm', status: 'bogus' }), s)
})

test('moving project dates moves rows that matched them, and clips rows outside', () => {
  let s = seeded()
  const p = resOf(s).projects.find((x) => x.id === 'prj_sgm')
  s = act(s, { type: 'updateProject', id: 'prj_sgm', patch: { start: p.start + 7 * DAY, end: p.end - 7 * DAY } })
  const rows = resOf(s).resources.filter((r) => r.projectId === 'prj_sgm')
  assert.ok(rows.every((r) => r.start >= p.start + 7 * DAY && r.end <= p.end - 7 * DAY))
  const trainer = rows.find((r) => r.id === 'res_s6')
  assert.equal(trainer.start, p.start + 21 * DAY, 'a row that started later keeps its own start')
  // Farhan's overlap with Coastal shrinks but is still there.
  assert.ok(loadOf(s, 'emp_farhan', p.start, p.end).peak === 150)
})
