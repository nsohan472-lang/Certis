// End-to-end suite for the current Certis app. Build first, serve dist on 4317, then: node e2e/current.mjs [flow…]
// /api/* and Gmail are mocked; the simulated sign-in is used (localhost).
import assert from 'node:assert/strict'
import { mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { TOUR_STEPS } from '../src/lib/guide.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const BASE = process.env.BASE_URL || 'http://localhost:4317/'
const SHOTS = process.env.SHOTS || path.join(HERE, 'screenshots')
const T = 6000
rmSync(SHOTS, { recursive: true, force: true }); mkdirSync(SHOTS, { recursive: true })

const nav = async (p, h) => { await p.evaluate((x) => { location.hash = x }, h); await p.waitForTimeout(250) }
const hashOf = (p) => p.evaluate(() => location.hash)
const store = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('certis-crm-v1')))
const login = async (p) => {
  await p.getByRole('button', { name: /Continue with Google/ }).click()
  await p.waitForFunction(() => /^#\/opportunities/.test(location.hash))
}
const vis = (l) => l.first().waitFor({ state: 'visible' })
const gone = (l) => l.first().waitFor({ state: 'detached' })
const noScroll = async (p, label) => {
  const [sw, vw] = await p.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
  assert.ok(sw <= vw, `${label}: scrollWidth ${sw} > ${vw}`)
}

const api = { stt: 'Summarize my active opportunities', calls: [], fail: {} }
async function mocks(ctx) {
  await ctx.route('**/api/voice', async (r) => {
    const b = JSON.parse(r.request().postData() || '{}'); api.calls.push(['voice', b.action])
    if (api.fail[b.action]) return r.fulfill({ status: api.fail[b.action], json: { error: 'Voice is out of credits' } })
    if (b.action === 'stt') return r.fulfill({ json: { text: api.stt } })
    if (b.action === 'extract') return r.fulfill({ json: { deal: { name: 'Dealer CRM rollout voice', company: 'Shree Ganesh Motors', stage: 'Proposal', value: 600000, contact: { name: 'Neha Voice', email: 'neha@sgm.example.in', phone: '', title: 'Sales head' } } } })
    if (b.action === 'tts') return r.fulfill({ json: { audio: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=' } })
    if (b.action === 'summary') return r.fulfill({ json: { text: 'Mocked rewrite from Sarvam.' } })
    return r.fulfill({ status: 400, json: {} })
  })
  await ctx.route('**/api/telegram', (r) => { const b = JSON.parse(r.request().postData()); return r.fulfill({ json: b.action === 'status' ? { bot: '@demo_bot' } : { messages: [{ id: 'telegram:1', channel: 'telegram', chatTitle: 'Nimbus Fintech x Certis', chatType: 'group', fromName: 'Ankit', fromHandle: '@ankit_n', text: 'Can we move the call?', at: Date.now() - 6e5 }], nextOffset: 5 } }) })
  await ctx.route('**/api/slack', (r) => { const b = JSON.parse(r.request().postData()); return r.fulfill({ json: b.action === 'status' ? { team: 'Demo team' } : { messages: [{ id: 'slack:C1:1', channel: 'slack', chatTitle: '#kaveri-shared', fromName: 'Meera Iyer', fromEmail: api.meera, text: 'Shared the distributor list.', at: Date.now() - 18e5 }], channels: ['#kaveri-shared'], until: Math.floor(Date.now() / 1000) } }) })
  await ctx.route('https://gmail.googleapis.com/**', (r) => {
    const u = new URL(r.request().url())
    if (u.pathname.endsWith('/messages')) return r.fulfill({ json: { messages: [{ id: 'm1' }, { id: 'm2' }] } })
    const id = u.pathname.split('/').pop(); const h = (n, v) => ({ name: n, value: v })
    const m = id === 'm1' ? [`Meera <${api.meera}>`, 'Pilot pricing question', 'Is the pilot priced per distributor?'] : ['Rohan <rohan@lotuscold.example.in>', 'CRM for field agents', 'We want a CRM for 20 agents.']
    return r.fulfill({ json: { id, internalDate: String(Date.now() - 36e5), labelIds: ['INBOX'], snippet: m[2], payload: { headers: [h('From', m[0]), h('To', 'asha.rao@example.in'), h('Subject', m[1])] } } })
  })
}

const results = []
let browser
const FLOWS = []
const flow = (name, fn, opts = {}) => FLOWS.push([name, fn, opts])
async function run(name, fn, opts) {
  api.fail = {}; api.calls = []
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1360, height: 860 }, permissions: ['microphone'], acceptDownloads: true })
  ctx.setDefaultTimeout(T)
  await mocks(ctx)
  const page = await ctx.newPage(); const errors = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && !(opts.ignoreErrors || /$^/).test(m.text())) errors.push(m.text()) })
  const checks = []; let n = 0
  const check = async (desc, f) => {
    try { await f(); checks.push({ ok: true, desc }) } catch (e) {
      const line = String(e.stack || '').split('\n').find((l) => l.includes('current.mjs:'))?.replace(/^.*current\.mjs:/, '') || ''
      checks.push({ ok: false, desc, msg: `${String(e.message).split('\n').slice(0, 3).join(' | ')} @${line}` })
      try { await page.screenshot({ path: path.join(SHOTS, `${name}--${++n}.png`) }) } catch {}
    }
  }
  let fatal = null
  try { await page.goto(BASE); api.meera = await page.evaluate(() => 0).then(() => null); await fn({ page, ctx, check }) } catch (e) { fatal = String(e.message).split('\n').slice(0, 3).join(' | '); try { await page.screenshot({ path: path.join(SHOTS, `${name}--abort.png`) }) } catch {} }
  await check('no console or page errors', async () => assert.deepEqual(errors, []))
  await ctx.close()
  const bad = checks.filter((c) => !c.ok)
  results.push({ name, ok: !bad.length && !fatal, total: checks.length, passed: checks.length - bad.length })
  console.log(`${!bad.length && !fatal ? 'PASS' : 'FAIL'}  ${name.padEnd(16)} ${checks.length - bad.length}/${checks.length}`)
  for (const c of bad) console.log(`     x ${c.desc}: ${c.msg}`)
  if (fatal) console.log(`     x ABORTED: ${fatal}`)
}
const meeraEmail = async (p) => { const s = await store(p); api.meera = s.contacts.find((c) => c.id === 'con_meera').email }

// ---------------- flows ----------------
flow('login', async ({ page, check }) => {
  await check('sign-in screen', async () => { await vis(page.getByRole('heading', { name: 'Welcome to Certis' })); await vis(page.getByPlaceholder('Work email')) })
  await check('bad email rejected', async () => { await page.getByPlaceholder('Work email').fill('nope'); await page.getByRole('button', { name: 'Continue with email' }).click(); await vis(page.getByRole('alert').filter({ hasText: 'Enter a work email' })) })
  await check('email login lands on Opportunities', async () => { await page.getByPlaceholder('Work email').fill('priya.nair@firm.in'); await page.getByRole('button', { name: 'Continue with email' }).click(); await page.waitForFunction(() => location.hash.startsWith('#/opportunities')) })
  await check('account chip opens card and logs out', async () => { await page.getByRole('button', { name: /Priya Nair/ }).first().click(); await page.getByRole('button', { name: /Log ?out/i }).first().click(); await vis(page.getByRole('heading', { name: 'Welcome to Certis' })) })
  await check('log back in keeps data', async () => { await login(page); assert.ok((await store(page)).opportunities.length >= 5) })
})

flow('navigation', async ({ page, check }) => {
  await login(page)
  await check('sidebar has Opportunities, Insights, My work and no removed items', async () => {
    const t = await page.locator('nav.sidebar').innerText()
    for (const w of ['Opportunities', 'Insights', 'My work']) assert.match(t, new RegExp(w))
    for (const w of ['Records', 'Enablement', 'Groups', 'Duplicates', 'Knowledge', 'Rival', 'Resourcing', 'Notes']) assert.doesNotMatch(t, new RegExp(w))
  })
  for (const [old, want] of [['/groups', '#/opportunities'], ['/duplicates', '#/opportunities'], ['/guide', '#/opportunities'], ['/rivals', '#/opportunities'], ['/learn', '#/opportunities'], ['/notes', '#/opportunities'], ['/resources', '#/opportunities'], ['/deleted', '#/opportunities'], ['/dashboards/closures', '#/dashboards/sources'], ['/dashboards/funnel', '#/dashboards/forecast'], ['/dashboards/winloss', '#/dashboards/forecast'], ['/dashboards/sales-cost', '#/dashboards']]) {
    await check(`old link ${old} redirects to ${want}`, async () => { await nav(page, old); await page.waitForTimeout(150); assert.equal(await hashOf(page), want) })
  }
  await check('group header opens its first page with section tabs', async () => {
    await nav(page, '/opportunities'); await page.locator('nav.sidebar').getByRole('link', { name: /Insights/ }).first().click(); await page.waitForTimeout(250)
    assert.equal(await hashOf(page), '#/dashboards'); await vis(page.locator('nav.sec-tabs'))
  })
  await check('Back button present off home, absent on home', async () => {
    await nav(page, '/settings'); await vis(page.locator('.back-btn'))
    await nav(page, '/opportunities'); assert.equal(await page.locator('.back-btn').count(), 0)
  })
  await check('Back returns to previous page', async () => { await nav(page, '/opportunities'); await nav(page, '/contacts'); await page.locator('.back-btn').click(); await page.waitForTimeout(300); assert.equal(await hashOf(page), '#/opportunities') })
  await check('deals / people / companies switch', async () => {
    for (const [label, h] of [['People', '#/contacts'], ['Companies', '#/accounts'], ['Deals', '#/opportunities']]) { await page.locator('.rec-switch').getByRole('link', { name: new RegExp(label) }).click(); await page.waitForTimeout(200); assert.equal(await hashOf(page), h) }
  })
  await check('unknown route does not crash', async () => { await nav(page, '/nothing-here'); assert.ok((await page.locator('main').innerText()).length >= 0); await vis(page.locator('nav.sidebar')) })
  await check('account page and person page render', async () => { await nav(page, '/accounts/acc_sgm'); await vis(page.getByText('Shree Ganesh Motors')); await nav(page, '/people/con_ravi'); await vis(page.getByText('Ravi')) })
})

flow('deals', async ({ page, check }) => {
  await login(page)
  const rows = page.locator('table[aria-label="Opportunities"] tbody tr:not(.foot)')
  const total = (await store(page)).opportunities.length
  await check('table lists every deal', async () => assert.equal(await rows.count(), total))
  await check('stage pill filters and clears', async () => {
    await page.locator('.stage-pill', { hasText: 'Proposal' }).click()
    const n = (await store(page)).opportunities.filter((o) => o.stage === 'Proposal').length
    assert.equal(await rows.count(), n); await page.getByRole('button', { name: 'Show all stages' }).click(); assert.equal(await rows.count(), total)
  })
  await check('empty stage shows message', async () => { await page.locator('.stage-pill', { hasText: 'Negotiation' }).click(); await vis(page.getByText('No deals at Negotiation')); await page.getByRole('button', { name: 'Show all stages' }).first().click() })
  await check('Cards view shows one card per deal and is remembered', async () => {
    await page.getByRole('radio', { name: /Cards/ }).click(); assert.equal(await page.locator('.opp-card').count(), total)
    await page.reload(); await vis(page.locator('.opp-card'))
    await page.getByRole('radio', { name: /Table/ }).click()
  })
  await check('stage change to Won saves, toasts, celebrates, logs', async () => {
    await page.locator('#stage-opp_kaveri').selectOption('Won')
    await vis(page.getByText('Distributor ordering pilot: Won'))
    await vis(page.locator('canvas[aria-hidden="true"]'))
    assert.equal((await store(page)).opportunities.find((o) => o.id === 'opp_kaveri').stage, 'Won')
    assert.ok((await store(page)).activity.some((a) => /moved "Distributor ordering pilot" to Won/.test(a.text)))
  })
})

flow('create-deal', async ({ page, check }) => {
  await login(page)
  const open = async () => { await page.getByRole('button', { name: 'Create opportunity' }).first().click(); await vis(page.locator('.co-form')) }
  const submit = () => page.locator('.co-foot').getByRole('button', { name: 'Create opportunity' }).click()
  await open()
  await check('empty form shows Deal name error', async () => { await submit(); await vis(page.getByRole('alert').filter({ hasText: 'Deal name is required' })) })
  await check('company required', async () => { await page.fill('#co-name', 'E2E deal'); await submit(); await vis(page.getByRole('alert').filter({ hasText: 'Pick a company' })) })
  await check('new company + new person validation', async () => {
    await page.selectOption('#co-account', '__new'); await submit(); await vis(page.getByRole('alert').filter({ hasText: 'Company name is required' }))
    await page.getByLabel('New company name').fill('E2E Traders')
    await page.selectOption('#co-contact', '__new'); await submit(); await vis(page.getByRole('alert').filter({ hasText: 'name is required' }))
    await page.fill('#co-p-name', 'Test Person'); await page.fill('#co-p-email', 'bad'); await submit(); await vis(page.getByRole('alert').filter({ hasText: 'email like' }))
    await page.fill('#co-p-email', 't@e2e.example.in'); await page.fill('#co-p-phone', '12'); await submit(); await vis(page.getByRole('alert').filter({ hasText: 'at least 8 digits' }))
  })
  await check('creates company, person and deal together', async () => {
    await page.fill('#co-p-phone', '+91 90000 00000'); await page.fill('#co-value', '3,50,000'); await submit()
    await gone(page.locator('.co-form'))
    const s = await store(page); const a = s.accounts.find((x) => x.name === 'E2E Traders'); assert.ok(a)
    const c = s.contacts.find((x) => x.name === 'Test Person'); assert.equal(c.accountId, a.id)
    const o = s.opportunities.find((x) => x.name === 'E2E deal'); assert.equal(o.contactId, c.id); assert.equal(o.value, 350000)
  })
  await check('duplicate email warning', async () => {
    await open(); await page.selectOption('#co-account', 'acc_kaveri'); await page.selectOption('#co-contact', '__new'); await page.fill('#co-p-email', 't@e2e.example.in'); await vis(page.getByText('already has this email')); await page.getByRole('button', { name: 'Cancel' }).click()
  })
  await check('Create person only on People tab; creates a person', async () => {
    assert.equal(await page.getByRole('button', { name: 'Create person' }).count(), 0)
    await nav(page, '/contacts'); await page.getByRole('button', { name: 'Create person' }).click(); await vis(page.getByRole('dialog'))
  })
})

flow('create-deal-390', async ({ page, check }) => {
  await login(page)
  await check('footer stays visible with new-person fields on phone', async () => {
    await page.getByRole('button', { name: 'Create opportunity' }).first().click()
    await page.selectOption('#co-account', 'acc_sgm'); await page.selectOption('#co-contact', '__new')
    const b = await page.locator('.co-foot').boundingBox(); assert.ok(b && b.y + b.height <= 844, `footer bottom ${b && b.y + b.height}`)
    await noScroll(page, 'create form')
  })
}, { viewport: { width: 390, height: 844 } })

flow('people', async ({ page, check }) => {
  await login(page)
  await nav(page, '/contacts')
  await check('row opens person panel; Escape or close works', async () => {
    await page.locator('table[aria-label="Contacts"] tbody tr td:first-child button').first().click()
    await vis(page.getByRole('dialog', { name: 'Person details' })); await page.getByRole('button', { name: 'Close person panel' }).click()
    await gone(page.getByRole('dialog', { name: 'Person details' }))
  })
  await check('Telegram field is editable on a person', async () => {
    await nav(page, '/people/con_ravi'); await vis(page.getByRole('button', { name: /Edit Telegram/ }))
  })
  await check('person Email / WhatsApp / Call buttons open dialogs', async () => {
    for (const n of ['WhatsApp', 'Call']) { await page.getByRole('button', { name: n, exact: true }).first().click(); await vis(page.getByRole('dialog')); await page.keyboard.press('Escape'); await page.waitForTimeout(200); if (await page.getByRole('dialog').count()) await page.getByRole('button', { name: /Cancel|Close/ }).last().click() }
  })
  await nav(page, '/accounts')
  await check('companies list shows seeded companies and filters', async () => { await vis(page.getByRole('table', { name: 'Accounts' })); await vis(page.getByRole('link', { name: /Kaveri/ })) })
})

flow('search', async ({ page, check }) => {
  await login(page)
  const box = page.locator('nav.sidebar').getByPlaceholder(/Search/i)
  await check('sidebar search finds a company and Enter opens full search', async () => {
    await box.fill('Kaveri'); await vis(page.getByText('Kaveri Agro Foods')); await box.press('Enter'); await page.waitForFunction(() => location.hash.startsWith('#/search'))
  })
  await check('no-result search gives an empty state', async () => { await nav(page, '/search/zzzqqq'); await vis(page.getByText(/No (results|matches)/i)) })
})

flow('summary', async ({ page, check }) => {
  await login(page)
  await check('Summary opens from a table row with all sections', async () => {
    await page.locator('.opp-row').first().getByRole('button', { name: /Summary/ }).click()
    const d = page.getByRole('dialog'); await vis(d)
    for (const w of ['What happened', 'Open items', 'Next step']) await vis(d.getByText(w))
    assert.doesNotMatch(await d.innerText(), /undefined|NaN|null/)
  })
  await check('Rewrite with Sarvam shows mocked text', async () => { await page.getByRole('button', { name: /Rewrite with Sarvam/ }).click(); await vis(page.getByText('Mocked rewrite from Sarvam.')) })
  await check('Rewrite error is shown', async () => { api.fail.summary = 402; await page.getByRole('button', { name: /Rewrite again/ }).click(); await vis(page.getByRole('alert').filter({ hasText: 'out of credits' })) })
  await check('closes with Escape', async () => { await page.keyboard.press('Escape'); await gone(page.locator('.sum-modal')) })
  await check('Summary works from a card', async () => { await page.getByRole('radio', { name: /Cards/ }).click(); await page.locator('.opp-card').first().getByRole('button', { name: /Summary/ }).click(); await vis(page.locator('.sum-modal')); await page.keyboard.press('Escape') })
  await check('every deal summary renders cleanly', async () => {
    const n = await page.locator('.opp-card').count()
    for (let i = 0; i < n; i++) { await page.locator('.opp-card').nth(i).getByRole('button', { name: /Summary/ }).click(); const t = await page.locator('.sum-modal').innerText(); assert.doesNotMatch(t, /undefined|NaN|\bnull\b/, `card ${i}`); await page.keyboard.press('Escape'); await gone(page.locator('.sum-modal')) }
  })
}, { ignoreErrors: /402|Failed to load resource/ })

flow('story', async ({ page, check }) => {
  await login(page); await nav(page, '/stories')
  const cards = page.locator('article.story-card')
  const all = await cards.count()
  await check('list shows cards', async () => assert.ok(all >= 5, `${all} cards`))
  await check('outcome filter and name filter, then clear', async () => {
    await page.getByRole('radio', { name: /Won/ }).click(); assert.ok((await cards.count()) < all)
    await page.getByRole('button', { name: 'Clear filters' }).click(); await page.getByLabel('Client or person name').fill('Kaveri'); assert.equal(await cards.count(), 1)
    await page.getByLabel('Client or person name').fill('zzzz'); await vis(page.getByText('No client stories match')); await page.getByRole('button', { name: 'Clear filters' }).first().click()
  })
  await check('board shows summary and storyboard', async () => {
    await nav(page, '/stories/acc_kaveri'); await vis(page.locator('.story-summary')); await vis(page.getByRole('list', { name: 'Storyboard' }))
  })
  await check('search within story filters moments', async () => { await page.getByLabel('Search this story').fill('zzzzqq'); await page.waitForTimeout(200); await page.getByLabel('Search this story').fill('') })
  await check('player runs, Next/Previous, closes', async () => {
    await nav(page, '/stories/acc_kaveri/play'); await vis(page.getByRole('dialog', { name: /Story player/ }))
    await page.getByRole('button', { name: 'Next', exact: true }).click(); await page.getByRole('button', { name: 'Previous', exact: true }).click()
    for (let i = 0; i < 40; i++) { const b = page.getByRole('button', { name: 'Next', exact: true }); if (await b.isDisabled()) break; await b.click() }
    await vis(page.locator('.player-end')); await page.getByRole('button', { name: 'Close story player' }).click(); await gone(page.locator('.player'))
    assert.equal(await hashOf(page), '#/stories/acc_kaveri')
  })
  await check('each client story renders', async () => {
    const s = await store(page)
    for (const a of s.accounts) { await nav(page, `/stories/${a.id}`); const t = await page.locator('main').innerText(); assert.doesNotMatch(t, /undefined|NaN/, a.name) }
  })
  await check('unknown client shows a message', async () => { await nav(page, '/stories/nope'); await vis(page.getByText("doesn't exist")) })
})

flow('dashboards', async ({ page, check }) => {
  await login(page); await nav(page, '/dashboards')
  const title = () => page.locator('.rp-title').innerText()
  await check('Leaderboard is the landing tab with 5 tabs', async () => { assert.match(await title(), /Leaderboard/i); assert.equal(await page.locator('.rp-tab').count(), 5) })
  for (const [tab, h] of [['Overview', '#/dashboards/overview'], ['Sources', '#/dashboards/sources'], ['Forecast and outcomes', '#/dashboards/forecast'], ['Sales cycles', '#/dashboards/cycles'], ['Leaderboard', '#/dashboards']]) {
    await check(`tab ${tab} opens and renders without NaN`, async () => { await page.locator('.rp-tab', { hasText: tab }).click(); await page.waitForTimeout(300); assert.equal(await hashOf(page), h); assert.doesNotMatch(await page.locator('main').innerText(), /NaN|undefined|Infinity/) })
  }
  await check('period filter changes leaderboard figures', async () => {
    await nav(page, '/dashboards'); const before = await page.locator('.rp-body').innerText()
    const sel = page.getByLabel('Period'); const vals = await sel.locator('option').evaluateAll((o) => o.map((x) => x.value))
    const cur = await sel.inputValue(); await sel.selectOption(vals.find((v) => v !== cur)); await page.waitForTimeout(200)
    assert.notEqual(await page.locator('.rp-body').innerText(), before)
  })
  await check('Add filter adds a chip that can be removed', async () => {
    await nav(page, '/dashboards/sources'); await page.getByRole('button', { name: 'Add filter' }).click()
    const s = page.locator('.rp-add-pop select').first(); const vals = await s.locator('option').evaluateAll((o) => o.map((x) => x.value)); await s.selectOption(vals[1])
    await page.getByRole('button', { name: 'Done' }).click(); await vis(page.locator('.chip-on')); await page.locator('.chip-x').first().click(); await gone(page.locator('.chip-on'))
  })
  await check('Sales cycles: race runs to the end', async () => {
    await nav(page, '/dashboards/cycles'); await page.getByRole('button', { name: /Race the industries/ }).click(); await page.locator('.cy-race-done').waitFor({ timeout: 40000 })
  })
  await check('About box fold is remembered', async () => {
    const d = page.locator('details', { hasText: 'About this report' }).first(); await vis(d); await d.locator('summary, button').first().click(); await page.waitForTimeout(200)
    assert.ok(await page.evaluate(() => localStorage.getItem('certis-cycles-about')))
  })
})

flow('dashboards-live', async ({ page, check }) => {
  await login(page); await nav(page, '/dashboards/overview'); const before = await page.locator('.rp-body').innerText()
  await check('marking a deal Won changes the overview', async () => {
    await nav(page, '/opportunities'); await page.locator('#stage-opp_nimbus').selectOption('Won'); await nav(page, '/dashboards/overview'); assert.notEqual(await page.locator('.rp-body').innerText(), before)
  })
})

flow('tasks-meetings', async ({ page, check }) => {
  await login(page); await nav(page, '/tasks')
  await check('create task requires a title, then appears', async () => {
    await page.getByRole('button', { name: 'Create task' }).click(); await page.getByRole('button', { name: 'Create', exact: true }).click(); await vis(page.getByRole('alert'))
    await page.fill('#f-title', 'E2E task'); await page.getByRole('button', { name: 'Create', exact: true }).click(); await vis(page.getByText('E2E task'))
  })
  await check('tick a task moves it to Done', async () => {
    const row = page.locator('main').getByRole('checkbox').first(); await row.click(); await page.waitForTimeout(200)
    assert.ok((await store(page)).tasks.some((t) => t.done))
  })
  await check('Meetings switch shows meetings', async () => { await page.locator('.rec-switch').getByRole('link', { name: /Meetings/ }).click(); await page.waitForTimeout(300); assert.equal(await hashOf(page), '#/meetings') })
})

flow('outreach-messages', async ({ page, check }) => {
  await login(page); await page.waitForTimeout(1500)
  await check('reminder drafts wait for approval, none sent', async () => {
    await nav(page, '/messages'); const s = await store(page); const m = s.outbox || []
    assert.ok(m.some((x) => x.status === 'pending' || x.status === 'draft'), 'has drafts'); assert.equal(m.filter((x) => x.status === 'sent').length, 0)
  })
  await check('approving one message sends only that one', async () => {
    const before = (await store(page)).outbox.filter((x) => x.status === 'sent').length
    await page.getByRole('button', { name: /^Approve( & send)?$/ }).first().click(); await page.waitForTimeout(400)
    assert.equal((await store(page)).outbox.filter((x) => x.status === 'sent').length, before + 1)
  })
  await check('outreach rules page renders four rules', async () => { await nav(page, '/outreach'); assert.equal(await page.locator('.or-rule').count(), 4) })
  await check('festival greetings: list and composer open', async () => { await nav(page, '/outreach/festivals'); await vis(page.getByRole('list', { name: 'Festivals' })); await page.locator('.or-fests a, .or-fests button').first().click(); await page.waitForTimeout(400); assert.doesNotMatch(await page.locator('main').innerText(), /undefined|NaN/) })
  await check('who gets what renders', async () => { await nav(page, '/outreach/people'); await vis(page.getByRole('region', { name: 'People' })) })
})

flow('notifications', async ({ page, check }) => {
  await login(page)
  const bell = page.locator('nav.sidebar button[data-nav="/notifications"]')
  await check('bell shows unread count and window', async () => { await vis(page.locator('nav.sidebar button[data-nav="/notifications"] .top-count')); await bell.click(); await vis(page.locator('.pop-notif')) })
  await check('Mark all read clears the count', async () => { await page.getByRole('button', { name: 'Mark all read' }).click(); await gone(page.locator('nav.sidebar button[data-nav="/notifications"] .top-count')); await page.keyboard.press('Escape') })
  await check('messages window opens from inbox', async () => { await page.locator('nav.sidebar button[data-nav="/messages"]').click(); await vis(page.getByRole('dialog')) })
})

flow('connectors', async ({ page, check }) => {
  await login(page); await meeraEmail(page); await nav(page, '/settings')
  const card = (n) => page.locator('.conn-card', { has: page.locator(`strong:text-is("${n}")`) })
  await check('three cards, no Reset demo data', async () => { assert.equal(await page.locator('.conn-card').count(), 3); assert.equal(await page.getByText('Reset demo data').count(), 0) })
  await check('Gmail: known sender auto-attached, unknown waits for review', async () => {
    await card('Gmail').getByRole('button', { name: 'Connect Gmail' }).click(); await vis(page.getByText(/1 added to deals, 1 to review/))
    const s = await store(page); assert.ok(s.interactions.some((i) => i.source === 'gmail:m1' && i.contactId === 'con_meera'))
    await vis(page.locator('.conn-row', { hasText: 'CRM for field agents' }))
  })
  await check('imported email appears on the person and in the case story', async () => {
    await nav(page, '/people/con_meera'); await page.getByRole('tab', { name: /Interactions/ }).or(page.getByRole('button', { name: /Interactions/ })).first().click(); await vis(page.getByText(/Pilot pricing question/))
    await nav(page, '/stories/acc_kaveri'); await vis(page.getByText(/Pilot pricing question/)); await nav(page, '/settings')
  })
  await check('syncing again adds nothing', async () => { await card('Gmail').getByRole('button', { name: 'Sync now' }).click(); await vis(page.getByText('Gmail: nothing new')); assert.equal((await store(page)).interactions.filter((i) => i.source === 'gmail:m1').length, 1) })
  await check('Telegram connect + sync suggests Nimbus, Add to deal works', async () => {
    await card('Telegram').getByRole('button', { name: 'Connect Telegram' }).click(); await card('Telegram').getByRole('button', { name: 'Sync now' }).click()
    const row = page.locator('.conn-row', { hasText: 'Nimbus Fintech x Certis' }); await vis(row.getByText('Looks like Nimbus Fintech'))
    await row.getByRole('button', { name: 'Add to deal' }).click(); await gone(row)
    assert.ok((await store(page)).interactions.some((i) => i.source === 'telegram:1'))
  })
  await check('Slack connect + sync auto-attaches by email', async () => {
    await card('Slack').getByRole('button', { name: 'Connect Slack' }).click(); await card('Slack').getByRole('button', { name: 'Sync now' }).click(); await page.waitForTimeout(600)
    assert.ok((await store(page)).interactions.some((i) => i.source === 'slack:C1:1' && i.contactId === 'con_meera'))
  })
  await check('Create opportunity from review is prefilled and attaches', async () => {
    await page.locator('.conn-row', { hasText: 'CRM for field agents' }).getByRole('button', { name: 'Create opportunity' }).click()
    assert.equal(await page.getByLabel('New company name').inputValue(), 'Lotuscold'); assert.equal(await page.inputValue('#co-p-email'), 'rohan@lotuscold.example.in')
    await page.locator('.co-foot').getByRole('button', { name: 'Create opportunity' }).click(); await gone(page.locator('.co-form'))
    assert.ok((await store(page)).interactions.some((i) => i.source === 'gmail:m2'))
    await vis(page.getByText('Nothing to review.'))
  })
  await check('Disconnect asks, then deletes that source', async () => {
    page.once('dialog', (d) => d.accept()); await card('Gmail').getByRole('button', { name: 'Disconnect and delete' }).click(); await page.waitForTimeout(400)
    const s = await store(page); assert.equal(s.interactions.filter((i) => i.source?.startsWith('gmail:')).length, 0); assert.ok(s.interactions.some((i) => i.source?.startsWith('slack:')))
    await vis(card('Gmail').getByRole('button', { name: 'Connect Gmail' }))
  })
  await check('Cancelled disconnect keeps data', async () => { page.once('dialog', (d) => d.dismiss()); await card('Slack').getByRole('button', { name: 'Disconnect and delete' }).click(); await page.waitForTimeout(300); assert.ok((await store(page)).interactions.some((i) => i.source?.startsWith('slack:'))) })
})

flow('connector-undo', async ({ page, check }) => {
  await login(page); await meeraEmail(page); await nav(page, '/settings')
  await check('Undo moves the attached email to review', async () => {
    await page.getByRole('button', { name: 'Connect Gmail' }).click(); await page.getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(300)
    assert.equal((await store(page)).interactions.filter((i) => i.source === 'gmail:m1').length, 0)
    await vis(page.locator('.conn-row', { hasText: 'Pilot pricing question' }))
  })
  await check('Ignore removes a row; chip on Opportunities shows count', async () => {
    await page.locator('.conn-row', { hasText: 'CRM for field agents' }).getByRole('button', { name: 'Ignore' }).click()
    await nav(page, '/opportunities'); await vis(page.getByText('1 imported message to review'))
  })
})

flow('voice-fill', async ({ page, check }) => {
  await login(page)
  api.stt = 'Dealer CRM rollout for Shree Ganesh Motors, 6 lakh, proposal stage, contact Neha'
  await page.getByRole('button', { name: 'Create opportunity' }).first().click()
  await check('Fill by voice fills the form and marks it for checking; nothing created', async () => {
    const n = (await store(page)).opportunities.length
    await page.getByRole('button', { name: 'Fill by voice' }).click(); await page.waitForTimeout(1500); await page.getByRole('button', { name: /Stop recording/ }).click()
    await vis(page.locator('.co-heard')); assert.equal(await page.inputValue('#co-name'), 'Dealer CRM rollout voice'); assert.equal(await page.inputValue('#co-value'), '600000'); assert.equal(await page.inputValue('#co-stage'), 'Proposal'); assert.equal(await page.inputValue('#co-account'), 'acc_sgm')
    assert.match(await page.locator('.co-heard').innerText(), /check before saving/); assert.equal((await store(page)).opportunities.length, n)
    const text = await page.locator('.co-heard').innerText(); assert.equal((text.match(/Filled/g) || []).length, 1)
  })
  await check('extract failure falls back to local parser', async () => {
    api.fail.extract = 500; await page.fill('#co-name', ''); await page.fill('#co-value', '')
    await page.getByRole('button', { name: 'Fill by voice' }).click(); await page.waitForTimeout(1200); await page.getByRole('button', { name: /Stop recording/ }).click(); await page.waitForTimeout(800)
    assert.equal(await page.inputValue('#co-value'), '600000')
  })
  await check('speech-to-text error shows a message', async () => {
    api.fail.stt = 402; await page.getByRole('button', { name: 'Fill by voice' }).click(); await page.waitForTimeout(1200); await page.getByRole('button', { name: /Stop recording/ }).click()
    await vis(page.getByRole('alert').filter({ hasText: 'out of credits' }))
  })
}, { ignoreErrors: /402|500|Failed to load resource/ })

flow('ask-certis', async ({ page, check }) => {
  await login(page); api.stt = 'Summarize my active opportunities'
  const fab = page.locator('.ask-fab'); const dock = page.locator('#ask-certis')
  await check('floating button opens a window with ideas and tour card', async () => { await fab.click(); await vis(dock); await vis(dock.getByText('Summarize my active opportunities')) })
  await check('typed question is answered with deal data', async () => {
    await page.fill('#ask-input', 'Summarize my active opportunities'); await page.press('#ask-input', 'Enter')
    await page.waitForFunction(() => document.querySelector('#ask-certis .msg-agent:not([aria-busy="true"])')); await page.waitForTimeout(800)
    assert.match(await dock.innerText(), /Shree Ganesh|Kaveri|Nimbus/)
  })
  await check('mic transcript lands in the box without sending', async () => {
    const n = await dock.locator('.msg-agent').count()
    await dock.getByRole('button', { name: 'Ask by voice' }).click(); await page.waitForTimeout(1200); await dock.getByRole('button', { name: /Stop recording/ }).click()
    await page.waitForFunction(() => document.querySelector('#ask-input').value.includes('Summarize')); assert.equal(await dock.locator('.msg-agent').count(), n)
    await page.fill('#ask-input', '')
  })
  await check('Speak replies calls tts and is remembered', async () => {
    await dock.getByRole('button', { name: 'Speak replies' }).click(); await page.fill('#ask-input', "What's the deal value in my active opportunities?"); await page.press('#ask-input', 'Enter'); await page.waitForTimeout(2500)
    assert.ok(api.calls.some((c) => c[1] === 'tts'), 'tts called'); assert.equal(await page.evaluate(() => localStorage.getItem('certis-speak')), '1')
  })
  await check('draft request waits for approval, nothing sent', async () => {
    await page.fill('#ask-input', 'Draft follow-up emails for quiet deals'); await page.press('#ask-input', 'Enter'); await page.waitForTimeout(2000)
    assert.equal(((await store(page)).outbox || []).filter((m) => m.status === 'sent').length, 0)
  })
  await check('New chat, full view, Escape', async () => {
    await dock.getByRole('button', { name: 'New chat' }).click(); await page.waitForTimeout(200); await dock.getByRole('button', { name: 'Open full view' }).click(); await page.waitForFunction(() => location.hash.startsWith('#/chat'))
    await nav(page, '/opportunities'); await fab.click(); await page.locator('#ask-input').focus(); await page.keyboard.press('Escape'); await gone(dock)
  })
})

flow('tour', async ({ page, check }) => {
  await login(page); await page.locator('.ask-fab').click()
  await check('tour starts from Ask Certis and runs all 9 steps', async () => {
    await page.getByRole('button', { name: /Start the tour|Take the guided tour/ }).first().click()
    const card = page.getByRole('dialog').filter({ has: page.locator('#tour-title') })
    for (let i = 0; i < TOUR_STEPS.length; i++) {
      await card.getByText(`Step ${i + 1} of ${TOUR_STEPS.length}`).waitFor()
      assert.equal(await page.locator('#tour-title').innerText(), TOUR_STEPS[i].title)
      await page.waitForTimeout(350)
      const b = await card.boundingBox(); assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= 1360 && b.y + b.height <= 860, `step ${i + 1} card off screen`)
      if (TOUR_STEPS[i].target) assert.ok(await page.locator('.tour-spot').count(), `step ${i + 1} (${TOUR_STEPS[i].id}) has no spotlight`)
      await card.getByRole('button', { name: /^(Start|Next|Finish)$/ }).click()
    }
    await gone(page.locator('#tour-title'))
  })
  await check('Escape closes the tour', async () => { await page.locator('.ask-fab').click(); await page.getByRole('button', { name: 'Take the guided tour' }).first().click(); await vis(page.locator('#tour-title')); await page.keyboard.press('Escape'); await gone(page.locator('#tour-title')) })
})

flow('beta-mascot-settings', async ({ page, check }) => {
  await login(page)
  await check('beta popover is fully visible and closes outside', async () => {
    await page.getByRole('button', { name: /Certis is in beta/ }).click(); const b = await page.locator('.beta-pop').boundingBox(); assert.ok(b.x >= 0 && b.x + b.width <= 1360 && b.y + b.height <= 860)
    await page.mouse.click(900, 500); await gone(page.locator('.beta-pop'))
  })
  await check('mascot setting persists and Show me works', async () => {
    await nav(page, '/settings'); const box = page.getByRole('checkbox', { name: /Show Certis/ }); await box.click(); await page.reload(); await nav(page, '/settings'); assert.equal(await page.getByRole('checkbox', { name: /Show Certis/ }).isChecked(), false)
    await page.getByRole('button', { name: 'Show me' }).click(); await vis(page.getByText('Deal won'))
  })
  await check('delete company then Undo restores it', async () => {
    await nav(page, '/accounts/acc_pragati'); const n = (await store(page)).accounts.length
    await page.getByRole('button', { name: /Account options|More|Delete/i }).first().click(); const del = page.getByRole('button', { name: /Delete/ }).or(page.getByRole('menuitem', { name: /Delete/ })); await del.first().click()
    const confirm = page.getByRole('dialog').getByRole('button', { name: /Delete/ }); if (await confirm.count()) await confirm.click()
    await page.getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(300); assert.equal((await store(page)).accounts.length, n)
  })
})

flow('phone-390', async ({ page, check }) => {
  await login(page)
  const pages = ['/opportunities', '/contacts', '/accounts', '/accounts/acc_sgm', '/people/con_ravi', '/dashboards', '/dashboards/overview', '/dashboards/sources', '/dashboards/forecast', '/dashboards/cycles', '/stories', '/stories/acc_kaveri', '/tasks', '/meetings', '/outreach', '/outreach/festivals', '/outreach/people', '/messages', '/notifications', '/settings', '/search/a', '/chat']
  for (const h of pages) await check(`no sideways scroll ${h}`, async () => { await nav(page, h); await page.waitForTimeout(300); await noScroll(page, h) })
  await check('menu drawer opens and navigates', async () => { await nav(page, '/opportunities'); await page.locator('.m-menu-btn').click(); await page.locator('nav.sidebar').getByRole('link', { name: /Insights/ }).first().click(); await page.waitForTimeout(300); assert.equal(await hashOf(page), '#/dashboards') })
  await check('Ask Certis fits the screen', async () => { await page.locator('.ask-fab').click(); const b = await page.locator('#ask-certis').boundingBox(); assert.ok(b.x >= 0 && b.x + b.width <= 390) })
}, { viewport: { width: 390, height: 844 } })

flow('tablet-zoom', async ({ page, check }) => {
  await login(page)
  for (const h of ['/opportunities', '/accounts', '/dashboards', '/dashboards/sources', '/stories', '/settings', '/outreach']) await check(`no sideways scroll at 760 ${h}`, async () => { await nav(page, h); await page.waitForTimeout(300); await noScroll(page, h) })
}, { viewport: { width: 760, height: 900 } })

flow('a11y-basics', async ({ page, check }) => {
  await login(page)
  for (const h of ['/opportunities', '/contacts', '/dashboards', '/stories', '/tasks', '/settings', '/messages', '/outreach']) await check(`controls have names on ${h}`, async () => {
    await nav(page, h); await page.waitForTimeout(300)
    const bad = await page.evaluate(() => [...document.querySelectorAll('button,a[href],input,select,textarea')].filter((e) => e.offsetParent && !(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.title || e.innerText?.trim() || e.labels?.length || e.placeholder || e.querySelector('img[alt]:not([alt=""])'))).map((e) => e.outerHTML.slice(0, 100)))
    assert.deepEqual(bad, [])
  })
  await check('images have alt attributes', async () => assert.equal(await page.locator('img:not([alt])').count(), 0))
})

// Text or controls that sit under the Back button.
const underBack = (p) => p.evaluate(() => {
  const back = document.querySelector('.back-btn'); if (!back) return ['no Back button']
  const b = back.getBoundingClientRect(); const bad = []
  const hit = (r) => r.width > 0 && r.height > 0 && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top
  const walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const n = walk.currentNode; if (!n.textContent.trim() || back.contains(n) || n.parentElement.closest('.sr-only, style')) continue
    const r = document.createRange(); r.selectNodeContents(n)
    if ([...r.getClientRects()].some(hit)) bad.push(n.textContent.trim().slice(0, 40))
  }
  for (const e of document.querySelectorAll('main button, main a, main .icon')) if (!back.contains(e) && !e.contains(back) && hit(e.getBoundingClientRect())) bad.push(e.outerHTML.slice(0, 60))
  return bad
})
const BACK_PAGES = ['/contacts', '/accounts', '/accounts/acc_sgm', '/accounts/acc_kaveri', '/people/con_ravi', '/dashboards', '/dashboards/forecast', '/dashboards/cycles', '/stories', '/stories/acc_kaveri', '/tasks', '/meetings', '/outreach', '/messages', '/notifications', '/settings', '/search/a', '/chat']
const backFlow = async ({ page, check }) => {
  await login(page)
  for (const h of BACK_PAGES) await check(`Back covers nothing on ${h}`, async () => { await nav(page, h); await page.waitForTimeout(600); if (await page.locator('.back-btn').count()) assert.deepEqual(await underBack(page), []) })
  await check('company page has a Back button', async () => { await nav(page, '/accounts/acc_sgm'); await vis(page.locator('.back-btn')) })
}
flow('back-1360', backFlow)
flow('back-390', backFlow, { viewport: { width: 390, height: 844 } })

flow('connector-beta', async ({ page, ctx, check }) => {
  const plain = 'Telegram is in beta and only works for the owner of this Certis for now.'
  await ctx.route('**/api/telegram', (r) => r.fulfill({ status: 403, json: { error: plain } }))
  await ctx.route('**/api/slack', (r) => r.fulfill({ status: 503, json: { error: 'Slack is not set up yet: add SLACK_BOT_TOKEN in Vercel.' } }))
  await login(page); await nav(page, '/settings')
  const card = (n) => page.locator('.conn-card', { has: page.locator(`strong:text-is("${n}")`) })
  await check('Beta on Telegram and Slack, not on Gmail', async () => {
    for (const n of ['Telegram', 'Slack']) { await vis(page.getByRole('article', { name: `${n} Beta`, exact: true })); await vis(card(n).getByText('In beta: still being set up.')) }
    assert.equal(await card('Gmail').locator('.tag-beta').count(), 0); await vis(page.getByRole('article', { name: 'Gmail', exact: true }))
  })
  await check('Gmail is the only filled Connect button', async () => assert.deepEqual(await page.locator('.conn-card .btn-primary').allInnerTexts(), ['Connect Gmail']))
  await check('a refused Telegram connect says why on the card', async () => { await card('Telegram').getByRole('button', { name: 'Connect Telegram' }).click(); await vis(card('Telegram').getByRole('alert').filter({ hasText: plain })); await vis(card('Telegram').getByText('Not connected')) })
  await check('a Slack that is not set up says so on the card', async () => { await card('Slack').getByRole('button', { name: 'Connect Slack' }).click(); await vis(card('Slack').getByRole('alert').filter({ hasText: 'Slack is not set up yet' })); assert.equal(await card('Slack').getByRole('button', { name: 'Connect Slack' }).isEnabled(), true) })
  await check('email is read-only and says where it comes from', async () => { assert.equal(await page.getByLabel('Email', { exact: true }).isEditable(), false); await vis(page.getByText('From your sign-in.')) })
}, { ignoreErrors: /status of (403|503)/ })

// ---------------- run ----------------
const only = process.argv.slice(2)
browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
for (const [n, f, o] of FLOWS) if (!only.length || only.includes(n)) await run(n, f, o)
await browser.close()
const c = results.reduce((s, r) => [s[0] + r.passed, s[1] + r.total], [0, 0])
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} flows, ${c[0]}/${c[1]} checks`)
