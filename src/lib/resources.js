// Resourcing: the people a client project needs, and who is free to do it.
// Pure functions only (node --test covers them). Every employee below is SYNTHETIC.
const DAY = 24 * 3600 * 1000

export const ROLES = ['Engagement manager', 'Solution consultant', 'CRM developer', 'Integration engineer', 'Data migration analyst', 'QA engineer', 'Trainer', 'Support specialist']
// Internal day rates for estimates only (₹ per person per working day at 100%).
export const LEVELS = [
  { key: 'Junior', rate: 3500 },
  { key: 'Mid', rate: 5000 },
  { key: 'Senior', rate: 7000 },
  { key: 'Lead', rate: 9000 },
]
export const RATE = Object.fromEntries(LEVELS.map((l) => [l.key, l.rate]))
export const ALLOCATIONS = [25, 50, 75, 100]
export const STATUS = {
  draft: { label: 'Draft', next: 'requested', action: 'Request these resources' },
  requested: { label: 'Requested', next: 'confirmed', action: 'Confirm staffing' },
  confirmed: { label: 'Confirmed', next: null, action: null },
}
export const MARGIN_TARGET = 0.3
export const INDUSTRIES = ['Automotive', 'Banking and finance', 'FMCG and agri', 'Fintech', 'IT and engineering services', 'Logistics', 'Manufacturing', 'Pharma and life sciences', 'Other']

export const startOfDay = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime() }

export function seedResources(now) {
  const t = startOfDay(now)
  const e = (id, name, role, level, skills, location) => ({ id, name, role, level, skills, location })
  const employees = [
    e('emp_rohan', 'Rohan Iyer', 'Engagement manager', 'Lead', ['Delivery', 'Automotive', 'Stakeholder management'], 'Pune'),
    e('emp_sameer', 'Sameer Patil', 'Engagement manager', 'Senior', ['Delivery', 'Logistics', 'FMCG'], 'Mumbai'),
    e('emp_sneha', 'Sneha Kulkarni', 'Solution consultant', 'Senior', ['CRM setup', 'WhatsApp', 'Automotive'], 'Pune'),
    e('emp_ananya', 'Ananya Bose', 'Solution consultant', 'Mid', ['CRM setup', 'Logistics', 'Reports'], 'Kolkata'),
    e('emp_aditya', 'Aditya Rao', 'CRM developer', 'Senior', ['JavaScript', 'APIs', 'Integrations'], 'Bengaluru'),
    e('emp_kavitha', 'Kavitha Menon', 'CRM developer', 'Mid', ['JavaScript', 'Reports'], 'Bengaluru'),
    e('emp_imtiaz', 'Imtiaz Khan', 'Integration engineer', 'Senior', ['ERP', 'APIs', 'Tally'], 'Mumbai'),
    e('emp_farhan', 'Farhan Qureshi', 'Integration engineer', 'Mid', ['APIs', 'Fleet systems'], 'Hyderabad'),
    e('emp_pooja', 'Pooja Shah', 'Data migration analyst', 'Mid', ['Excel', 'Data cleaning', 'SQL'], 'Ahmedabad'),
    e('emp_meghna', 'Meghna Das', 'Data migration analyst', 'Junior', ['Excel', 'Data cleaning'], 'Kolkata'),
    e('emp_nikhil', 'Nikhil Joshi', 'QA engineer', 'Mid', ['Testing', 'Automation'], 'Pune'),
    e('emp_lakshmi', 'Lakshmi Narayan', 'Trainer', 'Senior', ['Field training', 'Kannada', 'Tamil'], 'Chennai'),
    e('emp_harpreet', 'Harpreet Gill', 'Trainer', 'Mid', ['Field training', 'Hindi', 'Punjabi'], 'Delhi'),
    e('emp_divya', 'Divya Pillai', 'Support specialist', 'Junior', ['Support', 'WhatsApp'], 'Kochi'),
  ]
  const cStart = t - 20 * DAY, cEnd = t + 36 * DAY
  const sStart = t + 21 * DAY, sEnd = t + 63 * DAY
  const projects = [
    { id: 'prj_coastal', accountId: 'acc_coastal', oppId: 'opp_coastal', name: 'Fleet partner onboarding: rollout', start: cStart, end: cEnd, manager: 'Sameer Patil', status: 'confirmed', notes: 'Roll out to 4 regional branches. Partner onboarding on WhatsApp.', createdAt: t - 27 * DAY },
    { id: 'prj_sgm', accountId: 'acc_sgm', oppId: 'opp_sgm_dms', name: 'Dealer CRM rollout (6 outlets)', start: sStart, end: sEnd, manager: 'Rohan Iyer', status: 'draft', notes: 'Six outlets in Pune. Leads come in on WhatsApp and a paper register; move them into Certis.', createdAt: t - 2 * DAY },
  ]
  const r = (id, projectId, role, level, skills, allocation, employeeId, start, end) => ({ id, projectId, role, level, skills, allocation, employeeId, start, end })
  const resources = [
    r('res_c1', 'prj_coastal', 'Engagement manager', 'Senior', ['Delivery'], 25, 'emp_sameer', cStart, cEnd),
    r('res_c2', 'prj_coastal', 'Solution consultant', 'Mid', ['CRM setup', 'Logistics'], 100, 'emp_ananya', cStart, cEnd),
    r('res_c3', 'prj_coastal', 'Integration engineer', 'Mid', ['APIs', 'Fleet systems'], 100, 'emp_farhan', cStart, cEnd),
    r('res_c4', 'prj_coastal', 'Trainer', 'Mid', ['Field training', 'Hindi'], 50, 'emp_harpreet', cStart + 14 * DAY, cEnd),
    r('res_c5', 'prj_coastal', 'QA engineer', 'Mid', ['Testing'], 25, 'emp_nikhil', cStart, cEnd),
    r('res_s1', 'prj_sgm', 'Engagement manager', 'Lead', ['Delivery', 'Automotive'], 25, 'emp_rohan', sStart, sEnd),
    r('res_s2', 'prj_sgm', 'Solution consultant', 'Senior', ['CRM setup', 'WhatsApp'], 50, 'emp_sneha', sStart, sEnd),
    r('res_s3', 'prj_sgm', 'CRM developer', 'Mid', ['JavaScript'], 50, null, sStart, sEnd),
    r('res_s4', 'prj_sgm', 'Integration engineer', 'Mid', ['APIs'], 50, 'emp_farhan', sStart, sEnd),
    r('res_s5', 'prj_sgm', 'Data migration analyst', 'Mid', ['Excel', 'Data cleaning'], 25, 'emp_pooja', sStart, sEnd),
    r('res_s6', 'prj_sgm', 'Trainer', 'Mid', ['Field training', 'Marathi'], 50, null, sStart + 21 * DAY, sEnd),
  ]
  return { employees, projects, resources }
}

// ---------- dates ----------
export function workdays(start, end) {
  let n = 0
  for (let d = startOfDay(start); d <= end; d += DAY) { const w = new Date(d).getDay(); if (w !== 0 && w !== 6) n++ }
  return n
}
const overlaps = (a, b) => a.start <= b.end && b.start <= a.end

// ---------- reading ----------
// Where "Plan resources" goes for a deal: its project if one exists, else a new project for that client and deal.
export function planFor(state, opp) {
  if (!opp) return null
  const p = (state.projects || []).find((x) => x.oppId === opp.id)
  return p ? { href: `#/resources/${p.id}`, label: 'View resourcing', project: p } : { href: `#/resources/new/${opp.accountId}/${opp.id}`, label: 'Plan resources', project: null }
}

export const resOf = (state) => ({ employees: state.employees || [], projects: state.projects || [], resources: state.resources || [] })
export const projectRows = (state, projectId) => resOf(state).resources.filter((r) => r.projectId === projectId)
export const rowRate = (state, r) => RATE[(r.employeeId && resOf(state).employees.find((e) => e.id === r.employeeId)?.level) || r.level] || 0
export const rowCost = (state, r) => Math.round(rowRate(state, r) * (r.allocation / 100) * workdays(r.start, r.end))

// The highest booking an employee reaches in a window, counting every assignment, and when it goes over 100%.
export function loadOf(state, employeeId, start, end, { exclude = null } = {}) {
  const { resources, projects } = resOf(state)
  const mine = resources.filter((r) => r.employeeId === employeeId && r.id !== exclude && overlaps(r, { start, end }))
  let peak = 0, overFrom = null, overTo = null
  for (let d = startOfDay(start); d <= end; d += DAY) {
    const w = new Date(d).getDay()
    if (w === 0 || w === 6) continue
    const sum = mine.filter((r) => r.start <= d + DAY - 1 && r.end >= d).reduce((a, r) => a + r.allocation, 0)
    if (sum > peak) peak = sum
    if (sum > 100) { if (overFrom == null) overFrom = d; overTo = d }
  }
  const on = mine.map((r) => ({ ...r, project: projects.find((p) => p.id === r.projectId) }))
  return { peak, overFrom, overTo, on }
}

export function projectSummary(state, project, now = Date.now()) {
  const rows = projectRows(state, project.id)
  const filled = rows.filter((r) => r.employeeId).length
  const cost = rows.reduce((a, r) => a + rowCost(state, r), 0)
  const opp = (state.opportunities || []).find((o) => o.id === project.oppId) || null
  const value = opp?.value || 0
  const margin = value ? (value - cost) / value : null
  const conflicts = []
  const seen = new Set()
  for (const r of rows.filter((x) => x.employeeId)) {
    if (seen.has(r.employeeId)) continue
    seen.add(r.employeeId)
    const L = loadOf(state, r.employeeId, project.start, project.end)
    if (L.peak > 100) conflicts.push({ employee: resOf(state).employees.find((e) => e.id === r.employeeId), ...L })
  }
  const live = project.start <= now && now <= project.end
  return { rows, filled, open: rows.length - filled, cost, opp, value, margin, conflicts, days: workdays(project.start, project.end), live }
}

// Who could fill an open role: the same role first, then matching skills, then free capacity.
export function suggestions(state, row) {
  const want = new Set((row.skills || []).map((s) => s.toLowerCase()))
  return resOf(state).employees.map((e) => {
    const skillHits = e.skills.filter((s) => want.has(s.toLowerCase()))
    const sameRole = e.role === row.role
    const L = loadOf(state, e.id, row.start, row.end, { exclude: row.id })
    const free = Math.max(0, 100 - L.peak)
    const fits = free >= row.allocation
    const score = (sameRole ? 10 : 0) + skillHits.length * 2 + (e.level === row.level ? 1 : 0) + (fits ? 5 : 0)
    return { employee: e, sameRole, skillHits, free, fits, score, on: L.on }
  }).filter((s) => s.sameRole || s.skillHits.length).sort((a, b) => b.score - a.score || b.free - a.free)
}

export function teamView(state, now = Date.now()) {
  const t = startOfDay(now)
  return resOf(state).employees.map((e) => {
    // The next seven days always hold five working days, so a weekend never reads as "free".
    const week = loadOf(state, e.id, t, t + 7 * DAY - 1)
    const next30 = loadOf(state, e.id, t, t + 30 * DAY)
    return { employee: e, week: week.peak, next30: next30.peak, over: next30.peak > 100, projects: [...new Map(next30.on.map((r) => [r.projectId, r.project])).values()].filter(Boolean) }
  })
}

// ---------- changes ----------
export const RESOURCE_ACTIONS = ['createProject', 'updateProject', 'setProjectStatus', 'addResources', 'updateResource', 'removeResource']

// Returns the next state, or null when the action is not about resourcing. `log(accountId, text)` makes an activity entry.
export function reduceResources(state, action, now, { uid, log }) {
  if (!RESOURCE_ACTIONS.includes(action.type)) return null
  const R = resOf(state)
  const project = (id) => R.projects.find((p) => p.id === id)
  const withLog = (next, p, text) => (p ? { ...next, activity: [log(p.accountId, text), ...state.activity] } : next)
  switch (action.type) {
    case 'createProject': {
      const p = { id: action.id || uid('prj'), status: 'draft', notes: '', createdAt: now, ...action.project }
      return withLog({ ...state, ...R, projects: [...R.projects, p] }, p, `created project "${p.name}"`)
    }
    case 'updateProject': {
      const p = project(action.id)
      if (!p) return state
      const patched = { ...p, ...action.patch }
      // Rows that ran to the old project dates follow the new ones.
      const resources = R.resources.map((r) => (r.projectId !== p.id ? r : {
        ...r,
        start: r.start === p.start || r.start < patched.start ? patched.start : r.start,
        end: r.end === p.end || r.end > patched.end ? patched.end : r.end,
      }))
      return withLog({ ...state, ...R, projects: R.projects.map((x) => (x.id === p.id ? patched : x)), resources }, p, `updated project "${patched.name}"`)
    }
    case 'setProjectStatus': {
      const p = project(action.id)
      if (!p || !STATUS[action.status]) return state
      const rows = R.resources.filter((r) => r.projectId === p.id)
      const text = action.status === 'requested' ? `requested ${rows.length} resource${rows.length === 1 ? '' : 's'} for "${p.name}"`
        : action.status === 'confirmed' ? `confirmed staffing for "${p.name}"` : `moved "${p.name}" back to draft`
      return withLog({ ...state, ...R, projects: R.projects.map((x) => (x.id === p.id ? { ...x, status: action.status } : x)) }, p, text)
    }
    case 'addResources': {
      const p = project(action.projectId)
      if (!p) return state
      const count = Math.max(1, Math.min(10, action.count || 1))
      const rows = Array.from({ length: count }, () => ({ id: uid('res'), projectId: p.id, employeeId: null, skills: [], start: p.start, end: p.end, ...action.row }))
      const back = p.status === 'confirmed' ? 'requested' : p.status
      return withLog({ ...state, ...R, resources: [...R.resources, ...rows], projects: R.projects.map((x) => (x.id === p.id ? { ...x, status: back } : x)) }, p,
        `added ${count} ${action.row.role}${count === 1 ? '' : ' roles'} to "${p.name}"`)
    }
    case 'updateResource': {
      const r = R.resources.find((x) => x.id === action.id)
      if (!r) return state
      const p = project(r.projectId)
      const next = { ...r, ...action.patch }
      const who = (id) => R.employees.find((e) => e.id === id)?.name
      const text = 'employeeId' in action.patch
        ? (action.patch.employeeId ? `assigned ${who(action.patch.employeeId)} as ${r.role} on "${p?.name}"` : `unassigned ${who(r.employeeId)} from ${r.role} on "${p?.name}"`)
        : `changed the ${r.role} role on "${p?.name}"`
      return withLog({ ...state, ...R, resources: R.resources.map((x) => (x.id === r.id ? next : x)) }, p, text)
    }
    case 'removeResource': {
      const r = R.resources.find((x) => x.id === action.id)
      if (!r) return state
      const p = project(r.projectId)
      return withLog({ ...state, ...R, resources: R.resources.filter((x) => x.id !== r.id) }, p, `removed the ${r.role} role from "${p?.name}"`)
    }
    default: return null
  }
}
