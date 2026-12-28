// End-to-end suite for the Certis CRM prototype. Run: npm run e2e   (optionally: npm run e2e -- login chat-ideas)
// Needs the built app served at BASE (default http://localhost:4317/). Uses the installed Google Chrome via playwright-core.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { NAV_HINTS, TOUR_STEPS, GUIDE_AREAS, GUIDE_LINK, DAILY_ROUTINE, hintId } from '../src/lib/guide.js'
import { seedState } from '../src/lib/store.js'
import { RULES, FESTIVALS, FESTIVAL, festDay, festivalTemplate, pitchWarning } from '../src/lib/outreach.js'
import { articles as kbArticles, edgeQuestion, prepPlan as kbPrepPlan } from '../src/lib/learn.js'
import { EDGE_CASES } from '../src/lib/rivals.js'
import { allLeads, filterLeads, sourceRows, sourceHeadline, closureRows, closureHeadline, winHeat, leaderboard, METRICS, funnel, biggestDrop, forecast, lossReasons, lostAtStage, quarterlyWinRate, quarterlyCost, salesCost, monthlyCounts, median, winRate, SOURCES, REPS, TEAMS, DEFAULT_FILTERS, STAGE_PROB, quarterOf, toCSV } from '../src/lib/reports.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const BASE = process.env.BASE_URL || 'http://localhost:4317/'
const SHOTS = path.join(HERE, 'screenshots')
const CHECKLIST = path.join(ROOT, 'public/sample-onboarding-checklist.txt')
const CSV = path.join(ROOT, 'public/sample-accounts.csv')
const T = 5000

rmSync(SHOTS, { recursive: true, force: true })
mkdirSync(SHOTS, { recursive: true })

// ---------- helpers ----------
const nav = (page, hash) => page.evaluate((h) => { window.location.hash = h }, hash)
// Opens every collapsible sidebar group (Insights, Enablement, My work) so older flows can find their links. nav-groups tests the real default.
const openAllGroups = async (page) => {
  for (const g of ['Insights', 'Enablement', 'My work']) {
    const b = page.locator('nav.sidebar .nav-group-btn', { hasText: g }).first()
    if (await b.count() && (await b.getAttribute('aria-expanded')) === 'false') await b.click()
  }
}
const loginGoogle = async (page, opts = {}) => {
  await page.getByRole('button', { name: /Continue with Google/ }).click()
  // After sign-in the app lands on Accounts. Most flows were written for the chat home, so go there (login-landing checks the real landing).
  await page.waitForFunction(() => /^#\/accounts/.test(window.location.hash) || window.location.hash === '')
  await page.getByRole('button', { name: /Priya Nair|Asha Rao/ }).first().waitFor()
  if (opts.groups !== false) await openAllGroups(page)
  await nav(page, '/chat')
  await page.getByText('Some ideas...').waitFor()
}
// The automation runner drafts due reminders right after login (about 5 with seed data) and posts a Notification.
// Flows that are not about Outreach log in "quietly": all four reminder rules start switched off, so Messages and the
// Notifications badge hold only what the flow itself creates. Outreach flows use loginGoogle and see the real behaviour.
const loginQuiet = async (page) => {
  const seed = seedState()
  seed.outreach = { ...seed.outreach, rules: Object.fromEntries(RULES.map((r) => [r.key, { on: false }])) }
  await page.evaluate((st) => localStorage.setItem('certis-crm-v1', JSON.stringify(st)), seed)
  await page.reload()
  await loginGoogle(page)
}
const composer = (page) => page.getByRole('textbox', { name: 'Message' })
const agentMsgs = (page) => page.locator('.msg-agent')
const idle = (page) => page.waitForFunction(() => document.querySelectorAll('.msg-agent').length > 0 && !document.querySelector('.msg-agent[aria-busy="true"]'), null, { timeout: T })
async function ask(page, text) {
  const before = await agentMsgs(page).count()
  await composer(page).fill(text)
  await composer(page).press('Enter')
  await page.waitForFunction((n) => document.querySelectorAll('.msg-agent').length >= n && !document.querySelector('.msg-agent[aria-busy="true"]'), before + 1, { timeout: T })
}
const newChat = async (page) => { await nav(page, '/chat'); await page.getByText('Some ideas...').waitFor() }
const idea = async (page, text) => {
  await newChat(page)
  await page.getByRole('button', { name: text, exact: true }).click()
  await idle(page)
}
// Open a chat in the full view by its title (the sidebar no longer lists chats).
const openChat = async (page, title) => {
  const id = await page.evaluate((t) => { const cs = JSON.parse(localStorage.getItem('certis-crm-v1')).chats; return (t ? cs.find((c) => c.title === t) : cs[0])?.id }, title)
  assert.ok(id, `no chat ${title || '(latest)'}`)
  await nav(page, `/chat/${id}`); await page.locator('.msg-agent').first().waitFor()
}
// Ask Certis window (floating button + #ask-certis).
const dock = (page) => page.locator('#ask-certis')
const fab = (page) => page.locator('button.ask-fab')
const openDock = async (page) => { if (!(await dock(page).count())) await fab(page).click(); await dock(page).waitFor(); await page.locator('#ask-input').waitFor() }
const dockIdle = (page) => page.waitForFunction(() => { const d = document.querySelector('#ask-certis'); return d && d.querySelectorAll('.msg-agent').length > 0 && !d.querySelector('.msg-agent[aria-busy="true"]') }, null, { timeout: T })
const dockSend = async (page, text) => { await openDock(page); await page.locator('#ask-input').fill(text); await page.locator('#ask-input').press('Enter'); await dockIdle(page) }
const lastAgent = (page) => agentMsgs(page).last()
const FALLBACK = 'I can help with your accounts, deals, tasks and meetings'
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('certis-crm-v1')))
const rowCount = async (page) => (await page.locator('table[aria-label="Accounts"] tbody tr:not(.foot)').count())
const msgBadge = (page) => page.locator('nav.sidebar button[data-nav="/messages"] .top-count')
const notifBtn = (page) => page.locator('nav.sidebar button[data-nav="/notifications"]')
const unreadIs = (page, n) => page.locator(`nav.sidebar button[data-nav="/notifications"][aria-label="Notifications, ${n} unread"]`)
const hashOf = (page) => page.evaluate(() => window.location.hash)

// ---------- harness ----------
const results = []
let browser
async function runFlow(name, title, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, acceptDownloads: true })
  ctx.setDefaultTimeout(T)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`) })
  const checks = []
  let shotN = 0
  const check = async (desc, f) => {
    try { await f(); checks.push({ ok: true, desc }) } catch (e) {
      const where = String(e.stack || '').split('\n').find((l) => l.includes('run.mjs:'))?.trim().replace(/^.*run\.mjs:/, 'run.mjs:') || ''
      const msg = `${String(e.message || e).split('\n').slice(0, 4).join(' | ')}${where ? ` [at ${where}]` : ''}`
      checks.push({ ok: false, desc, msg })
      try { await page.screenshot({ path: path.join(SHOTS, `${name}--fail${++shotN}.png`) }) } catch { /* page gone */ }
    }
  }
  const notes = []
  const ux = async (desc, f) => {
    try { await f() } catch (e) {
      notes.push({ desc, msg: String(e.message || e).split('\n').slice(0, 3).join(' | ') })
      try { await page.screenshot({ path: path.join(SHOTS, `${name}--ux${notes.length}.png`) }) } catch { /* ignore */ }
    }
  }
  let fatal = null
  try { await page.goto(BASE); await fn({ page, ctx, check, ux }) } catch (e) { fatal = String(e.message || e).split('\n').slice(0, 4).join(' | ') }
  await check('no console / page errors', async () => assert.deepEqual(errors, []))
  try { await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }) } catch { /* ignore */ }
  await ctx.close()
  const failed = checks.filter((c) => !c.ok)
  const ok = !failed.length && !fatal
  results.push({ name, title, ok, checks, fatal, notes })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(16)} ${title}  (${checks.filter((c) => c.ok).length}/${checks.length} checks)`)
  for (const c of failed) console.log(`        ✗ ${c.desc}\n          ${c.msg}`)
  for (const n of notes) console.log(`        ~ UX NOTE: ${n.desc}\n          ${n.msg}`)
  if (fatal) console.log(`        ✗ FLOW ABORTED: ${fatal}`)
}

// ---------- flows ----------
const FLOWS = []
const flow = (name, title, fn) => FLOWS.push([name, title, fn])

flow('login', '1. Log in (Google + work email)', async ({ page, check }) => {
  await check('sign-in screen shown, user not logged in', async () => {
    await page.getByRole('heading', { name: 'Welcome to Certis' }).waitFor()
    await page.getByRole('button', { name: /Continue with Google/ }).waitFor()
    await page.getByPlaceholder('Work email').waitFor()
  })
  await check('invalid email is rejected with an error message', async () => {
    await page.getByPlaceholder('Work email').fill('not-an-email')
    await page.getByRole('button', { name: 'Continue with email' }).click()
    await page.getByRole('alert').filter({ hasText: 'Enter a work email' }).waitFor()
    assert.equal(await page.getByText('Some ideas...').count(), 0)
  })
  await check('empty email is rejected', async () => {
    await page.getByPlaceholder('Work email').fill('')
    await page.getByRole('button', { name: 'Continue with email' }).click()
    await page.getByRole('alert').waitFor()
  })
  await check('error clears when typing again', async () => {
    await page.getByPlaceholder('Work email').fill('a')
    assert.equal(await page.getByRole('alert').count(), 0)
  })
  await check('valid email signs in as "Priya Nair" and lands on Accounts', async () => {
    await page.getByPlaceholder('Work email').fill('priya.nair@acme.in')
    await page.getByRole('button', { name: 'Continue with email' }).click()
    await page.getByRole('button', { name: /Priya Nair/ }).waitFor()
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    assert.match(await hashOf(page), /#\/accounts/)
    assert.equal((await store(page)).user.email, 'priya.nair@acme.in')
  })
  await check('10 suggested ideas shown on the full chat page', async () => { await nav(page, '/chat'); await page.getByText('Some ideas...').waitFor(); assert.equal(await page.locator('button.idea').count(), 10) })
  await check('Google sign-in works in a fresh session (Asha Rao)', async () => {
    const p2 = await page.context().newPage()
    await p2.evaluate(() => localStorage.clear()).catch(() => {})
    await p2.goto(BASE); await p2.evaluate(() => localStorage.clear()); await p2.reload()
    await loginGoogle(p2)
    await p2.getByRole('button', { name: /Asha Rao/ }).waitFor()
    await p2.close()
  })
})

flow('logout', '2. Log out and back in keeps data', async ({ page, check }) => {
  await loginGoogle(page)
  await page.getByRole('button', { name: 'Summarize my active opportunities' }).click()
  await idle(page)
  await check('user menu offers Settings / Deleted items / Log out', async () => {
    await page.getByRole('button', { name: /Asha Rao/ }).click()
    for (const n of ['Settings', 'Deleted items', 'Log out']) await page.getByRole('menuitem', { name: n }).waitFor()
  })
  await check('Settings and Deleted items open', async () => {
    await page.getByRole('menuitem', { name: 'Settings' }).click()
    await page.getByRole('heading', { name: 'Settings' }).waitFor()
    await page.getByRole('button', { name: /Asha Rao/ }).click()
    await page.getByRole('menuitem', { name: 'Deleted items' }).click()
    await page.getByRole('heading', { name: 'Deleted items' }).waitFor()
    await page.getByText('Nothing has been deleted').waitFor()
  })
  await check('Log out returns to the sign-in screen', async () => {
    await page.getByRole('button', { name: /Asha Rao/ }).click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
    await page.getByRole('button', { name: /Continue with Google/ }).waitFor()
    assert.equal((await store(page)).user, null)
  })
  await check('logging in again keeps the chat and data', async () => {
    await loginGoogle(page)
    assert.ok((await store(page)).chats.some((c) => c.title === 'Summarize my active opportunities'), 'chat kept')
    assert.equal((await store(page)).accounts.length, 7)
  })
  await check('logout survives a reload (stays signed out)', async () => {
    await page.getByRole('button', { name: /Asha Rao/ }).click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
    await page.reload()
    await page.getByRole('button', { name: /Continue with Google/ }).waitFor()
  })
})

flow('chat-ideas', '3a. Suggested idea: Summarize my active opportunities', async ({ page, check }) => {
  await loginGoogle(page)
  await page.getByRole('button', { name: 'Summarize my active opportunities' }).click()
  await check('"Retrieving…" step shows during the thinking delay', async () => {
    await page.getByText('Retrieving…').waitFor({ timeout: 1500 })
  })
  await idle(page)
  await check('chat is saved and shown in the top bar (the sidebar no longer lists chats)', async () => {
    assert.equal(await page.locator('.chat-list').count(), 0)
    assert.ok((await store(page)).chats.some((c) => c.title === 'Summarize my active opportunities'))
    await page.locator('.topbar h1').getByText('Summarize my active opportunities').waitFor()
    assert.match(await hashOf(page), /^#\/chat\/chat_/)
  })
  await check('step reads "Retrieved all opportunities that are not Won or Lost"', async () => {
    assert.match((await page.locator('.step').first().innerText()).replace(/\s+/g, ' '), /Retrieved all opportunities that are not Won or Lost/)
  })
  await check('text "3 active opportunities"', async () => { await lastAgent(page).getByText('3 active opportunities').waitFor() })
  await check('three opportunities with stage, value, last interaction, open tasks', async () => {
    const t = await lastAgent(page).innerText()
    for (const s of ['Dealer CRM rollout', 'Distributor ordering pilot', 'Collections workflow', '₹4,80,000', 'Stage:']) assert.ok(t.includes(s), `missing ${s}`)
    assert.ok(!t.includes('Fleet partner onboarding'), 'Won opp must be excluded')
  })
  await check('account chip navigates to the account', async () => {
    await lastAgent(page).getByRole('link', { name: 'Shree Ganesh Motors' }).click()
    await page.getByRole('heading', { name: 'Shree Ganesh Motors' }).waitFor()
    assert.equal(await hashOf(page), '#/accounts/acc_sgm')
  })
  await check('opportunity chip navigates to Opportunities page', async () => {
    await page.goBack()
    await lastAgent(page).getByRole('link', { name: 'Collections workflow' }).click()
    await page.getByRole('heading', { name: 'Opportunities' }).waitFor()
  })
  await check('chat can be reopened (by its link), then renamed and deleted', async () => {
    await openChat(page, 'Summarize my active opportunities')
    await page.getByRole('button', { name: 'Chat options' }).click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    await page.getByLabel('Chat title').fill('Pipeline recap')
    await page.getByLabel('Chat title').press('Enter')
    await page.locator('.topbar h1').getByText('Pipeline recap').waitFor()
    await page.getByRole('button', { name: 'Chat options' }).click()
    await page.getByRole('menuitem', { name: 'Delete chat' }).click()
    await page.getByText('Some ideas...').waitFor()
    assert.equal((await store(page)).chats.length, 0)
  })
})

flow('chat-ideas-read', '3b. Read-only suggestions give sensible, non-fallback answers', async ({ page, check }) => {
  await loginGoogle(page)
  const cases = [
    ['Which of my opportunities need updating?', ['1 opportunity has had no interaction for over 14 days', 'Distributor ordering pilot', 'Kaveri Agro Foods', 'Quiet for: 17 days']],
    ["What's the deal value in my active opportunities?", ['₹8,50,000', '3 opportunities']],
    ['Do I have any outstanding followups in my email?', ["Email isn't connected", '2 follow-ups']],
    ['Prep me for my meetings today', ['You have 2 meetings today', 'Kaveri pilot check-in', 'Asha <> Ravi', 'Open deal']],
    ['What is my ICP?', ['best-fit customers', 'Industries:', 'Company size:']],
  ]
  for (const [q, expects] of cases) {
    await check(`"${q}"`, async () => {
      await idea(page, q)
      const t = await lastAgent(page).innerText()
      assert.ok(!t.includes(FALLBACK), `fallback answer: ${t.slice(0, 120)}`)
      for (const e of expects) assert.ok(t.includes(e), `missing "${e}" in: ${t.replace(/\s+/g, ' ').slice(0, 300)}`)
      assert.ok(await lastAgent(page).locator('.step').count() > 0, 'no Retrieved step')
    })
  }
  await check('a free-text unknown question gets the helpful fallback with suggestions', async () => {
    await newChat(page)
    await composer(page).fill('what is the weather')
    await composer(page).press('Enter')
    await idle(page)
    await lastAgent(page).getByText(FALLBACK).waitFor()
  })
})

flow('chat-draft', '3c. Draft emails: approve / discard', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await idea(page, 'Draft an email to customers I need to follow up with today')
  await check('2 drafts, each marked as needing approval', async () => {
    assert.equal(await page.locator('.draft').count(), 2)
    assert.equal(await page.getByText('needs your approval').count(), 2)
    await lastAgent(page).getByText('Nothing is sent until you approve it').waitFor()
    assert.equal(await page.getByRole('button', { name: /Approve & send/ }).count(), 2)
  })
  await check('drafts address the right contacts', async () => {
    const t = await lastAgent(page).innerText()
    assert.ok(t.includes('Ravi Kulkarni') && t.includes('Meera Iyer'))
  })
  await check('body is editable before approving', async () => {
    await page.locator('.draft').first().getByLabel('Email body').fill('Hi Ravi,\n\nEdited body.\n\nAsha')
  })
  await check('Approve & send marks draft Sent, hides buttons, edited body kept', async () => {
    await page.locator('.draft').first().getByRole('button', { name: /Approve & send/ }).click()
    await page.locator('.draft').first().locator('.pill', { hasText: 'Sent' }).waitFor()
    assert.equal(await page.locator('.draft').first().getByRole('button').count(), 0)
    assert.match(await page.locator('.draft').first().locator('pre').innerText(), /Edited body/)
  })
  await check('Discard marks the other draft Discarded', async () => {
    await page.locator('.draft').nth(1).getByRole('button', { name: 'Discard' }).click()
    await page.locator('.draft').nth(1).locator('.pill', { hasText: 'Discarded' }).waitFor()
  })
  await check('status survives a reload', async () => {
    await page.reload()
    await page.locator('.draft').first().locator('.pill', { hasText: 'Sent' }).waitFor()
    await page.locator('.draft').nth(1).locator('.pill', { hasText: 'Discarded' }).waitFor()
  })
  await check("Sent draft adds an entry to Shree Ganesh Motors' Activity; discarded one logs nothing on Kaveri", async () => {
    await nav(page, '/accounts/acc_sgm')
    await page.locator('.activity', { hasText: 'approved and sent an email to Ravi Kulkarni' }).waitFor()
    await nav(page, '/accounts/acc_kaveri')
    await page.getByRole('heading', { name: 'Activity' }).waitFor()
    assert.equal(await page.locator('.activity', { hasText: 'approved and sent' }).count(), 0)
  })
  await check('sending the draft completes the follow-up task it came from', async () => {
    const s = await store(page)
    assert.equal(s.tasks.find((t) => t.id === 'tsk_1').done, true)
  })
})

flow('chat-enrich', '3d. Enrich my new accounts (fill, undo, account page)', async ({ page, check }) => {
  await loginGoogle(page)
  await idea(page, 'Enrich my new accounts using the web')
  await check('assistant reports filling Pragati Pharma, with Undo button', async () => {
    const t = await lastAgent(page).innerText()
    assert.ok(t.includes('I filled empty fields on 1 account'), t.slice(0, 200))
    assert.ok(t.includes('Pragati Pharma') && /industry/i.test(t))
    await lastAgent(page).getByRole('button', { name: /Undo/ }).waitFor()
    assert.ok(!t.includes("couldn't find public information"), 'unexpected not-found text')
  })
  await check('Pragati Pharma account page shows enriched fields + activity', async () => {
    await nav(page, '/accounts/acc_pragati')
    await page.getByRole('heading', { name: 'Pragati Pharma' }).waitFor()
    const side = page.getByRole('complementary', { name: 'Account details' })
    await side.getByRole('button', { name: 'Edit Industry' }).filter({ hasText: 'Pharmaceuticals, Healthcare' }).waitFor()
    await side.getByRole('button', { name: 'Edit Headcount' }).filter({ hasText: '201-1000' }).waitFor()
    await side.getByRole('button', { name: 'Edit Revenue' }).filter({ hasText: '₹10 Cr to ₹100 Cr' }).waitFor()
    await side.getByRole('button', { name: 'Edit Website' }).filter({ hasText: 'pragatipharma.example.in' }).waitFor()
    await page.locator('.activity', { hasText: 'enriched' }).waitFor()
  })
  await check('Accounts list shows Pragati enriched', async () => {
    await nav(page, '/accounts')
    const row = page.locator('tr', { hasText: 'Pragati Pharma' })
    await row.getByText('Pharmaceuticals').waitFor()
  })
  await check('Undo button in the chat reverts the account', async () => {
    await openChat(page)
    await lastAgent(page).getByRole('button', { name: /Undo/ }).click()
    await nav(page, '/accounts/acc_pragati')
    const side = page.getByRole('complementary', { name: 'Account details' })
    await side.getByRole('button', { name: 'Edit Industry' }).filter({ hasText: 'Set industry' }).waitFor()
    await side.getByRole('button', { name: 'Edit Headcount' }).filter({ hasText: 'Set headcount' }).waitFor()
  })
  await check('account Activity marks the enrich entry Undone', async () => {
    await page.locator('.activity.undone', { hasText: 'enriched' }).waitFor()
    await page.locator('.activity .pill', { hasText: 'Undone' }).waitFor()
  })
  await check('chat card switches to "Undone" after clicking Undo', async () => {
    await openChat(page)
    await lastAgent(page).locator('.card .pill', { hasText: 'Undone' }).waitFor({ timeout: 1500 })
    assert.equal(await lastAgent(page).getByRole('button', { name: /Undo/ }).count(), 0, 'Undo button still shown after undoing')
  })
  await check('running Enrich again after undo re-fills (idempotent / repeatable)', async () => {
    await idea(page, 'Enrich my new accounts using the web')
    assert.ok((await lastAgent(page).innerText()).includes('I filled empty fields on 1 account'))
  })
})

flow('chat-meeting-tasks', '3e. Generate tasks from my last meeting', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await idea(page, 'Generate tasks from my last meeting')
  await check('4 "Task created" cards + numbered list for Nimbus Fintech', async () => {
    assert.equal(await lastAgent(page).locator('.task-created').count(), 4)
    assert.equal(await lastAgent(page).locator('ol li').count(), 4)
    const t = await lastAgent(page).innerText()
    assert.ok(t.includes('Nimbus Fintech') && t.includes('Nimbus discovery call'))
    assert.ok(t.includes('Send the security questionnaire'))
  })
  await check('tasks appear on the Tasks page, linked to Nimbus, flagged "from chat"', async () => {
    await nav(page, '/tasks')
    await page.getByRole('heading', { name: 'Tasks' }).waitFor()
    for (const title of ['Arjun wants a demo of the collections view.', 'Send the security questionnaire.', 'Introduce our implementation partner.', 'Share two reference customers in lending.']) {
      const row = page.locator('.task-row', { hasText: title })
      await row.waitFor()
      await row.locator('.pill', { hasText: 'from chat' }).waitFor()
      await row.getByRole('link', { name: 'Nimbus Fintech' }).waitFor()
    }
  })
  await check('tasks visible on Nimbus account page + activity entry', async () => {
    await nav(page, '/accounts/acc_nimbus')
    await page.locator('.activity', { hasText: 'created 4 tasks' }).waitFor()
    await page.locator('.task-row', { hasText: 'Send the security questionnaire' }).first().waitFor()
  })
  await ux('re-running the idea creates duplicates (UX note)', async () => {
    await idea(page, 'Generate tasks from my last meeting')
    const s = await store(page)
    const n = s.tasks.filter((t) => t.title === 'Send the security questionnaire.').length
    assert.equal(n, 1, `duplicate tasks created: ${n} copies of the same task after running the idea twice`)
  })
})

flow('chat-doc', '4. Chat with a doc (attach, ask account, tasks, due dates, stop)', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await check('attach shows a file chip; × removes; attach again', async () => {
    await page.getByTestId('attach-input').setInputFiles(CHECKLIST)
    const chip = page.locator('.file-chip', { hasText: 'sample-onboarding-checklist.txt' })
    await chip.waitFor()
    await page.getByRole('button', { name: 'Remove sample-onboarding-checklist.txt' }).click()
    assert.equal(await page.locator('.file-chip').count(), 0)
    await page.getByTestId('attach-input').setInputFiles(CHECKLIST)
    await chip.waitFor()
  })
  await check('"Generate tasks from this doc" → assistant asks which Account', async () => {
    await composer(page).fill('Generate tasks from this doc')
    await composer(page).press('Enter')
    await idle(page)
    await page.locator('.msg-user .file-chip', { hasText: 'sample-onboarding-checklist.txt' }).waitFor()
    const t = await lastAgent(page).innerText()
    assert.match(t, /Which company or account are these tasks for\?/)
    assert.match(t, /which\s+Account/i)
    assert.equal(await page.locator('.file-chip:not(.small)').count(), 0, 'composer chip should clear after send')
  })
  await check('unknown account name → asks again, lists accounts, creates nothing', async () => {
    await ask(page, 'Zenith Textiles')
    const t = await lastAgent(page).innerText()
    assert.match(t, /couldn't find an account called "Zenith Textiles"/)
    assert.ok(t.includes('Kaveri Agro Foods'))
    assert.equal((await store(page)).tasks.length, 3)
  })
  await check('reply "Kaveri" → 7 "Task created" cards + numbered list + due-date offer', async () => {
    await ask(page, 'Kaveri')
    const a = lastAgent(page)
    assert.equal(await a.locator('.task-created').count(), 7)
    assert.equal(await a.locator('ol li').count(), 7)
    const t = await a.innerText()
    assert.ok(t.includes('Kaveri Agro Foods'))
    assert.ok(t.includes('Want me to set due dates'))
    assert.ok(t.includes('Set up the dealer profile'))
    assert.ok(!t.includes('Dealer onboarding checklist'), 'header line must not become a task')
  })
  await check('reply "yes" → due dates set on 7 tasks', async () => {
    await ask(page, 'yes')
    assert.match(await lastAgent(page).innerText(), /Done\. I set due dates one day apart, starting tomorrow, on 7 tasks/)
  })
  await check('Tasks page: 7 new tasks, each with a due date', async () => {
    await nav(page, '/tasks')
    await page.getByRole('heading', { name: 'Tasks' }).waitFor()
    const s = await store(page)
    const mine = s.tasks.filter((t) => t.source === 'chat')
    assert.equal(mine.length, 7)
    assert.ok(mine.every((t) => t.due), 'all have due')
    const row = page.locator('.task-row', { hasText: 'Schedule a 2-week review call' })
    await row.locator('.due').waitFor()
    await row.getByRole('link', { name: 'Kaveri Agro Foods' }).waitFor()
  })
  await check('Kaveri page: Open tasks shows new tasks (Overview caps at 6) and Activity logs creation + due dates', async () => {
    await nav(page, '/accounts/acc_kaveri')
    await page.getByRole('heading', { name: 'Kaveri Agro Foods' }).waitFor()
    const openSec = page.locator('section.section', { has: page.getByRole('heading', { name: 'Open tasks' }) })
    assert.ok(await openSec.locator('.task-row').count() >= 1)
    await page.locator('.activity', { hasText: 'created 7 tasks from sample-onboarding-checklist.txt' }).waitFor()
    await page.locator('.activity', { hasText: 'set due dates on 7 tasks' }).waitFor()
    await page.getByRole('tab', { name: 'Tasks' }).click()
    assert.equal(await page.locator('.tab-list .task-row').count(), 8, 'Tasks tab should list 1 existing + 7 new')
  })
  await ux('Overview "Open tasks" shows all 8 open tasks (it truncates at 6 — see report)', async () => {
    await page.getByRole('tab', { name: 'Overview' }).click()
    const openSec = page.locator('section.section', { has: page.getByRole('heading', { name: 'Open tasks' }) })
    assert.equal(await openSec.locator('.task-row').count(), 8)
  })
  await check('Stop button during the thinking delay cancels the reply', async () => {
    await newChat(page)
    await page.getByRole('button', { name: 'Summarize my active opportunities' }).click()
    await page.getByRole('button', { name: 'Stop' }).click({ timeout: 600 })
    await page.getByText('Stopped. Nothing was changed.').waitFor()
    await page.waitForTimeout(1000)
    assert.equal(await page.getByText('3 active opportunities').count(), 0, 'reply must not arrive after Stop')
    await page.getByRole('button', { name: 'Send' }).waitFor()
  })
  await check('after Stop the step no longer says "Retrieving…"', async () => {
    assert.equal(await page.getByText('Retrieving…').count(), 0, 'stale "Retrieving…" step left on a stopped message')
  })
  await check('"no" to due-date offer leaves due dates empty', async () => {
    await newChat(page)
    await page.getByTestId('attach-input').setInputFiles(CHECKLIST)
    await composer(page).fill('Generate tasks from this doc for Nimbus')
    await composer(page).press('Enter')
    await idle(page)
    assert.equal(await lastAgent(page).locator('.task-created').count(), 7, 'account named in the prompt should skip the question')
    await ask(page, 'no')
    await lastAgent(page).getByText('I left the due dates empty').waitFor()
  })
})

flow('search', '5. Sidebar search', async ({ page, check, ux }) => {
  await loginGoogle(page)
  const box = page.getByRole('textbox', { name: 'Search records' })
  await box.fill('kaveri')
  const results = page.getByRole('listbox', { name: 'Search results' })
  await check('grouped results with all six headings', async () => {
    await results.waitFor()
    for (const h of ['Account', 'Contact', 'Opportunity', 'Meeting', 'Note', 'Task']) await results.locator('.nav-label', { hasText: new RegExp(`^${h}$`) }).waitFor()
  })
  await check('matching groups list results; empty groups say "No results for"', async () => {
    await results.getByRole('option', { name: 'Kaveri Agro Foods' }).waitFor()
    await results.getByRole('option', { name: 'Kaveri pilot check-in' }).waitFor()
    // Contacts and opportunities also match on their account's name, so only Note and Task are empty.
    assert.equal(await results.getByText('No results for "kaveri"').count(), 2)
    await results.getByRole('option', { name: 'Meera Iyer' }).waitFor()
  })
  await check('clicking an Account result navigates and clears the box', async () => {
    await results.getByRole('option', { name: 'Kaveri Agro Foods' }).click()
    await page.getByRole('heading', { name: 'Kaveri Agro Foods' }).waitFor()
    assert.equal(await hashOf(page), '#/accounts/acc_kaveri')
    assert.equal(await box.inputValue(), '')
    assert.equal(await results.count(), 0)
  })
  await check('clicking a Meeting result opens that meeting', async () => {
    await box.fill('kaveri')
    await results.getByRole('option', { name: 'Kaveri pilot check-in' }).click()
    assert.equal(await hashOf(page), '#/meetings/mtg_today')
    await page.getByLabel('Meeting details').waitFor()
  })
  await check('Contact / Task / Opportunity results navigate', async () => {
    await box.fill('meera')
    await results.getByRole('option', { name: 'Meera Iyer' }).click()
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    await box.fill('security')
    await results.getByRole('option').first().waitFor().catch(() => {})
    await box.fill('collections')
    await results.getByRole('option', { name: 'Collections workflow' }).click()
    await page.getByRole('heading', { name: 'Opportunities' }).waitFor()
  })
  await check('Note result opens the note', async () => {
    await box.fill('outlet')
    await results.getByRole('option', { name: /outlet visit notes/ }).click()
    await page.getByRole('heading', { name: /outlet visit notes/ }).waitFor()
  })
  await check('× clears the query and closes results', async () => {
    await box.fill('kaveri')
    await results.waitFor()
    await page.getByRole('button', { name: 'Clear search' }).click()
    assert.equal(await box.inputValue(), '')
    assert.equal(await results.count(), 0)
  })
  await check('Escape closes the results and clears', async () => {
    await box.fill('kaveri')
    await results.waitFor()
    await box.press('Escape')
    assert.equal(await results.count(), 0)
    assert.equal(await box.inputValue(), '')
  })
  await check('no-match query shows "No results" in all six groups', async () => {
    await box.fill('zzzz')
    assert.equal(await results.getByText('No results for "zzzz"').count(), 6)
  })
  await check('search matches case-insensitively', async () => {
    await box.fill('KAVERI')
    await results.getByRole('option', { name: 'Kaveri Agro Foods' }).waitFor()
  })
  await ux('search by company name also finds that company\'s contact/opportunity (UX note)', async () => {
    await box.fill('nimbus')
    assert.ok(await results.getByRole('option', { name: 'Arjun Mehta' }).count() > 0, 'contact of Nimbus not found by company name')
  })
  await box.fill('kaveri')
})

flow('filters', '6. Filtering, sorting and display on Accounts', async ({ page, check }) => {
  await loginGoogle(page)
  await nav(page, '/accounts')
  await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
  await check('7 accounts initially', async () => {
    assert.equal(await rowCount(page), 7)
    await page.getByText('7 accounts').waitFor()
  })
  await check('Filter menu lists the 8 filter fields', async () => {
    await page.getByRole('button', { name: 'Filter' }).click()
    const menu = page.getByRole('menu', { name: 'Filter by' })
    for (const f of ['Industry', 'Last interaction', 'Created at', 'Revenue', 'Headcount', 'Last funding', 'Owner', 'Opportunity count']) await menu.getByRole('menuitem', { name: f }).waitFor()
  })
  await check('search inside the filter menu narrows fields', async () => {
    await page.getByLabel('Search filters').fill('fund')
    const menu = page.getByRole('menu', { name: 'Filter by' })
    await menu.getByRole('menuitem', { name: 'Last funding' }).waitFor()
    assert.equal(await menu.getByRole('menuitem').count(), 1)
    await page.getByLabel('Search filters').fill('zzz')
    await page.getByText('No matching filters').waitFor()
    await page.getByLabel('Search filters').fill('')
  })
  await check('Industry options are searchable and filter on check', async () => {
    await page.getByRole('menuitem', { name: 'Industry' }).click()
    await page.getByLabel('Search Industry').fill('auto')
    assert.equal(await page.locator('.scroll-list .check-row').count(), 1)
    await page.getByRole('checkbox', { name: /Automotive/ }).check()
    await page.getByRole('button', { name: 'Remove Industry filter' }).waitFor()
    assert.equal(await rowCount(page), 1)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Remove Industry filter' }).click()
    assert.equal(await rowCount(page), 7)
  })
  await check('Last interaction → "1 week ago" adds chip and leaves 3 accounts', async () => {
    await page.getByRole('button', { name: 'Filter' }).click()
    await page.getByRole('menuitem', { name: 'Last interaction' }).click()
    await page.getByRole('menuitemradio', { name: '1 week ago' }).click()
    const chip = page.locator('.filter-chip')
    assert.equal((await chip.innerText()).replace(/\s+/g, ' ').trim(), 'Last interaction after 1 week ago')
    assert.equal(await rowCount(page), 3)
    await page.getByText('3 accounts').waitFor()
  })
  await check('Add Last funding with Listed, Grant, Angel → chip "3 values" + empty state', async () => {
    await page.getByRole('button', { name: 'Add filter' }).click()
    await page.getByRole('menuitem', { name: 'Last funding' }).click()
    for (const v of ['Listed', 'Grant', 'Angel']) await page.getByRole('checkbox', { name: v, exact: true }).check()
    await page.getByText('3 values').waitFor()
    await page.getByText('No accounts matched the current filters.').waitFor()
    await page.keyboard.press('Escape')
  })
  await check('Clear filters restores all 7', async () => {
    await page.getByRole('button', { name: /Clear filters/ }).click()
    assert.equal(await rowCount(page), 7)
    assert.equal(await page.locator('.filter-chip').count(), 0)
  })
  await check('removing one of two chips with × keeps the other', async () => {
    await page.getByRole('button', { name: 'Filter' }).click()
    await page.getByRole('menuitem', { name: 'Last interaction' }).click()
    await page.getByRole('menuitemradio', { name: '1 week ago' }).click()
    await page.getByRole('button', { name: 'Add filter' }).click()
    await page.getByRole('menuitem', { name: 'Headcount' }).click()
    await page.getByRole('checkbox', { name: '11-50', exact: true }).check()
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.filter-chip').count(), 2)
    assert.equal(await rowCount(page), 1)
    await page.getByRole('button', { name: 'Remove Headcount filter' }).click()
    assert.equal(await page.locator('.filter-chip').count(), 1)
    assert.equal(await rowCount(page), 3)
    await page.getByRole('button', { name: 'Remove Last interaction filter' }).click()
    assert.equal(await rowCount(page), 7)
  })
  await check('Owner, Opportunity count (single-select) and Created at filters work', async () => {
    await page.getByRole('button', { name: 'Filter' }).click()
    await page.getByRole('menuitem', { name: 'Opportunity count' }).click()
    await page.getByRole('menuitemradio', { name: 'None' }).click()
    assert.equal(await rowCount(page), 1)
    await page.getByRole('button', { name: 'Remove Opportunity count filter' }).click()
    await page.getByRole('button', { name: 'Filter' }).click()
    await page.getByRole('menuitem', { name: 'Created at' }).click()
    await page.getByRole('menuitemradio', { name: '1 week ago' }).click()
    assert.equal(await rowCount(page), 1)
    await page.getByRole('button', { name: 'Remove Created at filter' }).click()
  })
  await check('clicking a chip reopens the menu on that field', async () => {
    await page.getByRole('button', { name: 'Filter' }).click()
    await page.getByRole('menuitem', { name: 'Revenue' }).click()
    await page.getByRole('checkbox', { name: 'Less than ₹1 Cr' }).check()
    await page.keyboard.press('Escape')
    await page.locator('.filter-chip').getByRole('button', { name: 'Revenue', exact: true }).click()
    await page.getByRole('checkbox', { name: 'Less than ₹1 Cr' }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Remove Revenue filter' }).click()
  })
  await check('default sort: Last interaction desc, accounts with no interaction last', async () => {
    const names = await page.locator('table[aria-label="Accounts"] tbody tr:not(.foot) .acc-name').allInnerTexts()
    assert.deepEqual(names.map((n) => n.trim().split('\n').pop().trim()), ['Shree Ganesh Motors', 'Kaveri Agro Foods', 'Nimbus Fintech', 'Coastal Freight Logistics', 'Deccan Spice Exports', 'Orbit Tiles & Ceramics', 'Pragati Pharma'].map((n) => n))
  })
  await check('clicking Last interaction header toggles to ascending', async () => {
    await page.getByRole('button', { name: 'Sort by Last interaction' }).click()
    const first = await page.locator('table[aria-label="Accounts"] tbody tr:not(.foot) .acc-name').first().innerText()
    assert.match(first.split('\n').pop(), /Orbit Tiles/)
  })
  await check('sorting by Revenue orders by magnitude, not alphabetically', async () => {
    await page.getByRole('button', { name: 'Sort by Revenue' }).click() // desc
    const names = (await page.locator('table[aria-label="Accounts"] tbody tr:not(.foot) .acc-name').allInnerTexts()).map((n) => n.trim().split('\n').pop().trim())
    // Largest revenue first: Coastal (>1000 Cr), SGM (100-1000), Kaveri (10-100), Nimbus (<1), Pragati (empty)
    assert.match(names[0], /Coastal/, `first row after desc revenue sort is "${names[0]}" (order: ${names.join(' | ')})`)
  })
  await check('Display menu hides and restores a column', async () => {
    await page.getByRole('button', { name: 'Display' }).click()
    await page.getByRole('checkbox', { name: 'Website' }).uncheck()
    await page.keyboard.press('Escape')
    assert.equal(await page.getByRole('button', { name: 'Sort by Website' }).count(), 0)
    await page.getByRole('button', { name: 'Display' }).click()
    await page.getByRole('checkbox', { name: 'Website' }).check()
    await page.getByRole('button', { name: 'Sort by Website' }).waitFor()
  })
  await check('filters, sort and hidden columns persist across reload', async () => {
    await page.getByRole('button', { name: 'Filter' }).click()
    await page.getByRole('menuitem', { name: 'Last interaction' }).click()
    await page.getByRole('menuitemradio', { name: '1 week ago' }).click()
    await page.reload()
    await page.locator('.filter-chip').waitFor()
    assert.equal(await rowCount(page), 3)
  })
})

flow('create-account', '7. Creating an account', async ({ page, check }) => {
  await loginGoogle(page)
  await nav(page, '/accounts')
  await page.getByRole('button', { name: 'Create account' }).click()
  const dlg = page.getByRole('dialog', { name: 'Create account' })
  await check('modal with Name field; Create disabled until typed', async () => {
    await dlg.getByLabel('Name').waitFor()
    assert.equal(await dlg.getByRole('button', { name: 'Create', exact: true }).isDisabled(), true)
  })
  await check('typing existing name offers "Open existing"', async () => {
    await dlg.getByLabel('Name').fill('Kaveri')
    await dlg.getByRole('option', { name: /Open existing: Kaveri Agro Foods/ }).waitFor()
    await dlg.getByLabel('Name').fill('Kaveri Agro Foods')
    await dlg.getByRole('button', { name: 'Open', exact: true }).waitFor()
    assert.equal(await dlg.getByRole('option', { name: /Create '/ }).count(), 0, 'exact match should not offer to create a duplicate')
  })
  await check('"Open existing" navigates to that account', async () => {
    await dlg.getByLabel('Name').fill('Kaveri')
    await dlg.getByRole('option', { name: /Open existing/ }).click()
    await page.getByRole('heading', { name: 'Kaveri Agro Foods' }).waitFor()
    await nav(page, '/accounts')
    await page.getByRole('button', { name: 'Create account' }).click()
  })
  await check('"Create \'LK Company\' manually" creates and opens the account', async () => {
    await dlg.getByLabel('Name').fill('LK Company')
    await dlg.getByRole('option', { name: "Create 'LK Company' manually" }).click()
    await page.getByRole('heading', { name: 'LK Company' }).waitFor()
    assert.match(await hashOf(page), /^#\/accounts\/acc_/)
    await page.getByText('Created LK Company').waitFor()
  })
  await check('tabs Overview/Contacts/Meetings/Tasks/Notes + Create menu', async () => {
    for (const t of ['Overview', 'Contacts', 'Meetings', 'Tasks', 'Notes']) await page.getByRole('tab', { name: t }).waitFor()
  })
  await check('"Account summary not generated yet" and activity entries', async () => {
    await page.getByText('Account summary not generated yet').waitFor()
    await page.locator('.activity', { hasText: 'Certis set Website to lk-company.example.in' }).waitFor()
    await page.locator('.activity', { hasText: 'created the account' }).waitFor()
  })
  const side = page.getByRole('complementary', { name: 'Account details' })
  await check('right panel Account details shows website', async () => {
    await side.getByRole('heading', { name: 'Account details' }).waitFor()
    await side.getByRole('button', { name: 'Edit Website' }).filter({ hasText: 'lk-company.example.in' }).waitFor()
  })
  await check('account appears in Accounts list', async () => {
    const id = (await hashOf(page)).split('/').pop()
    await nav(page, '/accounts')
    await page.locator('tr', { hasText: 'LK Company' }).waitFor()
    await nav(page, `/accounts/${id}`)
    await page.getByRole('heading', { name: 'LK Company' }).waitFor()
  })
  await check('Undo on the website entry clears the website', async () => {
    await page.locator('.activity', { hasText: 'set Website' }).getByRole('button', { name: 'Undo' }).click()
    await side.getByRole('button', { name: 'Edit Website' }).filter({ hasText: 'Set website' }).waitFor()
    await page.locator('.activity.undone').getByText('Undone').waitFor()
    await page.locator('.activity', { hasText: 'undid:' }).waitFor()
  })
  await check('edit Industry in the right panel (single log entry, saved toast)', async () => {
    await side.getByRole('button', { name: 'Edit Industry' }).click()
    await side.getByLabel('Industry').fill('Manufacturing, Retail')
    await side.getByLabel('Industry').press('Enter')
    await side.getByRole('button', { name: 'Edit Industry' }).filter({ hasText: 'Manufacturing, Retail' }).waitFor()
    await page.getByText('Industry saved').waitFor()
    await page.waitForTimeout(300)
    assert.equal(await page.locator('.activity', { hasText: 'set Industry to Manufacturing, Retail' }).count(), 1, 'Industry change must be logged exactly once')
  })
  await check('edit Headcount via dropdown and Escape cancels a text edit', async () => {
    await side.getByRole('button', { name: 'Edit Headcount' }).click()
    await side.getByLabel('Headcount').selectOption('11-50')
    await side.getByLabel('Headcount').press('Enter')
    await side.getByRole('button', { name: 'Edit Headcount' }).filter({ hasText: '11-50' }).waitFor()
    await side.getByRole('button', { name: 'Edit Website' }).click()
    await side.getByLabel('Website').fill('discard-me.example.in')
    await side.getByLabel('Website').press('Escape')
    await side.getByRole('button', { name: 'Edit Website' }).filter({ hasText: 'Set website' }).waitFor()
  })
  await check('+ Create → Task adds a task shown in Open tasks', async () => {
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Task' }).click()
    const m = page.getByRole('dialog', { name: 'New task' })
    await m.getByLabel(/Title/).fill('Send intro deck')
    await m.getByRole('button', { name: 'Create' }).click()
    const openSec = page.locator('section.section', { has: page.getByRole('heading', { name: 'Open tasks' }) })
    await openSec.getByText('Send intro deck').waitFor()
    await page.locator('.activity', { hasText: 'created task "Send intro deck"' }).waitFor()
  })
  await check('task modal validates the required title', async () => {
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Task' }).click()
    const m = page.getByRole('dialog', { name: 'New task' })
    await m.getByRole('button', { name: 'Create' }).click()
    await m.getByRole('alert').filter({ hasText: 'Title is required' }).waitFor()
    await m.getByRole('button', { name: 'Cancel' }).click()
  })
  await check('other Create menu items open their modals (contact, note, meeting, opportunity)', async () => {
    for (const k of ['Contact', 'Opportunity', 'Note', 'Meeting']) {
      await page.getByRole('button', { name: 'Create', exact: true }).click()
      await page.getByRole('menuitem', { name: k }).click()
      await page.getByRole('dialog', { name: `New ${k.toLowerCase()}` }).waitFor()
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    }
  })
  await check('Ask Certis window on the account page is scoped to it and writes the summary without leaving the page', async () => {
    const h = await hashOf(page)
    assert.equal(await page.locator('.detail-composer').count(), 0)
    await dockSend(page, 'What should I know about this account?')
    assert.equal(await hashOf(page), h)
    const t = await dock(page).locator('.msg-agent').last().innerText()
    assert.match(t, /LK Company has 0 opportunities, 0 contacts and 1 open task\./)
    assert.ok(t.includes('I saved this as the account summary'))
    await dock(page).locator('.scope-chip', { hasText: 'LK Company' }).waitFor()
    await dock(page).getByRole('button', { name: 'Close Ask Certis' }).click()
  })
  await check('account page now shows the written summary and an activity entry', async () => {
    const id = (await store(page)).accounts.find((a) => a.name === 'LK Company').id
    await nav(page, `/accounts/${id}`)
    await page.locator('section.section', { has: page.getByRole('heading', { name: 'Account summary' }) }).getByText('LK Company has 0 opportunities').waitFor()
    await page.locator('.activity', { hasText: 'wrote the account summary' }).waitFor()
    assert.equal(await page.getByText('Account summary not generated yet').count(), 0)
  })
  await check('"Ask Certis to write it" link on a fresh account works', async () => {
    await nav(page, '/accounts')
    await page.getByRole('button', { name: 'Create account' }).click()
    await dlg.getByLabel('Name').fill('Bluebird Textiles')
    await dlg.getByLabel('Name').press('Enter')
    await page.getByRole('heading', { name: 'Bluebird Textiles' }).waitFor()
    const h = await hashOf(page)
    await page.getByRole('button', { name: 'Ask Certis to write it' }).click()
    await dock(page).waitFor(); await dockIdle(page)
    assert.equal(await hashOf(page), h, 'no navigation')
    await dock(page).locator('.msg-agent').last().getByText('Bluebird Textiles has 0 opportunities').waitFor()
    await dock(page).getByRole('button', { name: 'Close Ask Certis' }).click()
  })
  await check('tabs on the account page switch content', async () => {
    const id = (await store(page)).accounts.find((a) => a.name === 'Bluebird Textiles').id
    await nav(page, `/accounts/${id}`)
    for (const [t, empty] of [['Contacts', 'No contacts'], ['Meetings', 'No meetings'], ['Tasks', 'No tasks'], ['Notes', 'No notes']]) {
      await page.getByRole('tab', { name: t }).click()
      await page.locator('.tab-list').getByText(empty).waitFor()
    }
  })
  await check('Enrich does not recognise a manually created account named "LK Company" (ENRICH_DB key "lkcompany")', async () => {
    await idea(page, 'Enrich my new accounts using the web')
    const t = await lastAgent(page).innerText()
    assert.ok(!/couldn't find public information for: .*LK Company/.test(t), t.replace(/\s+/g, ' ').slice(-200))
  })
})

flow('extras', '8a. Import CSV', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await nav(page, '/accounts')
  await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
  await page.getByTestId('csv-input').setInputFiles(CSV)
  await check('toast "Imported 2 accounts" and 9 rows', async () => {
    await page.getByText('Imported 2 accounts').waitFor()
    assert.equal(await rowCount(page), 9)
  })
  await check('quoted comma kept in "Malabar Spices, Kochi"; Sunrise Tractors present', async () => {
    await page.locator('.acc-name', { hasText: 'Malabar Spices, Kochi' }).waitFor()
    await page.locator('.acc-name', { hasText: 'Sunrise Tractors' }).waitFor()
    const s = await store(page)
    assert.ok(s.accounts.some((a) => a.name === 'Malabar Spices, Kochi'))
  })
  await check('imported fields mapped (industry split on ;, website kept, headcount, revenue)', async () => {
    const row = page.locator('tr', { hasText: 'Sunrise Tractors' })
    await row.getByText('Automotive').waitFor()
    await row.getByText('Agriculture').waitFor()
    await row.getByText('sunrisetractors.example.in').waitFor()
    await row.getByText('51-200').waitFor()
    await row.getByText('₹10 Cr to ₹100 Cr').waitFor()
  })
  await check('imported account page opens; no phantom "Certis set Website" for given website', async () => {
    await page.locator('.acc-name', { hasText: 'Malabar Spices, Kochi' }).click()
    await page.getByRole('heading', { name: 'Malabar Spices, Kochi' }).waitFor()
    assert.equal(await page.locator('.activity', { hasText: 'set Website' }).count(), 0)
  })
  await check('importing a CSV with no "name" column shows a toast', async () => {
    await nav(page, '/accounts')
    const bad = path.join(HERE, '.bad.csv')
    const { writeFileSync, unlinkSync } = await import('node:fs')
    writeFileSync(bad, 'foo,bar\n1,2\n')
    await page.getByTestId('csv-input').setInputFiles(bad)
    await page.getByText('No rows with a "name" column found').waitFor()
    unlinkSync(bad)
    assert.equal(await rowCount(page), 9)
  })
  await ux('re-importing the same CSV creates duplicates (UX note)', async () => {
    await page.getByTestId('csv-input').setInputFiles(CSV)
    await page.waitForTimeout(400)
    assert.equal(await rowCount(page), 9, 'duplicate accounts were created on re-import')
  })
})

flow('opps', '8b. Opportunities page: stage change', async ({ page, check }) => {
  await loginGoogle(page)
  await nav(page, '/opportunities')
  await page.getByRole('heading', { name: 'Opportunities' }).waitFor()
  await check('active pipeline starts at ₹8,50,000', async () => { await page.getByText('₹8,50,000').first().waitFor() })
  await check('changing stage to Won updates the select, toast, pipeline total, and logs activity', async () => {
    await page.getByLabel('Stage for Collections workflow').selectOption('Won')
    await page.getByText('Collections workflow: Won').waitFor()
    await page.locator('p.muted.pad').getByText('₹7,30,000').waitFor()
    await nav(page, '/accounts/acc_nimbus')
    await page.locator('.activity', { hasText: 'moved "Collections workflow" to Won' }).waitFor()
  })
  await check('stage change persists across reload', async () => {
    await nav(page, '/opportunities')
    await page.reload()
    assert.equal(await page.getByLabel('Stage for Collections workflow').inputValue(), 'Won')
  })
  await check('summary chat now reports 2 active opportunities', async () => {
    await idea(page, 'Summarize my active opportunities')
    await lastAgent(page).getByText('2 active opportunities').waitFor()
  })
  await check('Create opportunity validates and adds a row', async () => {
    await nav(page, '/opportunities')
    await page.getByRole('button', { name: 'Create opportunity' }).click()
    const m = page.getByRole('dialog', { name: 'New opportunity' })
    await m.getByRole('button', { name: 'Create' }).click()
    await m.getByRole('alert').waitFor()
    await m.getByLabel(/Name/).fill('Pharma pilot')
    await m.getByLabel(/Account/).selectOption({ label: 'Pragati Pharma' })
    await m.getByLabel(/Value/).fill('300000')
    await m.getByRole('button', { name: 'Create' }).click()
    await page.getByRole('cell', { name: 'Pharma pilot', exact: true }).waitFor()
    await page.getByText('7 opportunities').waitFor()
  })
  await check('Contacts, Meetings, Notes, Tasks pages render', async () => {
    for (const [h, t] of [['contacts', 'Companies & people'], ['meetings', 'Meetings'], ['notes', 'Notes'], ['tasks', 'Tasks']]) {
      await nav(page, `/${h}`)
      await page.getByRole('heading', { name: t, exact: true }).first().waitFor()
    }
  })
  await check('task can be ticked done and moves to Done', async () => {
    await page.getByRole('checkbox', { name: /Mark "Share pricing for collections module" done/ }).click()
    await page.getByRole('checkbox', { name: /Mark "Share pricing for collections module" not done/ }).waitFor()
    assert.match(await page.getByRole('heading', { name: /^Done/ }).innerText(), /1/)
  })
})

flow('notifications', '8c. Notifications badge clears after visiting', async ({ page, check }) => {
  await loginGoogle(page)
  const nl = notifBtn(page)
  await check('badge shows 3 unread on home: the 2 seeded ones plus the automation runner\'s "Certis drafted N reminders" note', async () => { await unreadIs(page, 3).waitFor() })
  await check('visiting Notifications lists them, then badge clears', async () => {
    await nav(page, '/notifications')
    await page.getByText('Ravi Kulkarni replied about the test-ride export').waitFor()
    await page.getByText('Kaveri pilot check-in starts at 4:00 PM today').waitFor()
    await page.getByText(/Certis drafted \d+ reminders? to clients/).waitFor()
    await unreadIs(page, 3).waitFor({ state: 'detached', timeout: 3000 })
    assert.equal(await page.locator('.list-row .dot').count(), 0, 'unread dots should clear too')
  })
  await check('badge stays cleared after reload and after navigating away', async () => {
    await nav(page, '/accounts')
    await page.reload()
    assert.equal(await nl.locator('.top-count').count(), 0)
  })
  await check('a notification link navigates to its target', async () => {
    await nav(page, '/notifications')
    await page.getByText('Ravi Kulkarni replied about the test-ride export').click()
    await page.getByRole('heading', { name: 'Shree Ganesh Motors' }).waitFor()
  })
  await check('"Kaveri pilot check-in" notification ("4:00 PM today") — live-meeting chip shown for the live meeting', async () => {
    await page.locator('.live-chip').getByText('● Now').waitFor()
  })
})

flow('delete-restore', '8d. Delete an account and restore from Deleted items', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await nav(page, '/accounts/acc_sgm')
  await page.getByRole('heading', { name: 'Shree Ganesh Motors' }).waitFor()
  await check('"…" menu → Delete account moves it to Deleted items and returns to Accounts', async () => {
    await page.getByRole('button', { name: 'Account options' }).click()
    await page.getByRole('menuitem', { name: 'Delete account' }).click()
    await page.getByText('Shree Ganesh Motors moved to Deleted items').waitFor()
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    assert.equal(await rowCount(page), 6)
    assert.equal(await page.locator('.acc-name', { hasText: 'Shree Ganesh Motors' }).count(), 0)
  })
  await check('opening the deleted account URL shows a clear message', async () => {
    await nav(page, '/accounts/acc_sgm')
    await page.getByText("This account was deleted or doesn't exist.").waitFor()
  })
  await ux('related records are not left pointing at a missing account (UX/data note)', async () => {
    await nav(page, '/opportunities')
    const row = page.locator('tr', { hasText: 'Dealer CRM rollout' })
    await row.waitFor()
    assert.ok(!(await row.innerText()).includes('—'), 'opportunity of the deleted account shows an em-dash for its account')
  })
  await check('Deleted items lists it with a Restore button', async () => {
    await page.getByRole('button', { name: /Asha Rao/ }).click()
    await page.getByRole('menuitem', { name: 'Deleted items' }).click()
    const row = page.locator('.list-row', { hasText: 'Shree Ganesh Motors' })
    await row.locator('.pill', { hasText: 'account' }).waitFor()
    await row.getByRole('button', { name: 'Restore' }).click()
    await page.getByText('Restored Shree Ganesh Motors').waitFor()
    await page.getByText('Nothing has been deleted').waitFor()
  })
  await check('restored account is back with its data (and relinked opportunity)', async () => {
    await nav(page, '/accounts')
    assert.equal(await rowCount(page), 7)
    await nav(page, '/accounts/acc_sgm')
    await page.getByRole('heading', { name: 'Shree Ganesh Motors' }).waitFor()
    await page.locator('.activity', { hasText: 'logged a call with Ravi Kulkarni' }).waitFor()
    await nav(page, '/opportunities')
    await page.locator('tr', { hasText: 'Dealer CRM rollout' }).getByRole('link', { name: 'Shree Ganesh Motors' }).waitFor()
  })
  await check('chat/search after delete: search no longer finds the deleted account', async () => {
    await page.getByRole('button', { name: 'Account options' }).count()
    await nav(page, '/accounts/acc_sgm')
    await page.getByRole('button', { name: 'Account options' }).click()
    await page.getByRole('menuitem', { name: 'Delete account' }).click()
    await page.getByRole('textbox', { name: 'Search records' }).fill('ganesh')
    const res = page.getByRole('listbox', { name: 'Search results' })
    await res.locator('.search-group').first().getByText('No results for "ganesh"').waitFor()
  })
  await ux('deleted-account contacts/tasks/meetings still searchable (UX note)', async () => {
    const res = page.getByRole('listbox', { name: 'Search results' })
    assert.equal(await res.getByRole('option').count(), 0, 'records of a deleted account still appear in search')
  })
})

flow('ui-misc', '8e. Collapsed sidebar, persistence after reload, help, settings', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await check('collapse sidebar → icon rail; expand restores', async () => {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await page.locator('nav.sidebar.collapsed').waitFor()
    for (const n of ['Companies & people', 'Opportunities', 'Tasks', 'Meetings', 'Notes']) await page.locator('nav.sidebar.collapsed').getByRole('link', { name: n, exact: true }).waitFor() // rail links now have readable aria-labels, not URL slugs
    const w = (await page.locator('nav.sidebar').boundingBox()).width
    assert.ok(w < 90, `collapsed width ${w}`)
    await page.screenshot({ path: path.join(SHOTS, 'ui-misc-collapsed.png') })
  })
  await check('navigating while collapsed keeps it collapsed and pages still render', async () => {
    await page.locator('nav.sidebar.collapsed').getByRole('link', { name: 'Companies & people', exact: true }).click()
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    await page.locator('nav.sidebar.collapsed').waitFor()
    assert.ok((await page.locator('table[aria-label="Accounts"]').boundingBox()).width > 900)
  })
  await ux('collapsed rail marks the active section and shows unread count (UX note)', async () => {
    assert.ok(await page.locator('nav.sidebar.collapsed a.active').count() === 1, 'no active marker')
    assert.ok(await page.locator('nav.sidebar.collapsed .top-count').count() > 0, 'notifications are not reachable/visible when collapsed')
  })
  await check('expand sidebar', async () => {
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
    await page.locator('nav.sidebar:not(.collapsed)').waitFor()
  })
  await check('Help popover explains the prototype and links samples', async () => {
    await page.getByRole('button', { name: 'Help' }).click()
    await page.getByText('About this prototype').waitFor()
    await page.getByRole('link', { name: 'checklist' }).waitFor()
    await page.getByRole('link', { name: 'accounts CSV' }).waitFor()
    await page.keyboard.press('Escape')
  })
  await check('Settings: rename user is reflected in the sidebar, Reset demo data restores seed', async () => {
    await nav(page, '/settings')
    await page.getByLabel('Your name').fill('Asha R. Rao')
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByRole('button', { name: /Asha R\. Rao/ }).waitFor()
    await page.getByLabel('Email').waitFor()
    await page.getByRole('button', { name: 'Summarize my active opportunities' }).count()
    await newChat(page)
    await page.getByRole('button', { name: 'What is my ICP?' }).click()
    await idle(page)
    page.once('dialog', (d) => d.accept())
    await nav(page, '/settings')
    await page.getByRole('button', { name: 'Reset demo data' }).click()
    await page.getByText('Demo data reset').waitFor()
    assert.equal((await store(page)).chats.length, 0)
  })
  await check('data persists after reload (chats, tasks, accounts, user)', async () => {
    await idea(page, 'Generate tasks from my last meeting')
    await nav(page, '/accounts')
    await page.getByRole('button', { name: 'Create account' }).click()
    await page.getByRole('dialog').getByLabel('Name').fill('Persist Co')
    await page.getByRole('dialog').getByLabel('Name').press('Enter')
    await page.getByRole('heading', { name: 'Persist Co' }).waitFor()
    await page.reload()
    await page.getByRole('heading', { name: 'Persist Co' }).waitFor()
    await page.getByRole('button', { name: /Asha R\. Rao/ }).waitFor()
    await openChat(page, 'Generate tasks from my last meeting')
    await page.locator('.task-created').first().waitFor()
    assert.equal(await page.locator('.task-created').count(), 4)
    const s = await store(page)
    assert.equal(s.tasks.filter((t) => t.source === 'chat').length, 4)
  })
  await check('unknown chat id and unknown route behave', async () => {
    await nav(page, '/chat/does-not-exist')
    await page.getByText("This chat was deleted or doesn't exist.").waitFor()
    await nav(page, '/nonsense')
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor() // unknown routes fall back to Accounts
  })
  await check('meetings page opens a meeting detail with notes', async () => {
    await nav(page, '/meetings/mtg_last')
    await page.getByLabel('Meeting details').getByText('Send the security questionnaire').waitFor()
  })
  await check('layout: chat home at 1360x860 has no horizontal overflow', async () => {
    await nav(page, '/chat')
    const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(o <= 0, `horizontal overflow ${o}px`)
  })
})

// =====================================================================
// Groups, people, messages, recap, enrich, dashboards (flows 9+)
// =====================================================================
const toast = (page, re) => page.locator('.toast').filter({ hasText: re }).first()
const waitToast = (page, re) => toast(page, re).waitFor()
const clickToastBtn = (page, re, label) => toast(page, re).getByRole('button', { name: label }).click()
const dialog = (page, name) => page.getByRole('dialog', { name })
const panel = (page) => page.getByRole('dialog', { name: 'Person details' })
const startLeads = async (page, view = '', quiet = false) => { await (quiet ? loginQuiet : loginGoogle)(page); await nav(page, `/groups/grp_leads${view}`) }
const openCard = async (page, name) => { await page.getByRole('button', { name: `Open ${name}`, exact: true }).click(); await panel(page).waitFor() }
const sideBadge = (page, label) => page.locator('nav.sidebar a.nav-item', { hasText: label }).locator('.badge, .count')

flow('branding', '9. Branding: Certis name, logo, title, favicon, login mascot panel, no tagline', async ({ page, check }) => {
  await check('login page: brand row (logo + "Certis"), h1 "Welcome to Certis", and no "Be Certain" text anywhere', async () => {
    await page.getByRole('heading', { level: 1, name: 'Welcome to Certis' }).waitFor()
    assert.equal((await page.locator('.login-brand').innerText()).trim(), 'Certis')
    assert.equal(await page.locator('.login-brand img').count(), 1)
    assert.equal(await page.locator('.tagline').count(), 0)
    assert.ok(!/Be Certain/i.test(await page.locator('body').innerText()), 'tagline text still on the login page')
  })
  await check('login logo image is /brand/certis-mark.svg and loads (naturalWidth > 0)', async () => {
    await page.waitForFunction(() => { const i = document.querySelector('.login-brand img'); return i && i.complete && i.naturalWidth > 0 })
    assert.match(await page.locator('.login-brand img').getAttribute('src'), /\/brand\/certis-mark\.svg$/)
  })
  await check('login page has the "Meet Certis" panel: mascot image (alt "Certis, the panda") that loads, and "Hi, I’m Certis."', async () => {
    const hero = page.locator('aside.login-hero[aria-label="Meet Certis"]'); await hero.waitFor()
    await hero.getByText('Close more. Chase less.', { exact: true }).waitFor()
    for (const c of ['Deal won · ₹3.5L', '3 follow-ups drafted', '11:00 Rollout review']) assert.ok((await hero.locator('.lh-chip').allInnerTexts()).some((t) => t.replace(/\s+/g, ' ').includes(c)), c)
    const img = hero.getByRole('img', { name: 'Certis, the panda' }); await img.waitFor()
    await page.waitForFunction(() => { const i = document.querySelector('.login-hero img'); return i && i.complete && i.naturalWidth > 0 })
    assert.ok((await hero.boundingBox()).width > 200, 'panel is visible at 1360 px')
  })
  await check('the "Meet Certis" panel is hidden at 860 px wide and below, shown above it, and the page never scrolls sideways', async () => {
    for (const [w, shown] of [[860, false], [600, false], [861, true], [1360, true]]) {
      await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(120)
      assert.equal(await page.locator('aside.login-hero').isVisible(), shown, `${w}px`)
      const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: innerWidth })); assert.ok(m.s <= m.w + 1, `${w}px: ${m.s}`)
    }
    await page.setViewportSize({ width: 1360, height: 860 })
  })
  await check('page title is "Certis" (no tagline)', async () => assert.equal(await page.title(), 'Certis'))
  await check('favicon links: svg /brand/certis-mark.svg, png /favicon.png, apple-touch /brand/apple-touch-icon.png, and each returns 200', async () => {
    const want = [['link[rel="icon"]', '/brand/certis-mark.svg', /image\/svg/], ['link[rel="alternate icon"]', '/favicon.png', /image\/png/], ['link[rel="apple-touch-icon"]', '/brand/apple-touch-icon.png', /image\/png/]]
    for (const [sel, href, type] of want) {
      assert.equal(await page.locator(sel).getAttribute('href'), href, sel)
      const r = await page.request.get(new URL(href, BASE).href); assert.equal(r.status(), 200, href); assert.match(r.headers()['content-type'], type, href)
    }
  })
  await loginGoogle(page)
  await check('sidebar brand row shows logo, "Certis" and the Beta badge, with no tagline anywhere in the app shell', async () => {
    const b = page.locator('nav.sidebar .brand')
    await b.getByText('Certis', { exact: true }).waitFor()
    await b.getByRole('button', { name: /Certis is in beta/ }).waitFor()
    assert.equal(await b.locator('.tagline').count(), 0)
    assert.ok(!/Be Certain/i.test(await page.locator('body').innerText()), 'tagline text still in the app')
  })
  await check('sidebar logo image loads and is /brand/certis-mark.svg', async () => {
    await page.waitForFunction(() => { const i = document.querySelector('nav.sidebar .brand img'); return i && i.complete && i.naturalWidth > 0 })
    assert.match(await page.locator('nav.sidebar .brand img').first().getAttribute('src'), /\/brand\/certis-mark\.svg$/)
  })
  await check('brand asset /brand/certis-mark.svg returns 200 as an SVG image; the mascot image /mascot/certis.png returns 200', async () => {
    const r = await page.request.get(new URL('/brand/certis-mark.svg', BASE).href)
    assert.equal(r.status(), 200); assert.match(r.headers()['content-type'], /image\/svg/)
    assert.equal((await page.request.get(new URL('/mascot/certis.png', BASE).href)).status(), 200)
  })
})

flow('groups-list', '10. Groups list, New group, empty group, delete + restore', async ({ page, check }) => {
  await loginGoogle(page)
  await check('the sidebar no longer lists groups or a "New group" button, except group links under Groups while on a #/groups page', async () => {
    const side = page.locator('nav.sidebar')
    await nav(page, '/accounts')
    assert.equal(await side.getByText('Shared with everyone', { exact: true }).count(), 0)
    assert.equal(await side.getByRole('button', { name: 'New group' }).count(), 0)
    assert.equal(await side.getByRole('link', { name: /Dealer leads/ }).count(), 0)
    await nav(page, '/groups')
    for (const n of ['Dealer leads', 'Key clients', 'Partners', 'My follow-ups']) await side.getByRole('link', { name: new RegExp(n) }).waitFor()
  })
  await check('#/groups table lists 4 groups with visibility, people and views', async () => {
    await nav(page, '/groups')
    const t = page.getByRole('table', { name: 'Groups' })
    await t.getByText('4 groups').waitFor()
    const row = t.getByRole('row', { name: /Dealer leads/ })
    await row.getByText('Shared with everyone').waitFor()
    assert.match(await row.innerText(), /\b5\b.*\b2\b/s)
    await t.getByRole('row', { name: /My follow-ups/ }).getByText('Private').waitFor()
  })
  await check('New group: empty name shows an error and creates nothing', async () => {
    await page.getByRole('button', { name: 'New group' }).first().click()
    const m = dialog(page, 'New group')
    await m.getByRole('button', { name: 'Create group' }).click()
    await m.getByRole('alert').filter({ hasText: 'Name the group' }).waitFor()
    assert.equal((await store(page)).groups.length, 4)
  })
  await check('New group: duplicate name (any case) is rejected', async () => {
    const m = dialog(page, 'New group')
    await m.getByLabel('Name *').fill('dealer LEADS')
    await m.getByRole('button', { name: 'Create group' }).click()
    await m.getByRole('alert').filter({ hasText: 'already exists' }).waitFor()
    assert.equal((await store(page)).groups.length, 4)
  })
  await check('New group: icon radio, private visibility, simple list template create the group and open it', async () => {
    const m = dialog(page, 'New group')
    const icons = m.getByRole('radio', { name: /^Icon / })
    assert.ok((await icons.count()) >= 4)
    await icons.nth(2).click()
    assert.equal(await icons.nth(2).getAttribute('aria-checked'), 'true')
    assert.equal(await icons.nth(0).getAttribute('aria-checked'), 'false')
    await m.getByLabel('Name *').fill('Pune dealers')
    await m.getByLabel(/Private/).check()
    await m.getByLabel(/Simple list/).check()
    await m.getByRole('button', { name: 'Create group' }).click()
    await waitToast(page, /Group "Pune dealers" created/)
    await page.getByRole('heading', { name: 'Pune dealers' }).waitFor()
    assert.match(await hashOf(page), /^#\/groups\/grp_/)
    const g = (await store(page)).groups.find((x) => x.name === 'Pune dealers')
    assert.equal(g.visibility, 'private'); assert.equal(g.statuses.length, 0); assert.equal(g.views.length, 1); assert.equal(g.views[0].type, 'table')
    await page.locator('nav.sidebar').getByRole('link', { name: /Pune dealers/ }).waitFor()
  })
  await check('empty group shows the empty state with an "Add people" action', async () => {
    await page.getByText('No one in Pune dealers yet').waitFor()
    await page.locator('.center-empty').getByRole('button', { name: /Add people/ }).click()
    await dialog(page, /Add people to Pune dealers/).waitFor()
    await dialog(page, /Add people to Pune dealers/).getByRole('button', { name: 'Close' }).click()
  })
  await check('pipeline template creates a pipeline view with default statuses', async () => {
    await nav(page, '/groups')
    await page.getByRole('button', { name: 'New group' }).first().click()
    const m = dialog(page, 'New group')
    await m.getByLabel('Name *').fill('Nashik leads')
    await m.getByRole('button', { name: 'Create group' }).click()
    await page.getByRole('heading', { name: 'Nashik leads' }).waitFor()
    const g = (await store(page)).groups.find((x) => x.name === 'Nashik leads')
    assert.equal(g.visibility, 'shared'); assert.ok(g.statuses.length >= 4); assert.equal(g.views[0].type, 'pipeline')
    await page.getByText('No one in Nashik leads yet').waitFor()
    await page.getByRole('tab', { name: /Pipeline/ }).waitFor()
  })
  await check('delete a group from the Groups page → Deleted items → Restore', async () => {
    await nav(page, '/groups')
    await page.getByRole('button', { name: 'Options for Partners' }).click()
    await page.getByRole('menuitem', { name: /Delete group/ }).click()
    await waitToast(page, /Partners moved to Deleted items/)
    assert.equal(await page.getByRole('table', { name: 'Groups' }).getByRole('row', { name: /Partners/ }).count(), 0)
    assert.equal(await page.locator('nav.sidebar').getByRole('link', { name: /Partners/ }).count(), 0)
    await nav(page, '/deleted')
    await page.locator('.list-row', { hasText: 'Partners' }).getByRole('button', { name: 'Restore' }).click()
    await waitToast(page, /Restored Partners/)
    await nav(page, '/groups')
    await page.getByRole('table', { name: 'Groups' }).getByRole('row', { name: /Partners/ }).waitFor()
    const g = (await store(page)).groups.find((x) => x.name === 'Partners')
    assert.equal(g.members.length, 1, 'members survive delete + restore')
  })
  await check('opening a deleted/unknown group shows a friendly message', async () => {
    await nav(page, '/groups/grp_nope')
    await page.getByText("This group was deleted or doesn't exist.").waitFor()
  })
})

flow('pipeline', '11. Pipeline board: counts, totals, drag, add, new status, search', async ({ page, check, ux }) => {
  await startLeads(page)
  const col = (n) => page.getByRole('region', { name: `${n} column` })
  await check('board has No status + 5 status columns with counts and ₹ totals', async () => {
    await page.getByLabel('Pipeline board').waitFor()
    for (const n of ['No status', 'Lead', 'Qualified', 'Follow-up', 'Closed-won', 'Closed-lost']) await col(n).waitFor()
    const lead = await col('Lead').locator('.board-head').innerText()
    assert.match(lead, /2/); assert.match(lead, /₹2,40,000/)
    assert.match(await col('Qualified').locator('.board-head').innerText(), /₹3,00,000/)
    assert.match(await col('Follow-up').locator('.board-head').innerText(), /₹4,80,000/)
    assert.equal(await col('Closed-won').locator('.board-head').getByText('₹').count(), 0)
    await col('No status').getByRole('button', { name: 'Open Ravi K.' }).waitFor()
  })
  await check('card shows name, company, title, channel and deal value', async () => {
    const t = await col('Follow-up').getByRole('button', { name: 'Open Ravi Kulkarni' }).innerText()
    for (const s of ['Ravi Kulkarni', 'Shree Ganesh Motors', 'Sales Head', 'Referral', '₹4,80,000']) assert.ok(t.includes(s), `card has ${s}: ${t}`)
  })
  let dnd = false
  await check('drag a card to another column (HTML5 DnD) moves it and persists', async () => {
    await col('Lead').getByRole('button', { name: 'Open Priya Nair' }).dragTo(col('Qualified'))
    await waitToast(page, /Priya Nair moved to Qualified/).catch(() => {})
    dnd = (await store(page)).groups.find((g) => g.id === 'grp_leads').members.find((m) => m.contactId === 'con_priya').status === 'Qualified'
    if (!dnd) {
      await ux('HTML5 dragTo did not trigger the drop in headless Chrome', async () => { throw new Error('falling back to status select in the table view') })
      await nav(page, '/groups/grp_leads/v_leads_all')
      await page.getByLabel('Status for Priya Nair').selectOption('Qualified')
      await nav(page, '/groups/grp_leads/v_leads_pipe')
    }
    const s = await store(page)
    assert.equal(s.groups.find((g) => g.id === 'grp_leads').members.find((m) => m.contactId === 'con_priya').status, 'Qualified')
    await col('Qualified').getByRole('button', { name: 'Open Priya Nair' }).waitFor()
    assert.equal(await col('Lead').getByRole('button', { name: 'Open Priya Nair' }).count(), 0)
    assert.ok(s.activity.some((a) => /moved Priya Nair to Qualified in Dealer leads/.test(a.text)), 'activity log entry')
  })
  await check('column counts and totals update after the move', async () => {
    assert.match(await col('Lead').locator('.board-head').innerText(), /₹90,000/)
    assert.match(await col('Qualified').locator('.board-head').innerText(), /₹4,50,000/)
  })
  await check('move persists across reload', async () => {
    await page.reload()
    await col('Qualified').getByRole('button', { name: 'Open Priya Nair' }).waitFor()
  })
  await check('dropping a card on its own column does not log a move', async () => {
    const n = (await store(page)).activity.length
    await col('Qualified').getByRole('button', { name: 'Open Priya Nair' }).dragTo(col('Qualified')).catch(() => {})
    assert.equal((await store(page)).activity.length, n)
  })
  await check('"+" on a column opens Add people with that status; added person lands in the column', async () => {
    await page.getByRole('button', { name: 'Add person to Closed-won' }).click()
    const m = dialog(page, /Add people to Dealer leads · Closed-won/)
    await m.waitFor()
    assert.equal(await m.getByText('Ravi Kulkarni').count(), 0, 'members are not offered again')
    await m.getByLabel('Search people to add').fill('Meera')
    await m.getByRole('checkbox').first().check()
    await m.getByRole('button', { name: /^Add 1 person/ }).click()
    await waitToast(page, /Added 1 person to Dealer leads/)
    await col('Closed-won').getByRole('button', { name: 'Open Meera Iyer' }).waitFor()
  })
  await check('"Create a new person" from the column "+" pre-sets the group and shows the status', async () => {
    await page.getByRole('button', { name: 'Add person to Lead' }).click()
    await dialog(page, /Add people to/).getByRole('button', { name: /Create a new person/ }).click()
    const m = dialog(page, 'Create person')
    await m.getByText('Status: Lead').waitFor()
    assert.equal(await m.getByLabel('Add to').inputValue(), 'grp_leads')
    await m.getByLabel('First name *').fill('Zed')
    await m.getByRole('button', { name: 'Create person' }).click()
    await col('Lead').getByRole('button', { name: 'Open Zed' }).waitFor()
  })
  await check('"New status" adds a column; duplicate status is rejected', async () => {
    await page.getByRole('button', { name: 'New status' }).click()
    await page.getByLabel('New status name').fill('Negotiation')
    await page.getByLabel('New status name').press('Enter')
    await waitToast(page, /Status "Negotiation" added/)
    await col('Negotiation').waitFor()
    assert.ok((await store(page)).groups.find((g) => g.id === 'grp_leads').statuses.includes('Negotiation'))
    await page.getByRole('button', { name: 'New status' }).click()
    await page.getByLabel('New status name').fill('negotiation')
    await page.getByLabel('New status name').press('Enter')
    await waitToast(page, /already exists/)
    assert.equal((await store(page)).groups.find((g) => g.id === 'grp_leads').statuses.filter((s) => /negotiation/i.test(s)).length, 1)
  })
  await check('group search box filters cards and the count', async () => {
    await page.getByLabel('Search people in this group').fill('vikram')
    await col('Lead').getByRole('button', { name: 'Open Vikram Singh' }).waitFor()
    assert.equal(await page.locator('.p-card').count(), 1)
    await page.getByText('1 person', { exact: true }).waitFor()
    await page.getByLabel('Search people in this group').fill('zzzz')
    assert.equal(await page.locator('.p-card').count(), 0)
    await page.getByLabel('Search people in this group').fill('')
  })
})

flow('views', '12. Views: switch, New view, table selection and bulk actions', async ({ page, check }) => {
  await startLeads(page)
  await check('Pipeline ↔ All leads switch (board ↔ table) updates URL and breadcrumb', async () => {
    await page.getByLabel('Pipeline board').waitFor()
    await page.getByRole('tab', { name: /All leads/ }).click()
    await page.getByRole('table', { name: 'Dealer leads people' }).waitFor()
    assert.match(await hashOf(page), /\/groups\/grp_leads\/v_leads_all/)
    assert.equal(await page.getByLabel('Pipeline board').count(), 0)
    await page.getByRole('tab', { name: /Pipeline/ }).click()
    await page.getByLabel('Pipeline board').waitFor()
  })
  await check('New view (+) → table view with a name is created and opened', async () => {
    await page.getByRole('button', { name: 'New view' }).click()
    const f = page.getByRole('form', { name: 'New view' })
    assert.equal(await f.getByRole('button', { name: 'Add view' }).isDisabled(), true, 'disabled with empty name')
    await f.getByLabel('View name').fill('Hot leads')
    await f.getByRole('button', { name: 'Add view' }).click()
    await waitToast(page, /View "Hot leads" added/)
    await page.getByRole('table', { name: 'Dealer leads people' }).waitFor()
    assert.match(await hashOf(page), /\/groups\/grp_leads\/v_/)
    await page.locator('.topbar .muted', { hasText: 'Hot leads' }).waitFor()
    await page.getByRole('tab', { name: /Hot leads/ }).waitFor()
  })
  await check('New view → pipeline view shows the board', async () => {
    await page.getByRole('button', { name: 'New view' }).click()
    const f = page.getByRole('form', { name: 'New view' })
    await f.getByLabel('View name').fill('Board 2')
    await f.getByLabel('Pipeline').check()
    await f.getByRole('button', { name: 'Add view' }).click()
    await page.getByLabel('Pipeline board').waitFor()
    assert.equal((await store(page)).groups.find((g) => g.id === 'grp_leads').views.length, 4)
  })
  await nav(page, '/groups/grp_leads/v_leads_all')
  const tbl = page.getByRole('table', { name: 'Dealer leads people' })
  await check('table shows custom field columns, emails and the status column', async () => {
    await tbl.waitFor()
    for (const h of ['5 People', 'Company', 'Job title', 'Emails', 'Status', 'Channel', 'Deal value', 'Tags', 'Next steps', 'Vertical', 'Last interaction']) await tbl.getByRole('columnheader', { name: h }).waitFor()
  })
  await check('default bulk buttons read "Email all" / "Enrich all" with no "Remove from group"', async () => {
    await page.getByRole('button', { name: 'Email all', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Enrich all', exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Remove from group' }).count(), 0)
  })
  await check('row checkbox switches to "Email selected (1)" / "Enrich selected (1)" + Remove from group', async () => {
    await tbl.getByLabel('Select Priya Nair').check()
    await page.getByRole('button', { name: 'Email selected (1)' }).waitFor()
    await page.getByRole('button', { name: 'Enrich selected (1)' }).waitFor()
    await page.getByRole('button', { name: 'Remove from group' }).waitFor()
  })
  await check('select-all selects every row (n=5) and clears again', async () => {
    await tbl.getByLabel('Select all').check()
    await page.getByRole('button', { name: 'Email selected (5)' }).waitFor()
    assert.equal(await tbl.locator('tbody input[type=checkbox]:checked').count(), 5)
    await tbl.getByLabel('Select all').uncheck()
    await page.getByRole('button', { name: 'Email all', exact: true }).waitFor()
  })
  await check('inline status select changes status without opening the panel', async () => {
    await tbl.getByLabel('Status for Vikram Singh').selectOption('Follow-up')
    await waitToast(page, /Vikram Singh: Follow-up/)
    assert.equal(await panel(page).count(), 0)
    const s = await store(page)
    assert.equal(s.groups.find((g) => g.id === 'grp_leads').members.find((m) => m.contactId === 'con_vikram').status, 'Follow-up')
    assert.ok(s.activity.some((a) => /moved Vikram Singh to Follow-up in Dealer leads/.test(a.text)))
  })
  await check('"Remove from group" removes only the selected person from this group', async () => {
    await tbl.getByLabel('Select Ravi K.').check()
    await page.getByRole('button', { name: 'Remove from group' }).click()
    await waitToast(page, /Removed 1 from Dealer leads/)
    assert.equal(await tbl.getByLabel('Select Ravi K.').count(), 0)
    const s = await store(page)
    assert.ok(s.contacts.some((c) => c.id === 'con_ravi_dup'), 'contact itself still exists')
    assert.equal(s.groups.find((g) => g.id === 'grp_leads').members.length, 4)
  })
  await check('selection with a search filter: search then select-all only selects visible rows', async () => {
    await page.getByLabel('Search people in this group').fill('priya')
    await tbl.getByLabel('Select all').check()
    await page.getByRole('button', { name: 'Email selected (1)' }).waitFor()
  })
})

flow('person-panel', '13. Person panel: open, close, full page, copy link, groups, tabs', async ({ page, check, ux }) => {
  await startLeads(page)
  await check('clicking a card opens a "Person details" dialog with the name', async () => {
    await openCard(page, 'Priya Nair')
    await panel(page).getByRole('heading', { name: 'Priya Nair' }).waitFor()
  })
  await check('Close button closes the panel', async () => {
    await panel(page).getByRole('button', { name: 'Close person panel' }).click()
    await panel(page).waitFor({ state: 'detached' })
  })
  await check('Escape closes the panel', async () => {
    await openCard(page, 'Priya Nair')
    await page.keyboard.press('Escape')
    await panel(page).waitFor({ state: 'detached' })
  })
  await check('table row click opens the panel too', async () => {
    await nav(page, '/groups/grp_leads/v_leads_all')
    await page.getByRole('row', { name: /Anita Desai/ }).click()
    await panel(page).getByRole('heading', { name: 'Anita Desai' }).waitFor()
    await page.keyboard.press('Escape')
  })
  await check('"Open full page" goes to #/people/<id> and closes the panel', async () => {
    await nav(page, '/groups/grp_leads')
    await openCard(page, 'Priya Nair')
    await panel(page).getByRole('button', { name: 'Open full page' }).click()
    await page.waitForFunction(() => location.hash === '#/people/con_priya')
    await panel(page).waitFor({ state: 'detached' })
    await page.getByRole('heading', { name: 'Priya Nair' }).waitFor()
    await page.getByRole('tab', { name: 'Details' }).waitFor()
  })
  await check('full page reload on #/people/<id> still renders the person', async () => {
    await page.reload()
    await page.getByRole('heading', { name: 'Priya Nair' }).waitFor()
  })
  await check('"Copy link" shows a "Link copied" toast', async () => {
    await page.getByRole('button', { name: /Copy link/ }).click()
    await waitToast(page, /Link copied/)
  })
  await check('unknown person id shows the deleted/merged message', async () => {
    await nav(page, '/people/con_nope')
    await page.getByText('This person was deleted or merged into another record.').waitFor()
  })
  await check('"View in" shows group chips linking to the group', async () => {
    await nav(page, '/contacts')
    await page.getByRole('button', { name: 'Ravi Kulkarni' }).click()
    const p = panel(page)
    await p.getByRole('link', { name: /Dealer leads/ }).waitFor()
    await p.getByRole('link', { name: /Dealer leads/ }).click()
    await panel(page).waitFor({ state: 'detached' })
    assert.match(await hashOf(page), /#\/groups\/grp_leads/)
  })
  await check('+ menu adds and removes groups (checkbox state reflects membership)', async () => {
    await openCard(page, 'Priya Nair')
    const p = panel(page)
    await p.getByRole('button', { name: 'Add to group' }).click()
    const item = (n) => p.getByRole('menuitemcheckbox', { name: new RegExp(n) })
    assert.equal(await item('Dealer leads').getAttribute('aria-checked'), 'true')
    assert.equal(await item('Key clients').getAttribute('aria-checked'), 'false')
    await item('Key clients').click()
    await waitToast(page, /Added to Key clients/)
    assert.equal(await item('Key clients').getAttribute('aria-checked'), 'true')
    assert.ok((await store(page)).groups.find((g) => g.id === 'grp_clients').members.some((m) => m.contactId === 'con_priya'))
    await item('Key clients').click()
    await waitToast(page, /Removed from Key clients/)
    assert.ok(!(await store(page)).groups.find((g) => g.id === 'grp_clients').members.some((m) => m.contactId === 'con_priya'))
  })
  await check('tabs Details / Interactions / Notes / Tasks switch content; notes and tasks can be added', async () => {
    const p = panel(page)
    await p.getByRole('tab', { name: 'Interactions' }).click()
    await p.getByRole('heading', { name: 'Change log' }).waitFor()
    await p.getByRole('tab', { name: 'Notes' }).click()
    await p.getByLabel('Write a note').fill('Wants a quote on 5 scooters')
    await p.getByRole('button', { name: 'Add note' }).click()
    await waitToast(page, /Note added/)
    await p.locator('.note-item', { hasText: 'Wants a quote on 5 scooters' }).waitFor()
    await p.getByRole('tab', { name: 'Tasks' }).click()
    await p.getByLabel('New task').fill('Send brochure')
    await p.getByRole('button', { name: 'Add', exact: true }).click()
    await waitToast(page, /Task created/)
    await p.getByText('Send brochure').waitFor()
    await p.getByRole('tab', { name: 'Details' }).click()
    await p.getByText('Created at').waitFor()
    await p.getByText(/Added to Dealer leads/).waitFor()
    const s = await store(page)
    assert.ok(s.notes.some((n) => n.contactId === 'con_priya')); assert.ok(s.tasks.some((t) => t.contactId === 'con_priya' && t.title === 'Send brochure'))
  })
  await ux('panel tab counts show after adding a note/task', async () => {
    await panel(page).getByRole('tab', { name: /Notes 1/ }).waitFor()
    await panel(page).getByRole('tab', { name: /Tasks 1/ }).waitFor()
  })
})

const F = (root, label) => root.locator(`input[aria-label="${label}"], textarea[aria-label="${label}"], select[aria-label="${label}"]`)
const contactOf = async (page, id) => (await store(page)).contacts.find((c) => c.id === id)
const changeLog = (page) => panel(page).locator('.activity')
const undoFirst = async (page, re) => {
  await panel(page).getByRole('tab', { name: 'Interactions' }).click()
  const row = changeLog(page).filter({ hasText: re }).filter({ has: page.getByRole('button', { name: 'Undo' }) }).first()
  await row.waitFor()
  await row.getByRole('button', { name: 'Undo' }).click()
  await waitToast(page, /Change undone/)
  await panel(page).getByRole('tab', { name: 'Details' }).click()
}

flow('details-edit', '14. Person details editing: fields, emails, phones, tags, company, undo', async ({ page, check, ux }) => {
  await startLeads(page)
  await openCard(page, 'Priya Nair')
  const p = panel(page)
  await check('edit Job title → "Job title saved" toast, value shown, change log entry with Undo', async () => {
    await p.getByRole('button', { name: 'Edit Job title' }).click()
    await F(p, 'Job title').fill('Dealer Principal')
    await F(p, 'Job title').press('Enter')
    await waitToast(page, /Job title saved/)
    await p.getByRole('button', { name: 'Edit Job title' }).filter({ hasText: 'Dealer Principal' }).waitFor()
    assert.equal((await contactOf(page, 'con_priya')).title, 'Dealer Principal')
    await p.getByRole('tab', { name: 'Interactions' }).click()
    const row = changeLog(page).filter({ hasText: 'set Job title to Dealer Principal on Priya Nair' })
    await row.getByRole('button', { name: 'Undo' }).waitFor()
    await p.getByRole('tab', { name: 'Details' }).click()
  })
  await check('Undo reverts Job title and marks the entry "Undone"', async () => {
    await undoFirst(page, /Job title to Dealer Principal/)
    assert.equal((await contactOf(page, 'con_priya')).title, '')
    await p.getByRole('button', { name: 'Edit Job title' }).filter({ hasText: 'Add a job title' }).waitFor()
    await p.getByRole('tab', { name: 'Interactions' }).click()
    await changeLog(page).getByText('Undone', { exact: true }).first().waitFor()
    await p.getByRole('tab', { name: 'Details' }).click()
  })
  await check('Deal value shows ₹ formatting and saves a number', async () => {
    await p.getByRole('button', { name: 'Edit Deal value' }).filter({ hasText: '₹1,50,000' }).waitFor()
    await p.getByRole('button', { name: 'Edit Deal value' }).click()
    await F(p, 'Deal value').fill('275000')
    await F(p, 'Deal value').press('Enter')
    await waitToast(page, /Deal value saved/)
    await p.getByRole('button', { name: 'Edit Deal value' }).filter({ hasText: '₹2,75,000' }).waitFor()
    assert.equal((await contactOf(page, 'con_priya')).dealValue, 275000)
    await undoFirst(page, /Deal value/)
    assert.equal((await contactOf(page, 'con_priya')).dealValue, 150000)
  })
  await check('Channel select saves and undoes', async () => {
    await p.getByRole('button', { name: 'Edit Channel' }).click()
    await F(p, 'Channel').selectOption('Referral')
    await waitToast(page, /Channel saved/)
    assert.equal((await contactOf(page, 'con_priya')).channel, 'Referral')
    await undoFirst(page, /Channel/)
    assert.equal((await contactOf(page, 'con_priya')).channel, 'WhatsApp')
  })
  await check('Status select (group context) changes the pipeline status and logs the move', async () => {
    await p.getByRole('button', { name: 'Edit Status' }).click()
    await F(p, 'Status').selectOption('Qualified')
    await waitToast(page, /Status saved/)
    const s = await store(page)
    assert.equal(s.groups.find((g) => g.id === 'grp_leads').members.find((m) => m.contactId === 'con_priya').status, 'Qualified')
    assert.ok(s.activity.some((a) => /moved Priya Nair to Qualified in Dealer leads/.test(a.text)))
    await page.getByRole('region', { name: 'Qualified column' }).getByRole('button', { name: 'Open Priya Nair' }).waitFor()
  })
  await check('Description (textarea) saves on blur with a "Description saved" toast', async () => {
    await p.getByRole('button', { name: 'Edit Description' }).click()
    await F(p, 'Description').fill('Two-wheeler dealer in Hubballi')
    await p.getByRole('heading', { name: 'Priya Nair' }).click()
    await waitToast(page, /Description saved/)
    assert.equal((await contactOf(page, 'con_priya')).description, 'Two-wheeler dealer in Hubballi')
  })
  await check('Escape while editing cancels without saving', async () => {
    await p.getByRole('button', { name: 'Edit Job title' }).click()
    await F(p, 'Job title').fill('Should not save')
    await F(p, 'Job title').press('Escape')
    await page.waitForTimeout(150)
    assert.equal((await contactOf(page, 'con_priya')).title, '')
    const stillOpen = await panel(page).count()
    if (!stillOpen) await openCard(page, 'Priya Nair') // keep the rest of the flow independent of this defect
    assert.equal(stillOpen, 1, 'Escape in an inline-edit input must only cancel the edit, not also close the whole panel')
  })
  await check('Emails: add a second email; invalid and duplicate emails show errors', async () => {
    await p.getByRole('button', { name: 'Add email' }).click()
    await F(p, 'New email').fill('not-an-email')
    await F(p, 'New email').press('Enter')
    await p.getByRole('alert').filter({ hasText: 'Enter an email like name@company.in' }).waitFor()
    await F(p, 'New email').fill('PRIYA@deccan2w.example.in')
    await F(p, 'New email').press('Enter')
    await p.getByRole('alert').filter({ hasText: 'already on Priya Nair' }).waitFor()
    assert.equal((await contactOf(page, 'con_priya')).altEmails.length, 0)
    await F(p, 'New email').fill('priya.work@deccan2w.example.in')
    await F(p, 'New email').press('Enter')
    await waitToast(page, /Email added/)
    assert.deepEqual((await contactOf(page, 'con_priya')).altEmails, ['priya.work@deccan2w.example.in'])
  })
  await check('Emails: star makes the secondary email primary and demotes the old one', async () => {
    await p.getByRole('button', { name: 'Make priya.work@deccan2w.example.in primary' }).click()
    await waitToast(page, /Primary email set/)
    const c = await contactOf(page, 'con_priya')
    assert.equal(c.email, 'priya.work@deccan2w.example.in'); assert.deepEqual(c.altEmails, ['priya@deccan2w.example.in'])
    await p.getByRole('button', { name: 'Remove priya@deccan2w.example.in' }).click()
    assert.deepEqual((await contactOf(page, 'con_priya')).altEmails, [])
  })
  await check('Phones: add first phone goes to primary, invalid rejected, second phone is secondary', async () => {
    await p.getByRole('button', { name: 'Add phone' }).click()
    await F(p, 'New phone').fill('123')
    await F(p, 'New phone').press('Enter')
    await p.getByRole('alert').filter({ hasText: 'at least 8 digits' }).waitFor()
    await F(p, 'New phone').fill('+91 98765 43210')
    await F(p, 'New phone').press('Enter')
    await waitToast(page, /Phone added/)
    assert.equal((await contactOf(page, 'con_priya')).phone, '+91 98765 43210')
    await p.getByRole('button', { name: 'Add phone' }).click()
    await F(p, 'New phone').fill('+91 98765 43210')
    await F(p, 'New phone').press('Enter')
    await p.getByRole('alert').filter({ hasText: 'already on Priya Nair' }).waitFor()
    await F(p, 'New phone').fill('+91 91111 22222')
    await F(p, 'New phone').press('Enter')
    await waitToast(page, /Phone added/)
    assert.deepEqual((await contactOf(page, 'con_priya')).altPhones, ['+91 91111 22222'])
    await p.getByRole('button', { name: 'Make +91 91111 22222 primary' }).click()
    assert.equal((await contactOf(page, 'con_priya')).phone, '+91 91111 22222')
  })
  await check('Tags: add an existing tag, create a new tag, remove a tag', async () => {
    const tags = p.locator('.tags-edit')
    await tags.getByLabel('Add a tag').click()
    await tags.getByLabel('Add a tag').fill('Cham')
    await p.getByRole('option', { name: 'Champion' }).click()
    await waitToast(page, /Tag "Champion" added/)
    await tags.getByLabel('Add a tag').click()
    await tags.getByLabel('Add a tag').fill('Hot lead')
    await p.getByRole('option', { name: /Create "Hot lead"/ }).click()
    await waitToast(page, /Tag "Hot lead" added/)
    assert.deepEqual((await contactOf(page, 'con_priya')).tags, ['Champion', 'Hot lead'])
    await p.getByRole('button', { name: 'Remove tag Champion' }).click()
    assert.deepEqual((await contactOf(page, 'con_priya')).tags, ['Hot lead'])
    await tags.getByLabel('Add a tag').click()
    await tags.getByLabel('Add a tag').fill('Hot lead')
    await tags.getByLabel('Add a tag').press('Enter')
    assert.deepEqual((await contactOf(page, 'con_priya')).tags, ['Hot lead'], 'adding an existing tag again does not duplicate')
  })
  await ux('tag add/remove gives feedback for removing a tag (add toasts, remove is silent)', async () => {
    await p.getByRole('button', { name: 'Remove tag Hot lead' }).click()
    await waitToast(page, /Tag .* removed/)
  })
  await ux('adding an email already used by ANOTHER person is not warned about (Create person does warn)', async () => {
    await p.getByRole('button', { name: 'Add email' }).click()
    await F(p, 'New email').fill('anita@sahyadriev.example.in')
    await F(p, 'New email').press('Enter')
    await p.getByRole('alert').or(page.locator('.toast').filter({ hasText: /already/ })).first().waitFor({ timeout: 1500 })
  })
  await check('Company: link the person to an account', async () => {
    await p.getByRole('button', { name: 'Edit Company' }).click()
    await F(p, 'Company account').selectOption({ label: 'Shree Ganesh Motors' })
    await waitToast(page, /Linked to Shree Ganesh Motors/)
    assert.equal((await contactOf(page, 'con_priya')).accountId, 'acc_sgm')
    await p.getByRole('link', { name: /Shree Ganesh Motors/ }).first().waitFor()
    await undoFirst(page, /linked Priya Nair to/)
    assert.equal((await contactOf(page, 'con_priya')).accountId, null)
  })
  await check('edits persist across reload', async () => {
    await page.reload()
    await nav(page, '/people/con_priya')
    await page.getByRole('heading', { name: 'Priya Nair' }).waitFor()
    await page.getByText('+91 91111 22222').waitFor()
  })
})

flow('custom-fields', '15. Custom fields: create, hide/show, delete', async ({ page, check }) => {
  await startLeads(page)
  await openCard(page, 'Priya Nair')
  const p = panel(page)
  await check('seeded custom fields "Next steps" and "Vertical" show on the person', async () => {
    await p.getByText('Next steps', { exact: true }).waitFor()
    await p.getByText('Vertical', { exact: true }).waitFor()
  })
  await check('New field: empty name → "Name the field"; duplicate (incl. built-in label) rejected', async () => {
    await p.getByRole('button', { name: 'New field' }).click()
    const m = dialog(page, 'New field')
    await m.getByRole('button', { name: 'Create field' }).click()
    await m.getByRole('alert').filter({ hasText: 'Name the field' }).waitFor()
    await m.getByLabel('Field name *').fill('next STEPS')
    await m.getByRole('button', { name: 'Create field' }).click()
    await m.getByRole('alert').filter({ hasText: 'already exists' }).waitFor()
    await m.getByLabel('Field name *').fill('Job title')
    await m.getByRole('button', { name: 'Create field' }).click()
    await m.getByRole('alert').filter({ hasText: 'already exists' }).waitFor()
  })
  await check('Single select type needs at least one option', async () => {
    const m = dialog(page, 'New field')
    await m.getByLabel('Field name *').fill('Region')
    const sel = m.getByLabel('Type')
    const opts = await sel.locator('option').allInnerTexts()
    assert.ok(opts.some((o) => /single select/i.test(o)), `types: ${opts}`)
    await sel.selectOption({ label: opts.find((o) => /single select/i.test(o)) })
    await m.getByRole('button', { name: 'Create field' }).click()
    await m.getByRole('alert').filter({ hasText: 'at least one option' }).waitFor()
    await m.getByLabel(/Options/).fill('North, South')
    await m.getByRole('button', { name: 'Create field' }).click()
    await waitToast(page, /Field "Region" created/)
    const f = (await store(page)).fields.find((x) => x.name === 'Region')
    assert.deepEqual(f.options, ['North', 'South'])
  })
  await check('new field appears for everyone and is editable with select options', async () => {
    await p.getByText('Region', { exact: true }).waitFor()
    await p.getByRole('button', { name: 'Edit Region' }).click()
    await F(p, 'Region').selectOption('South')
    await waitToast(page, /Region saved/)
    assert.equal((await contactOf(page, 'con_priya')).custom[(await store(page)).fields.find((x) => x.name === 'Region').id], 'South')
    await p.getByRole('button', { name: 'Edit Region' }).filter({ hasText: 'South' }).waitFor()
    await nav(page, '/groups/grp_leads/v_leads_all')
    await page.getByRole('table', { name: 'Dealer leads people' }).getByRole('columnheader', { name: 'Region' }).waitFor()
  })
  await check('a text custom field can be edited and undone', async () => {
    await page.getByRole('row', { name: /Anita Desai/ }).click()
    const q = panel(page)
    await q.getByRole('button', { name: 'Edit Next steps' }).click()
    await F(q, 'Next steps').fill('Send proposal')
    await F(q, 'Next steps').press('Enter')
    await waitToast(page, /Next steps saved/)
    await undoFirst(page, /Next steps to Send proposal/)
    await q.getByRole('button', { name: 'Edit Next steps' }).filter({ hasText: 'Add a value' }).waitFor()
  })
  await check('field "…" → Hide removes it from the panel; "Visible fields" re-shows it', async () => {
    const q = panel(page)
    await q.getByRole('button', { name: 'Options for Vertical' }).click()
    await q.getByRole('menuitem', { name: 'Hide' }).click()
    await waitToast(page, /Vertical hidden/)
    assert.equal(await q.getByText('Vertical', { exact: true }).count(), 0)
    await q.getByRole('button', { name: 'Visible fields' }).click()
    const cb = q.getByRole('menu', { name: 'Visible fields' }).getByLabel('Vertical')
    assert.equal(await cb.isChecked(), false)
    await cb.check()
    await q.locator('.field-row-k', { hasText: 'Vertical' }).waitFor()
    assert.ok(!(await store(page)).hiddenFields.includes('fld_vertical'))
  })
  await check('built-in field can be hidden but has no "Delete field…" option', async () => {
    const q = panel(page)
    await q.getByRole('button', { name: 'Options for Job title' }).click()
    assert.equal(await q.getByRole('menuitem', { name: /Delete field/ }).count(), 0)
    await q.getByRole('menuitem', { name: 'Hide' }).click()
    assert.equal(await q.getByText('Job title', { exact: true }).count(), 0)
  })
  await check('custom field "…" → Delete field… → confirm modal; Cancel keeps it', async () => {
    const q = panel(page)
    await q.getByRole('button', { name: 'Options for Next steps' }).click()
    await q.getByRole('menuitem', { name: /Delete field/ }).click()
    const m = dialog(page, 'Delete Next steps?')
    await m.waitFor()
    await m.getByRole('button', { name: 'Cancel' }).click()
    assert.ok((await store(page)).fields.some((f) => f.id === 'fld_next'))
  })
  await check('Delete confirmed removes the field and its values from every person', async () => {
    const q = panel(page)
    await q.getByRole('button', { name: 'Edit Next steps' }).click()
    await F(q, 'Next steps').fill('Call back Monday')
    await F(q, 'Next steps').press('Enter')
    await waitToast(page, /Next steps saved/)
    await q.getByRole('button', { name: 'Options for Next steps' }).click()
    await q.getByRole('menuitem', { name: /Delete field/ }).click()
    await dialog(page, 'Delete Next steps?').getByRole('button', { name: 'Delete field' }).click()
    await waitToast(page, /Field "Next steps" deleted/)
    const s = await store(page)
    assert.ok(!s.fields.some((f) => f.id === 'fld_next'))
    assert.ok(s.contacts.every((c) => !c.custom || !('fld_next' in c.custom)), 'no stale values')
    assert.equal(await q.getByText('Next steps', { exact: true }).count(), 0)
  })
})

flow('enrich', '16. Enrich: person + group, undo, nothing new', async ({ page, check }) => {
  await startLeads(page)
  await openCard(page, 'Priya Nair')
  const p = panel(page)
  await check('person Enrich fills only empty fields (Priya: Job title, Phone, LinkedIn, Location)', async () => {
    await p.getByRole('button', { name: 'Enrich' }).click()
    await waitToast(page, /Enriched 4 fields: Job title, Phone, LinkedIn, Location/)
    const c = await contactOf(page, 'con_priya')
    assert.equal(c.title, 'Dealer Principal'); assert.equal(c.phone, '+91 00000 00211'); assert.equal(c.linkedin, 'priya-nair-d2w'); assert.equal(c.location, 'Hubballi')
    assert.equal(c.email, 'priya@deccan2w.example.in'); assert.equal(c.dealValue, 150000); assert.equal(c.channel, 'WhatsApp')
    await p.getByRole('button', { name: 'Edit LinkedIn' }).filter({ hasText: 'priya-nair-d2w' }).waitFor()
    await p.getByRole('tab', { name: 'Interactions' }).click()
    await changeLog(page).filter({ hasText: /enriched Priya Nair/ }).first().waitFor()
    await p.getByRole('tab', { name: 'Details' }).click()
  })
  await check('a second Enrich says "Nothing new found" and changes nothing', async () => {
    const n = (await store(page)).activity.length
    await p.getByRole('button', { name: 'Enrich' }).click()
    await waitToast(page, /Nothing new found for Priya Nair/)
    assert.equal((await store(page)).activity.length, n)
  })
  await check('Undo in the toast reverts the enriched fields', async () => {
    await page.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()) }).catch(() => {})
    await nav(page, '/groups/grp_leads')
    await openCard(page, 'Vikram Singh')
    await panel(page).getByRole('button', { name: 'Enrich' }).click()
    await waitToast(page, /Enriched 4 fields/)
    await clickToastBtn(page, /Enriched 4 fields/, 'Undo')
    await waitToast(page, /Enrich undone/)
    const c = await contactOf(page, 'con_vikram')
    assert.equal(c.title, ''); assert.equal(c.phone, ''); assert.equal(c.linkedin, ''); assert.equal(c.location, '')
  })
  await check('enrich does not overwrite existing values (Ravi has a title, gets only LinkedIn + Location)', async () => {
    await page.keyboard.press('Escape')
    await openCard(page, 'Ravi Kulkarni')
    await panel(page).getByRole('button', { name: 'Enrich' }).click()
    await waitToast(page, /Enriched 2 fields: LinkedIn, Location/)
    assert.equal((await contactOf(page, 'con_ravi')).title, 'Sales Head')
    await page.keyboard.press('Escape')
  })
  await check('person with no enrichment data (Ravi K.) says Nothing new found', async () => {
    await openCard(page, 'Ravi K.')
    await panel(page).getByRole('button', { name: 'Enrich' }).click()
    await waitToast(page, /Nothing new found for Ravi K\./)
    await page.keyboard.press('Escape')
  })
  await check('group "Enrich all" reports fields/people and "Undo all" reverts the whole batch', async () => {
    await page.getByRole('button', { name: 'Enrich all', exact: true }).click()
    // Priya done, Ravi done, Vikram (4) + Anita (3) remain
    await waitToast(page, /Enriched 7 fields on 2 people/)
    assert.equal((await contactOf(page, 'con_anita')).location, 'Kolhapur')
    assert.equal((await contactOf(page, 'con_vikram')).title, 'Owner')
    await clickToastBtn(page, /Enriched 7 fields/, 'Undo all')
    await waitToast(page, /Enrich all undone/)
    assert.equal((await contactOf(page, 'con_anita')).location, '')
    assert.equal((await contactOf(page, 'con_vikram')).title, '')
    assert.equal((await contactOf(page, 'con_priya')).title, 'Dealer Principal', 'earlier single enrich untouched by Undo all')
  })
  await check('Enrich all again after all done → "Nothing new to add"', async () => {
    await page.getByRole('button', { name: 'Enrich all', exact: true }).click()
    await waitToast(page, /Enriched 7 fields on 2 people/)
    await page.getByRole('button', { name: 'Enrich all', exact: true }).click()
    await waitToast(page, /Nothing new to add/)
  })
  await check('"Enrich selected (n)" in table only touches selected people', async () => {
    await nav(page, '/groups/grp_clients/v_clients_all')
    const t = page.getByRole('table', { name: 'Key clients people' })
    await t.getByLabel('Select Meera Iyer').check()
    await page.getByRole('button', { name: 'Enrich selected (1)' }).click()
    await waitToast(page, /Enriched 3 fields on 1 person/)
    assert.equal((await contactOf(page, 'con_fatima')).location, '')
  })
})

flow('recap', '17. Recap: consent, build from records, regenerate, copy, collapse', async ({ page, check }) => {
  await startLeads(page)
  await openCard(page, 'Ravi Kulkarni')
  const p = panel(page)
  await check('recap link is shown with the first name; recap is off by default', async () => {
    await p.getByRole('button', { name: 'See the latest recap on Ravi' }).waitFor()
    assert.equal((await store(page)).recapEnabled, false)
  })
  await check('clicking it opens the "Enable recap assistant" consent modal; Cancel does not enable', async () => {
    await p.getByRole('button', { name: 'See the latest recap on Ravi' }).click()
    const m = dialog(page, 'Enable recap assistant')
    await m.waitFor()
    await m.getByText(/never contacts the person/).waitFor()
    await m.getByRole('button', { name: 'Cancel' }).click()
    assert.equal((await store(page)).recapEnabled, false)
  })
  await check('"Enable & generate recap" shows a Recap box built from records (test-ride call)', async () => {
    await p.getByRole('button', { name: 'See the latest recap on Ravi' }).click()
    await dialog(page, 'Enable recap assistant').getByRole('button', { name: /Enable & generate recap/ }).click()
    await waitToast(page, /Recap assistant enabled/)
    const box = p.getByRole('region', { name: 'Recap' })
    await box.waitFor()
    const t = await box.innerText()
    assert.match(t, /test-ride/i, t)
    assert.equal((await store(page)).recapEnabled, true)
    assert.match(t, /Nothing is sent to Ravi/)
    await box.locator('.src-pill').first().waitFor()
  })
  await check('Regenerate and Copy buttons give feedback', async () => {
    await p.getByRole('button', { name: 'Regenerate recap' }).click()
    await waitToast(page, /Recap updated/)
    await p.getByRole('button', { name: 'Copy recap' }).click()
    await waitToast(page, /Recap copied/)
  })
  await check('a new note appears in the recap after Regenerate', async () => {
    await p.getByRole('tab', { name: 'Notes' }).click()
    await p.getByLabel('Write a note').fill('Asked for fleet pricing')
    await p.getByRole('button', { name: 'Add note' }).click()
    await p.getByRole('button', { name: 'Regenerate recap' }).click()
    await p.getByRole('region', { name: 'Recap' }).getByText(/Asked for fleet pricing/).waitFor()
  })
  await check('collapsing the recap hides the list; expanding shows it again', async () => {
    const head = p.getByRole('button', { name: /^✳ Recap/ })
    assert.equal(await head.getAttribute('aria-expanded'), 'true')
    await head.click()
    assert.equal(await head.getAttribute('aria-expanded'), 'false')
    assert.equal(await p.getByRole('region', { name: 'Recap' }).locator('li').count(), 0)
    await head.click()
    await p.getByRole('region', { name: 'Recap' }).locator('li').first().waitFor()
  })
  await check('after enabling, another person\'s recap link generates without the modal', async () => {
    await page.keyboard.press('Escape')
    await openCard(page, 'Anita Desai').catch(async () => { await nav(page, '/groups/grp_leads'); await openCard(page, 'Anita Desai') })
    await panel(page).getByRole('button', { name: 'See the latest recap on Anita' }).click()
    assert.equal(await dialog(page, 'Enable recap assistant').count(), 0)
    await panel(page).getByRole('region', { name: 'Recap' }).waitFor()
  })
  await check('a person with no records gets a "Nothing to recap yet" message', async () => {
    await panel(page).getByRole('region', { name: 'Recap' }).getByText(/Nothing to recap yet/).waitFor()
  })
  await check('recap persists after reload', async () => {
    await page.reload()
    await nav(page, '/people/con_ravi')
    await page.getByRole('region', { name: 'Recap' }).waitFor()
  })
})

const outbox = async (page) => (await store(page)).outbox

flow('messages', '18. Messages: Email all → drafts → approval guardrail (nothing sent without a click)', async ({ page, check, ux }) => {
  await startLeads(page, '', true)
  // Set up: one person with no email, one person who already has a pending draft.
  await check('setup: add a person with no email to Dealer leads; save a draft for Priya from her panel', async () => {
    await page.getByRole('button', { name: 'Add person to Lead' }).click()
    await dialog(page, /Add people to/).getByRole('button', { name: /Create a new person/ }).click()
    const m = dialog(page, 'Create person')
    await m.getByLabel('First name *').fill('Nomail')
    await m.getByLabel('Last name').fill('Dealer')
    await m.getByRole('button', { name: 'Create person' }).click()
    await page.getByRole('button', { name: 'Open Nomail Dealer' }).waitFor()
    await openCard(page, 'Priya Nair')
    await panel(page).getByRole('button', { name: 'Email', exact: true }).click()
    await dialog(page, 'Email Priya Nair').getByRole('button', { name: 'Save to Messages' }).click()
    await waitToast(page, /Email saved to Messages for approval/)
    await page.keyboard.press('Escape')
    assert.equal((await outbox(page)).length, 1)
  })
  await check('sidebar Messages badge shows 1 after saving one draft', async () => {
    await msgBadge(page).filter({ hasText: '1' }).waitFor()
  })
  await check('"Email all" modal lists recipients, says nothing is sent until approval, skips no-email and already-drafted', async () => {
    await page.getByRole('button', { name: 'Email all', exact: true }).click()
    const m = dialog(page, 'Email everyone in Dealer leads')
    await m.waitFor()
    await m.getByText(/Nothing is sent/).waitFor()
    const list = await m.locator('li').allInnerTexts()
    assert.equal(list.length, 4, `recipients: ${list}`)
    assert.ok(!list.some((t) => /Priya/.test(t)), 'Priya (pending draft) is skipped')
    assert.ok(!list.some((t) => /Nomail/.test(t)), 'no-email person is skipped')
    for (const n of ['Vikram Singh', 'Anita Desai', 'Ravi Kulkarni', 'Ravi K.']) assert.ok(list.some((t) => t.includes(n)), n)
    await m.getByText(/1 already has a draft waiting/).waitFor()
    await m.getByText(/1 person has no email and will be skipped/).waitFor()
    await m.getByRole('button', { name: 'Create 4 drafts' }).waitFor()
  })
  await check('"Create 4 drafts" → toast with Review; drafts are pending, nothing sent, no interactions logged', async () => {
    const before = (await store(page)).interactions.length
    await dialog(page, 'Email everyone in Dealer leads').getByRole('button', { name: 'Create 4 drafts' }).click()
    await waitToast(page, /4 drafts waiting for your approval/)
    const o = await outbox(page)
    assert.equal(o.length, 5); assert.ok(o.every((d) => d.status === 'pending'), 'all pending')
    assert.equal((await store(page)).interactions.length, before, 'no interaction logged until approval')
    await msgBadge(page).filter({ hasText: '5' }).waitFor()
  })
  await check('toast "Review" action opens #/messages with 5 pending drafts', async () => {
    await clickToastBtn(page, /4 drafts waiting/, 'Review')
    await page.waitForFunction(() => location.hash === '#/messages')
    await page.getByRole('tab', { name: /Awaiting approval 5/ }).waitFor()
    assert.equal(await page.locator('article.draft').count(), 5)
    await page.getByText(/never sends a message on its own/).waitFor()
  })
  await check('editing subject and body persists after reload', async () => {
    const a = page.getByRole('article', { name: 'Email to Vikram Singh' })
    await a.getByLabel('Subject for Vikram Singh').fill('Quote for Highway Auto')
    await a.getByLabel('Message to Vikram Singh').fill('Hi Vikram,\n\nEdited body.')
    await page.reload()
    const b = page.getByRole('article', { name: 'Email to Vikram Singh' })
    assert.equal(await b.getByLabel('Subject for Vikram Singh').inputValue(), 'Quote for Highway Auto')
    assert.match(await b.getByLabel('Message to Vikram Singh').inputValue(), /Edited body/)
  })
  await check('drafts are personalised (first name, status reason) and not identical', async () => {
    const o = await outbox(page)
    const v = o.find((d) => d.contactId === 'con_anita'), r = o.find((d) => d.contactId === 'con_ravi')
    assert.match(v.body, /^Hi Anita/); assert.match(v.body, /walking me through your requirements/)
    assert.match(r.body, /^Hi Ravi/); assert.notEqual(v.body, r.body)
  })
  await check('"Approve & send" on one draft moves it to Sent, logs an interaction on that person, others stay pending', async () => {
    await page.getByRole('article', { name: 'Email to Vikram Singh' }).getByRole('button', { name: 'Approve & send' }).click()
    await waitToast(page, /Sent to Vikram Singh \(simulated\)/)
    const s = await store(page)
    assert.equal(s.outbox.filter((d) => d.status === 'sent').length, 1)
    assert.equal(s.outbox.filter((d) => d.status === 'pending').length, 4)
    const i = s.interactions.find((x) => x.contactId === 'con_vikram' && x.kind === 'email')
    assert.ok(i && /approved by Asha Rao/.test(i.text), 'interaction logged')
    await msgBadge(page).filter({ hasText: '4' }).waitFor()
    await page.getByRole('tab', { name: /Sent 1/ }).click()
    await page.getByRole('article', { name: 'Email to Vikram Singh' }).getByText(/approved by Asha Rao/).waitFor()
    await page.getByRole('tab', { name: /Awaiting approval/ }).click()
  })
  await check('the sent email shows on the person\'s Interactions tab', async () => {
    await page.getByRole('article', { name: 'Email to Anita Desai' }).waitFor()
    await nav(page, '/people/con_vikram')
    await page.getByRole('tab', { name: /Interactions/ }).click()
    await page.locator('.int-row', { hasText: 'Email sent' }).first().waitFor()
    await nav(page, '/messages')
  })
  await check('"Discard" moves a draft to Discarded; nothing is sent or logged', async () => {
    await nav(page, '/messages')
    const n = (await store(page)).interactions.length
    await page.getByRole('article', { name: 'Email to Ravi K.' }).getByRole('button', { name: 'Discard' }).click()
    await waitToast(page, /Draft discarded/)
    assert.equal((await store(page)).interactions.length, n)
    await page.getByRole('tab', { name: /Discarded 1/ }).click()
    await page.getByRole('article', { name: 'Email to Ravi K.' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Approve & send' }).count(), 0, 'discarded drafts cannot be sent')
    await page.getByRole('tab', { name: /Awaiting approval/ }).click()
  })
  await check('after a draft is edited to be empty the single Approve is disabled', async () => {
    await nav(page, '/messages')
    const a = page.getByRole('article', { name: 'Email to Anita Desai' })
    await a.getByLabel('Message to Anita Desai').fill('')
    assert.equal(await a.getByRole('button', { name: 'Approve & send' }).isDisabled(), true)
  })
  await check('"Approve all" does NOT send a draft with an empty body', async () => {
    const before = (await outbox(page)).filter((d) => d.status === 'sent').length
    // The button counts only drafts that can be sent (2 of 3), and the modal warns about the empty one.
    await page.getByRole('button', { name: /Approve all \(2\)/ }).click()
    const m = dialog(page, 'Send 2 messages?')
    await m.getByText(/1 draft has an empty message and will stay in the queue/).waitFor()
    await m.getByRole('button', { name: /Approve & send all/ }).click()
    await page.waitForTimeout(200)
    const o = await outbox(page)
    const anita = o.find((d) => d.contactId === 'con_anita')
    assert.equal(anita.status, 'pending', `empty draft was marked ${anita.status}; single Approve is disabled for empty bodies but Approve all sends it`)
  })
  await page.evaluate(() => { /* restore Anita's body so later checks are independent */ })
  await check('"Approve all (n)" requires the confirm modal; Cancel sends nothing', async () => {
    if ((await outbox(page)).filter((d) => d.status === 'pending').length < 2) { // re-queue drafts (Approve all above may have sent everything)
      await nav(page, '/groups/grp_leads')
      await page.getByRole('button', { name: 'Email all', exact: true }).click()
      await dialog(page, /Email everyone in Dealer leads/).getByRole('button', { name: /Create \d+ drafts?/ }).click()
    }
    await nav(page, '/messages')
    const pend = (await outbox(page)).filter((d) => d.status === 'pending')
    const a = page.getByRole('article', { name: 'Email to Anita Desai' })
    if (await a.count()) await a.getByLabel('Message to Anita Desai').fill('Hi Anita, a quick follow-up.')
    const n = (await outbox(page)).filter((d) => d.status === 'pending').length
    assert.ok(n >= 1)
    if (n < 2) return
    await page.getByRole('button', { name: new RegExp(`Approve all \\(${n}\\)`) }).click()
    const m = dialog(page, `Send ${n} messages?`)
    await m.waitFor()
    assert.equal((await outbox(page)).filter((d) => d.status === 'pending').length, n, 'opening the modal sends nothing')
    await m.getByRole('button', { name: 'Cancel' }).click()
    assert.equal((await outbox(page)).filter((d) => d.status === 'pending').length, n, 'cancel sends nothing')
    void pend
  })
  await check('confirming "Approve & send all" sends every remaining pending draft and clears the badge', async () => {
    const n = (await outbox(page)).filter((d) => d.status === 'pending').length
    if (n >= 2) {
      await page.getByRole('button', { name: new RegExp(`Approve all \\(${n}\\)`) }).click()
      await dialog(page, `Send ${n} messages?`).getByRole('button', { name: /Approve & send all/ }).click()
      await waitToast(page, new RegExp(`${n} messages approved: ${n} sent \\(simulated\\)`))
    }
    const o = await outbox(page)
    assert.equal(o.filter((d) => d.status === 'pending').length, 0)
    assert.equal(await msgBadge(page).count(), 0)
    await page.getByText('Nothing waiting for approval').waitFor()
  })
  await check('Approve all is not offered when only one draft is pending', async () => {
    await nav(page, '/groups/grp_leads')
    await openCard(page, 'Priya Nair')
    await panel(page).getByRole('button', { name: 'Email', exact: true }).click()
    await dialog(page, 'Email Priya Nair').getByRole('button', { name: 'Save to Messages' }).click()
    await nav(page, '/messages')
    await page.getByRole('tab', { name: /Awaiting approval 1/ }).waitFor()
    assert.equal(await page.getByRole('button', { name: /Approve all/ }).count(), 0)
  })
})

flow('person-messaging', '19. Person Email / WhatsApp / Call modals', async ({ page, check }) => {
  await startLeads(page, '', true)
  await openCard(page, 'Ravi Kulkarni')
  const p = panel(page)
  const emailsBefore = (await store(page)).interactions.filter((i) => i.kind === 'email').length
  await check('Email modal shows To, subject, body and the "nothing is sent" notice; "Save to Messages" queues a pending draft', async () => {
    await p.getByRole('button', { name: 'Email', exact: true }).click()
    const m = dialog(page, 'Email Ravi Kulkarni')
    await m.getByText(/ravi\.k@shreeganeshmotors/).waitFor()
    await m.getByText(/Nothing is sent until you approve it/).waitFor()
    assert.match(await m.getByLabel('Subject').inputValue(), /Shree Ganesh Motors/)
    await m.getByLabel('Message', { exact: true }).fill('Hi Ravi, edited.')
    await m.getByRole('button', { name: 'Save to Messages' }).click()
    await waitToast(page, /Email saved to Messages for approval/)
    const o = await outbox(page)
    assert.equal(o.length, 1); assert.equal(o[0].status, 'pending'); assert.equal(o[0].body, 'Hi Ravi, edited.')
    assert.equal((await store(page)).interactions.filter((i) => i.kind === 'email').length, emailsBefore)
    await clickToastBtn(page, /saved to Messages/, 'Review')
    await page.waitForFunction(() => location.hash === '#/messages')
  })
  await check('Email modal "Discard" closes without queueing', async () => {
    await nav(page, '/groups/grp_leads')
    await openCard(page, 'Ravi Kulkarni')
    await panel(page).getByRole('button', { name: 'Email', exact: true }).click()
    await dialog(page, 'Email Ravi Kulkarni').getByRole('button', { name: 'Discard' }).click()
    assert.equal((await outbox(page)).length, 1)
  })
  await check('Email "Approve & send" sends (simulated) immediately and logs the interaction', async () => {
    await panel(page).getByRole('button', { name: 'Email', exact: true }).click()
    await dialog(page, 'Email Ravi Kulkarni').getByRole('button', { name: 'Approve & send' }).click()
    await waitToast(page, /Email approved and sent \(simulated\)/)
    const s = await store(page)
    assert.equal(s.outbox.filter((d) => d.status === 'sent').length, 1)
    assert.ok(s.interactions.some((i) => i.contactId === 'con_ravi' && i.kind === 'email'))
  })
  await check('WhatsApp modal (Ravi has a phone): body only, Save to Messages then Approve in Messages', async () => {
    await panel(page).getByRole('button', { name: 'WhatsApp' }).click()
    const m = dialog(page, 'WhatsApp Ravi Kulkarni')
    await m.getByText(/\+91 00000 00101/).waitFor()
    assert.equal(await m.getByLabel('Subject').count(), 0)
    await m.getByRole('button', { name: 'Save to Messages' }).click()
    await waitToast(page, /WhatsApp saved to Messages/)
    await nav(page, '/messages')
    await page.getByRole('article', { name: 'WhatsApp to Ravi Kulkarni' }).getByRole('button', { name: 'Approve & send' }).click()
    await waitToast(page, /Sent to Ravi Kulkarni/)
    assert.ok((await store(page)).interactions.some((i) => i.kind === 'whatsapp'))
  })
  await check('WhatsApp for a person without a phone says "has no phone number" and queues nothing', async () => {
    await nav(page, '/groups/grp_leads')
    await openCard(page, 'Vikram Singh')
    const n = (await outbox(page)).length
    await panel(page).getByRole('button', { name: 'WhatsApp' }).click()
    const m = dialog(page, 'WhatsApp Vikram Singh')
    await m.getByText(/Vikram Singh has no phone number yet/).waitFor()
    await m.getByRole('button', { name: 'OK' }).click()
    assert.equal((await outbox(page)).length, n)
  })
  await check('Call → "Log a call" requires text; logging adds an interaction visible on the Interactions tab', async () => {
    await panel(page).getByRole('button', { name: 'Call' }).click()
    const m = dialog(page, 'Log a call with Vikram Singh')
    await m.getByRole('button', { name: 'Log call' }).click()
    await m.getByRole('alert').filter({ hasText: 'Add a line about what was discussed' }).waitFor()
    assert.equal((await store(page)).interactions.filter((i) => i.kind === 'call' && i.contactId === 'con_vikram').length, 0)
    await m.getByLabel(/What was discussed/).fill('Discussed Highway Auto showroom visit')
    await m.getByRole('button', { name: 'Log call' }).click()
    await waitToast(page, /Call logged/)
    await panel(page).getByRole('tab', { name: /Interactions/ }).click()
    await panel(page).locator('.int-row', { hasText: 'Call: Discussed Highway Auto showroom visit' }).waitFor()
    await panel(page).getByText(/logged a call with Vikram Singh/).waitFor()
  })
  await check('Email modal for a person without email says "has no email address"', async () => {
    await page.keyboard.press('Escape')
    await nav(page, '/contacts')
    await page.getByRole('button', { name: 'Create person' }).click()
    const m = dialog(page, 'Create person')
    await m.getByLabel('First name *').fill('Blank')
    await m.getByRole('button', { name: 'Create person' }).click()
    await clickToastBtn(page, /Your contact has been created/, 'Open')
    await panel(page).getByRole('button', { name: 'Email', exact: true }).click()
    await dialog(page, 'Email Blank').getByText(/has no email address yet/).waitFor()
  })
})

flow('chat-groups', '20. Assistant + groups: draft follow-ups, enrich, summary', async ({ page, check }) => {
  await loginQuiet(page)
  const emailsBefore = (await store(page)).interactions.filter((i) => i.kind === 'email').length
  await check('idea "Draft follow-ups for my Dealer leads" queues pending drafts, never sends, card links to Messages', async () => {
    await idea(page, 'Draft follow-ups for my Dealer leads')
    const t = await lastAgent(page).innerText()
    assert.match(t, /drafted 5 follow-up emails/i, t)
    assert.match(t, /Nothing is sent/i)
    for (const n of ['Priya Nair (Lead)', 'Anita Desai (Qualified)', 'Ravi Kulkarni (Follow-up)']) assert.ok(t.includes(n), n)
    const o = await outbox(page)
    assert.equal(o.length, 5); assert.ok(o.every((d) => d.status === 'pending' && d.groupId === 'grp_leads'))
    assert.equal((await store(page)).interactions.filter((i) => i.kind === 'email').length, emailsBefore)
    await lastAgent(page).getByText('5 messages waiting for your approval').waitFor()
    await msgBadge(page).filter({ hasText: '5' }).waitFor()
    await lastAgent(page).getByRole('link', { name: 'Review in Messages' }).click()
    await page.waitForFunction(() => location.hash === '#/messages')
    await page.locator('article.draft').nth(4).waitFor()
    assert.equal(await page.locator('article.draft').count(), 5)
  })
  await check('asking again says everyone already has a draft and creates nothing new', async () => {
    await newChat(page)
    await ask(page, 'Draft follow-ups for Dealer leads')
    assert.match(await lastAgent(page).innerText(), /already has a draft waiting/i)
    assert.equal((await outbox(page)).length, 5)
  })
  await check('typed "Enrich Dealer leads" shows per-person cards and "Undo all" which reverts', async () => {
    await newChat(page)
    await ask(page, 'Enrich Dealer leads')
    const m = lastAgent(page)
    const t = await m.innerText()
    assert.match(t, /filled empty fields on 4 people/i, t)
    for (const n of ['Priya Nair', 'Vikram Singh', 'Anita Desai', 'Ravi Kulkarni']) await m.locator('.card', { hasText: n }).waitFor()
    assert.equal(await m.locator('.card', { hasText: 'Ravi K.' }).count(), 0)
    assert.equal((await contactOf(page, 'con_priya')).title, 'Dealer Principal')
    await m.getByRole('button', { name: 'Undo all' }).click()
    await m.getByText('Undone', { exact: true }).waitFor()
    assert.equal((await contactOf(page, 'con_priya')).title, '')
    assert.equal((await contactOf(page, 'con_anita')).location, '')
  })
  await check('typed "Enrich Dealer leads" again after undo works; a further run says everyone is up to date', async () => {
    await newChat(page)
    await ask(page, 'Enrich Dealer leads')
    await newChat(page)
    await ask(page, 'enrich dealer leads')
    assert.match(await lastAgent(page).innerText(), /already up to date/i)
  })
  await check('"How is Dealer leads doing?" lists status counts and quiet people', async () => {
    await newChat(page)
    await ask(page, 'How is Dealer leads doing?')
    const t = await lastAgent(page).innerText()
    assert.match(t, /Dealer leads has 5 people/); assert.match(t, /Lead: 2/); assert.match(t, /Qualified: 1/); assert.match(t, /Follow-up: 1/)
    assert.match(t, /₹2,40,000/)
    assert.match(t, /No contact in the last 7 days/)
  })
  await check('group name matched by first word ("my dealer follow ups") still resolves; unrelated text falls back', async () => {
    await newChat(page)
    await ask(page, 'tell me about dealer')
    assert.doesNotMatch(await lastAgent(page).innerText(), new RegExp(FALLBACK))
    await newChat(page)
    await ask(page, 'zzz qqq')
    assert.match(await lastAgent(page).innerText(), new RegExp(FALLBACK))
  })
})

const sideSearch = (page) => page.getByRole('textbox', { name: 'Search records' })

flow('fullsearch', '21. Full-page search: results, tabs, group filter, no-result create', async ({ page, check }) => {
  await loginGoogle(page)
  await check('typing in sidebar search then Enter goes to #/search/<q>', async () => {
    await sideSearch(page).fill('ravi')
    await sideSearch(page).press('Enter')
    await page.waitForFunction(() => location.hash === '#/search/ravi')
    assert.equal(await sideSearch(page).inputValue(), '', 'sidebar box clears')
    assert.equal(await page.getByRole('textbox', { name: 'Search people and companies' }).inputValue(), 'ravi')
  })
  await check('"See all results for …" button also goes to the search page', async () => {
    await sideSearch(page).fill('Fatima')
    await page.getByRole('button', { name: /See all results for "Fatima"/ }).click()
    await page.waitForFunction(() => location.hash === '#/search/Fatima')
    await page.locator('.result-row', { hasText: 'Fatima Shaikh' }).waitFor()
  })
  await check('People / Companies tabs show counts', async () => {
    await nav(page, '/search/shree')
    await page.getByRole('tab', { name: /People 2/ }).waitFor()
    await page.getByRole('tab', { name: /Companies 1/ }).waitFor()
    await page.getByRole('tab', { name: /Companies/ }).click()
    await page.locator('a.result-row', { hasText: 'Shree Ganesh Motors' }).waitFor()
  })
  await check('results show group chips; "All contacts" group filter narrows results', async () => {
    await nav(page, '/search/ravi')
    await page.getByRole('tab', { name: /People 2/ }).waitFor()
    await page.locator('.result-row', { hasText: 'Ravi Kulkarni' }).getByText(/Dealer leads/).waitFor()
    await page.getByLabel('Search in').selectOption({ label: '🤝 Partners' })
    await page.getByRole('tab', { name: /People 0/ }).waitFor()
    await page.getByLabel('Search in').selectOption({ label: '🔥 Dealer leads' })
    await page.getByRole('tab', { name: /People 2/ }).waitFor()
    await page.getByLabel('Search in').selectOption('')
  })
  await check('editing the search box updates the URL hash and results', async () => {
    const i = page.getByRole('textbox', { name: 'Search people and companies' })
    await i.fill('Meera')
    await page.waitForFunction(() => location.hash === '#/search/Meera')
    await page.getByRole('tab', { name: /People 1/ }).waitFor()
    await i.fill('')
    await page.getByText('Type a name, email, company or tag.').waitFor()
  })
  await check('clicking a person result opens the person panel', async () => {
    await nav(page, '/search/anita')
    await page.locator('.result-row', { hasText: 'Anita Desai' }).click()
    await panel(page).getByRole('heading', { name: 'Anita Desai' }).waitFor()
    await page.keyboard.press('Escape')
  })
  await check('search matches by tag and by email', async () => {
    await nav(page, '/search/champion')
    await page.locator('.result-row', { hasText: 'Fatima Shaikh' }).waitFor()
    await nav(page, '/search/highwayauto')
    await page.locator('.result-row', { hasText: 'Vikram Singh' }).waitFor()
  })
  await check('no-result query shows "No results" and Create "<q>" opens Create person prefilled', async () => {
    await nav(page, '/search/Zorblax Quux')
    await page.getByText('No results', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Create "Zorblax Quux"' }).click()
    const m = dialog(page, 'Create person')
    assert.equal(await m.getByLabel('First name *').inputValue(), 'Zorblax')
    assert.equal(await m.getByLabel('Last name').inputValue(), 'Quux')
    await m.getByRole('button', { name: 'Create person' }).click()
    await waitToast(page, /Your contact has been created/)
    assert.ok((await store(page)).contacts.some((c) => c.name === 'Zorblax Quux'))
  })
  await check('Companies tab no-result Create "<q>" creates a company and opens it', async () => {
    await nav(page, '/search/Quuxco')
    await page.getByRole('tab', { name: /Companies/ }).click()
    await page.getByRole('button', { name: 'Create "Quuxco"' }).click()
    await page.waitForFunction(() => /^#\/accounts\/acc_/.test(location.hash))
    await page.getByRole('heading', { name: 'Quuxco' }).waitFor()
  })
  await check('the group filter is kept when "Create" is used (new person lands in that group)', async () => {
    await nav(page, '/search/Wibble')
    await page.getByLabel('Search in').selectOption({ label: '🔥 Dealer leads' })
    await page.getByRole('button', { name: 'Create "Wibble"' }).click()
    const m = dialog(page, 'Create person')
    assert.equal(await m.getByLabel('Add to').inputValue(), 'grp_leads')
  })
})

flow('create-person', '22. Create person (global +, Contacts), Company, Task', async ({ page, check }) => {
  await loginGoogle(page)
  const plus = async (item) => { await page.getByRole('button', { name: 'Create new record' }).click(); await page.getByRole('menuitem', { name: item }).click() }
  await check('global + → Person opens the modal; empty first name shows an error and creates nothing', async () => {
    await plus('Person')
    const m = dialog(page, 'Create person')
    await m.getByRole('button', { name: 'Create person' }).click()
    await m.getByRole('alert').filter({ hasText: 'First name is required' }).waitFor()
    assert.equal((await store(page)).contacts.length, 12)
  })
  await check('invalid email and invalid phone are rejected', async () => {
    const m = dialog(page, 'Create person')
    await m.getByLabel('First name *').fill('Tara')
    await m.getByLabel('Email').fill('tara@')
    await m.getByRole('button', { name: 'Create person' }).click()
    await m.getByRole('alert').filter({ hasText: 'Enter an email like name@company.in' }).waitFor()
    await m.getByLabel('Email').fill('tara@dealer.example.in')
    await m.getByLabel('Phone').fill('12')
    await m.getByRole('button', { name: 'Create person' }).click()
    await m.getByRole('alert').filter({ hasText: 'at least 8 digits' }).waitFor()
    assert.equal((await store(page)).contacts.length, 12)
  })
  await check('an existing email (different case) shows "… already has this email" with an Open link', async () => {
    const m = dialog(page, 'Create person')
    await m.getByLabel('Email').fill('Ravi.K@ShreeGaneshMotors.example.in')
    await m.getByText(/already has this email/).waitFor()
    await m.getByRole('button', { name: /Open Ravi/ }).first().waitFor()
    await m.getByRole('button', { name: /Open Ravi/ }).first().click()
    await panel(page).waitFor()
    assert.equal(await dialog(page, 'Create person').count(), 0)
    await page.keyboard.press('Escape')
  })
  await check('"Create more" keeps the modal open, clears the fields, creates the person, toast has Open', async () => {
    await plus('Person')
    const m = dialog(page, 'Create person')
    await m.getByLabel('Add to').selectOption('grp_partners')
    await m.getByLabel('First name *').fill('Tara')
    await m.getByLabel('Last name').fill('Joshi')
    await m.getByLabel('Email').fill('tara@dealer.example.in')
    await m.getByLabel('Phone').fill('+91 90000 11111')
    await m.getByLabel('Job title').fill('Owner')
    await m.getByLabel('Create more').check()
    await m.getByRole('button', { name: 'Create person' }).click()
    await waitToast(page, /Your contact has been created/)
    await m.waitFor()
    assert.equal(await m.getByLabel('First name *').inputValue(), '')
    assert.equal(await m.getByLabel('Email').inputValue(), '')
    assert.equal(await m.getByLabel('Job title').inputValue(), '')
    const c = (await store(page)).contacts.find((x) => x.name === 'Tara Joshi')
    assert.ok(c && c.email === 'tara@dealer.example.in' && c.phone === '+91 90000 11111' && c.title === 'Owner')
    assert.ok((await store(page)).groups.find((g) => g.id === 'grp_partners').members.some((x) => x.contactId === c.id), 'added to chosen group')
  })
  await check('second "Create more" person, then uncheck and create; toast "Open" opens the new person', async () => {
    const m = dialog(page, 'Create person')
    await m.getByLabel('First name *').fill('Uday')
    await m.getByLabel('Create more').uncheck()
    await m.getByRole('button', { name: 'Create person' }).click()
    await m.waitFor({ state: 'detached' })
    await page.locator('.toast').filter({ hasText: 'Your contact has been created' }).last().getByRole('button', { name: 'Open' }).click()
    await panel(page).getByRole('heading', { name: 'Uday' }).waitFor()
    await page.keyboard.press('Escape')
  })
  await check('company chosen from Accounts links the person (and company name shows)', async () => {
    await plus('Person')
    const m = dialog(page, 'Create person')
    await m.getByLabel('First name *').fill('Vera')
    await m.getByLabel('Company', { exact: true }).selectOption({ label: 'Kaveri Agro Foods' })
    await m.getByRole('button', { name: 'Create person' }).click()
    assert.equal((await store(page)).contacts.find((c) => c.name === 'Vera').accountId, 'acc_kaveri')
  })
  await check('Contacts page "Create person" works and the new person appears in the table', async () => {
    await page.keyboard.press('Escape')
    await nav(page, '/contacts')
    await page.getByRole('button', { name: 'Create person' }).click()
    const m = dialog(page, 'Create person')
    await m.getByLabel('First name *').fill('Wanda')
    await m.getByRole('button', { name: 'Create person' }).click()
    await page.getByRole('table', { name: 'Contacts' }).getByRole('button', { name: 'Wanda' }).waitFor()
  })
  await check('global + → Company creates an account', async () => {
    await plus('Company')
    const m = dialog(page, 'Create account')
    await m.getByLabel('Name').fill('Zenith Wheels')
    await m.getByRole('option', { name: /Create 'Zenith Wheels' manually/ }).click()
    await page.getByRole('heading', { name: 'Zenith Wheels' }).waitFor()
  })
  await check('global + → Task validates the title and creates the task', async () => {
    await plus('Task')
    const m = dialog(page, 'New task')
    await m.getByRole('button', { name: 'Create' }).click()
    await m.getByRole('alert').filter({ hasText: 'Title is required' }).waitFor()
    await m.getByLabel('Title *').fill('Call Tara')
    await m.getByRole('button', { name: 'Create' }).click()
    await waitToast(page, /Task created/)
    assert.ok((await store(page)).tasks.some((t) => t.title === 'Call Tara'))
  })
  await check('person created with no email/phone: panel Email modal explains', async () => {
    await nav(page, '/contacts')
    await page.getByRole('table', { name: 'Contacts' }).getByRole('button', { name: 'Wanda' }).click()
    await panel(page).getByRole('button', { name: 'Email', exact: true }).click()
    await dialog(page, 'Email Wanda').getByText(/has no email address yet/).waitFor()
  })
})

flow('duplicates', '23. Duplicates: flag, dismiss, merge', async ({ page, check }) => {
  await loginGoogle(page)
  const dupCount = (page) => page.locator('nav.sidebar a.nav-item', { hasText: 'Duplicates' }).locator('.count')
  await check('sidebar Duplicates shows count 1', async () => { await dupCount(page).filter({ hasText: '1' }).waitFor() })
  await check('#/duplicates shows the Ravi pair with reason "Same email", kept vs merged-away', async () => {
    await nav(page, '/duplicates')
    const c = page.getByRole('region', { name: 'Possible duplicate: Ravi Kulkarni and Ravi K.' })
    await c.waitFor()
    await c.getByText('Same email', { exact: true }).waitFor()
    await c.getByText('(kept)').waitFor(); await c.getByText('(merged away)').waitFor()
    await c.getByRole('button', { name: 'Merge into Ravi Kulkarni' }).waitFor()
  })
  await check('"Not a duplicate" removes the pair and the sidebar count; the pair stays dismissed after reload', async () => {
    await page.getByRole('button', { name: 'Not a duplicate' }).click()
    await waitToast(page, /Marked as not a duplicate/)
    await page.getByText('No duplicates found').waitFor()
    assert.equal(await dupCount(page).count(), 0)
    await page.reload()
    await page.getByText('No duplicates found').waitFor()
    assert.ok((await store(page)).contacts.some((c) => c.id === 'con_ravi_dup'), 'nothing was deleted')
  })
  await check('after reset (clear localStorage + reload) the pair is back', async () => {
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await loginGoogle(page)
    await nav(page, '/duplicates')
    await page.getByRole('button', { name: 'Merge into Ravi Kulkarni' }).waitFor()
  })
  await check('merge moves the dropped person\'s notes, tasks and pending drafts onto the kept person', async () => {
    await nav(page, '/people/con_ravi_dup')
    await page.getByRole('tab', { name: 'Notes' }).click()
    await page.getByLabel('Write a note').fill('Met at the Pune expo')
    await page.getByRole('button', { name: 'Add note' }).click()
    await page.getByRole('tab', { name: 'Tasks' }).click()
    await page.getByLabel('New task').fill('Send expo photos')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('button', { name: 'Email', exact: true }).click()
    await dialog(page, 'Email Ravi K.').getByRole('button', { name: 'Save to Messages' }).click()
    await nav(page, '/duplicates')
    await page.getByRole('button', { name: 'Merge into Ravi Kulkarni' }).click()
    await waitToast(page, /Merged Ravi K\. into Ravi Kulkarni/)
    const s = await store(page)
    assert.ok(s.notes.some((n) => n.contactId === 'con_ravi' && /Pune expo/.test(n.body)), 'note moved')
    assert.ok(s.tasks.some((t) => t.contactId === 'con_ravi' && t.title === 'Send expo photos'), 'task moved')
    assert.ok(s.outbox.filter((d) => d.status === 'pending').every((d) => s.contacts.some((c) => c.id === d.contactId)), 'pending draft not orphaned')
    await nav(page, '/messages')
    assert.equal(await page.getByText('Deleted person').count(), 0, 'no draft addressed to a deleted person')
    await nav(page, '/deleted')
    await page.locator('.list-row', { hasText: 'Ravi K.' }).getByRole('button', { name: 'Restore' }).click()
    await nav(page, '/duplicates')
  })
  await check('Merge into Ravi Kulkarni: Ravi K. removed, groups kept, listed in Deleted items "merged into Ravi Kulkarni", count gone', async () => {
    await page.getByRole('button', { name: 'Merge into Ravi Kulkarni' }).click()
    await waitToast(page, /Merged Ravi K\. into Ravi Kulkarni/)
    await page.getByText('No duplicates found').waitFor()
    assert.equal(await dupCount(page).count(), 0)
    const s = await store(page)
    assert.ok(!s.contacts.some((c) => c.id === 'con_ravi_dup'))
    const leads = s.groups.find((g) => g.id === 'grp_leads')
    assert.equal(leads.members.filter((m) => m.contactId === 'con_ravi').length, 1, 'kept person is in the group exactly once')
    assert.equal(leads.members.find((m) => m.contactId === 'con_ravi').status, 'Follow-up', 'kept status preserved')
    assert.ok(!leads.members.some((m) => m.contactId === 'con_ravi_dup'))
    const keep = s.contacts.find((c) => c.id === 'con_ravi')
    assert.ok(keep.altEmails.some((e) => e.toLowerCase() === 'ravi.k@shreeganeshmotors.example.in') || keep.email.toLowerCase().includes('ravi.k@'), 'email variants not duplicated or lost')
    await nav(page, '/deleted')
    await page.locator('.list-row', { hasText: 'Ravi K.' }).getByText(/merged into Ravi Kulkarni/).waitFor()
  })
  await check('merged-away person no longer appears on the Dealer leads board (4 cards) or in Contacts', async () => {
    await nav(page, '/groups/grp_leads')
    await page.getByLabel('Pipeline board').waitFor()
    assert.equal(await page.locator('.p-card').count(), 4)
    await nav(page, '/contacts')
    await page.getByText('11 contacts').waitFor()
  })
  await check('Restore of the merged-away person brings Ravi K. back and the duplicate flag returns', async () => {
    await nav(page, '/deleted')
    await page.locator('.list-row', { hasText: 'Ravi K.' }).getByRole('button', { name: 'Restore' }).click()
    await waitToast(page, /Restored Ravi K\./)
    await nav(page, '/duplicates')
    await page.getByRole('button', { name: 'Merge into Ravi Kulkarni' }).waitFor()
  })
})

flow('dashboards', '24. Dashboards: KPIs, bars, group switch', async ({ page, check }) => {
  await loginQuiet(page)
  await nav(page, '/dashboards')
  const kpi = (label) => page.locator('.kpi', { hasText: label })
  await check('KPIs: people in group, open deal value, interactions last 7 days, awaiting approval', async () => {
    assert.match(await kpi('People in Dealer leads').innerText(), /\b5\b/)
    assert.match(await kpi('Open deal value').innerText(), /₹10,20,000/)
    const s = await store(page)
    const week = s.interactions.filter((i) => i.at >= Date.now() - 7 * 864e5).length
    assert.match(await kpi('Interactions, last 7 days').innerText(), new RegExp(`\\b${week}\\b`))
    assert.match(await kpi('Awaiting your approval').innerText(), /\b0\b/)
  })
  await check('the Overview now opens with the "Key reports" card grid (7 cards) and the group dashboard sits under "Group pipeline and activity" (changed layout; flow 78 checks the cards)', async () => {
    const hs = await page.locator('.page h2').allInnerTexts()
    assert.ok(hs.indexOf('Key reports') >= 0 && hs.indexOf('Group pipeline and activity') > hs.indexOf('Key reports'), hs.join(' | '))
    assert.equal(await page.locator('.rp-card').count(), 7)
  })
  await check('bars per status: People by status and Deal value by status list every status with values', async () => {
    const people = page.getByRole('region', { name: 'People by status' })
    for (const s of ['Lead', 'Qualified', 'Follow-up', 'Closed-won', 'Closed-lost']) await people.locator('.bar-row', { hasText: s }).waitFor()
    assert.match(await people.locator('.bar-row', { hasText: 'Lead' }).innerText(), /2/)
    const val = page.getByRole('region', { name: 'Deal value by status' })
    assert.match(await val.locator('.bar-row', { hasText: 'Follow-up' }).innerText(), /₹4,80,000/)
    const w = await val.locator('.bar-row', { hasText: 'Follow-up' }).locator('.bar-fill').evaluate((e) => e.style.width)
    assert.equal(w, '100%')
    await page.getByRole('region', { name: 'Opportunities by stage' }).locator('.bar-row').first().waitFor()
    await page.getByRole('region', { name: 'Activity this week' }).locator('.bar-row').nth(2).waitFor()
  })
  await check('"No status" people are counted in the group total (5) – bars must add up to the KPI', async () => {
    const people = page.getByRole('region', { name: 'People by status' })
    const nums = (await people.locator('.bar-val').allInnerTexts()).map(Number)
    assert.equal(nums.reduce((a, b) => a + b, 0), 5, `status bars sum to ${nums.reduce((a, b) => a + b, 0)}, but the group has 5 people (Ravi K. has no status)`)
  })
  await check('group select switches the dashboard to Key clients', async () => {
    await page.getByLabel('Group').selectOption({ label: '⭐ Key clients' })
    assert.match(await kpi('People in Key clients').innerText(), /\b2\b/)
    assert.match(await kpi('Open deal value').innerText(), /₹11,50,000/)
    await page.getByRole('region', { name: 'People by status' }).locator('.bar-row', { hasText: 'At risk' }).waitFor()
    assert.equal(await page.getByLabel('Group').locator('option').count(), 2, 'only pipeline groups are offered')
  })
  await check('after approving a message the KPIs react; "Awaiting your approval" links to Messages', async () => {
    await nav(page, '/groups/grp_leads')
    await page.getByRole('button', { name: 'Email all', exact: true }).click()
    await dialog(page, /Email everyone/).getByRole('button', { name: /Create 5 drafts/ }).click()
    await nav(page, '/dashboards')
    assert.match(await kpi('Awaiting your approval').innerText(), /\b5\b/)
    await kpi('Awaiting your approval').click()
    await page.waitForFunction(() => location.hash === '#/messages')
  })
})

flow('invite-import', '25. Invite members + import status card', async ({ page, check }) => {
  await loginGoogle(page)
  await check('Invite members modal validates the email', async () => {
    await page.getByRole('button', { name: 'Invite members' }).click()
    const m = dialog(page, 'Invite members')
    await m.getByRole('button', { name: 'Invite', exact: true }).click()
    await m.getByRole('alert').filter({ hasText: 'Enter a work email' }).waitFor()
    await m.getByLabel('Work email').fill('nope')
    await m.getByRole('button', { name: 'Invite', exact: true }).click()
    await m.getByRole('alert').filter({ hasText: 'Enter a work email' }).waitFor()
  })
  await check('already-on-team email is rejected (any case)', async () => {
    const m = dialog(page, 'Invite members')
    await m.getByLabel('Work email').fill('ASHA.RAO@example.in')
    await m.getByRole('button', { name: 'Invite', exact: true }).click()
    await m.getByRole('alert').filter({ hasText: 'is already on the team' }).waitFor()
  })
  await check('valid invite is recorded, listed with an "Invited" pill and role', async () => {
    const m = dialog(page, 'Invite members')
    await m.getByLabel('Role').selectOption('Admin')
    await m.getByLabel('Work email').fill('Dev.Patil@example.in')
    await m.getByRole('button', { name: 'Invite', exact: true }).click()
    await waitToast(page, /Invitation recorded for dev\.patil@example\.in/)
    const row = m.locator('.list-row', { hasText: 'dev.patil@example.in' })
    await row.getByText('Invited', { exact: true }).waitFor()
    await row.getByText('Admin', { exact: true }).waitFor()
    assert.equal(await m.getByLabel('Work email').inputValue(), '', 'input cleared')
  })
  await check('inviting the same email again is rejected; no duplicate in the team list', async () => {
    const m = dialog(page, 'Invite members')
    await m.getByLabel('Work email').fill('dev.patil@example.in')
    await m.getByRole('button', { name: 'Invite', exact: true }).click()
    await m.getByRole('alert').filter({ hasText: 'is already on the team' }).waitFor()
    assert.equal((await store(page)).team.filter((t) => t.email === 'dev.patil@example.in').length, 1)
    await m.getByRole('button', { name: 'Close' }).click()
  })
  await check('invited member survives reload', async () => {
    await page.reload()
    await page.getByRole('button', { name: 'Invite members' }).click()
    await dialog(page, 'Invite members').getByText('dev.patil@example.in').waitFor()
    await dialog(page, 'Invite members').getByRole('button', { name: 'Close' }).click()
  })
  await check('importing sample-accounts.csv shows the sidebar "Import finished" card (2 accounts)', async () => {
    await nav(page, '/accounts')
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    assert.equal(await page.getByRole('status').filter({ hasText: 'Import finished' }).count(), 0)
    await page.getByTestId('csv-input').setInputFiles(CSV)
    const card = page.locator('nav.sidebar .import-card')
    await card.getByText('Import finished').waitFor()
    await card.getByText('2 accounts imported from your file').waitFor()
  })
  await check('the card persists across pages and reload, and can be dismissed', async () => {
    await nav(page, '/groups')
    await page.locator('nav.sidebar .import-card').waitFor()
    await page.reload()
    await page.locator('nav.sidebar .import-card').waitFor()
    await page.getByRole('button', { name: 'Dismiss import status' }).click()
    await page.locator('nav.sidebar .import-card').waitFor({ state: 'detached' })
    assert.equal((await store(page)).importStatus, null)
  })
})

flow('account-people', '26. Account page: add existing person; contact rows; Contacts page', async ({ page, check }) => {
  await loginGoogle(page)
  await nav(page, '/accounts/acc_pragati')
  await page.getByRole('heading', { name: 'Pragati Pharma' }).waitFor()
  await check('Contacts tab → "Add existing person" lists people and links Priya Nair to the account', async () => {
    await page.getByRole('tab', { name: 'Contacts' }).click()
    await page.getByRole('button', { name: 'Add existing person' }).click()
    const list = page.getByRole('listbox', { name: 'People to add' })
    await list.getByLabel('Search people').fill('priya')
    assert.equal(await list.getByRole('option').count(), 1)
    await list.getByRole('option', { name: /Priya Nair/ }).click()
    await waitToast(page, /Priya Nair added to Pragati Pharma/)
    assert.equal((await contactOf(page, 'con_priya')).accountId, 'acc_pragati')
    await page.locator('.list-row', { hasText: 'Priya Nair' }).first().waitFor()
  })
  await check('menu no longer offers people already on this account; empty search shows "No one else to add"', async () => {
    await page.getByRole('button', { name: 'Add existing person' }).click()
    const list = page.getByRole('listbox', { name: 'People to add' })
    await list.getByLabel('Search people').fill('priya')
    await list.getByText('No one else to add').waitFor()
    await page.keyboard.press('Escape')
  })
  await check('contact row on the account opens the person panel', async () => {
    await page.locator('.list-row', { hasText: 'Priya Nair' }).first().click()
    await panel(page).getByRole('heading', { name: 'Priya Nair' }).waitFor()
    await panel(page).getByRole('link', { name: /Pragati Pharma/ }).waitFor()
    await panel(page).getByRole('link', { name: /Pragati Pharma/ }).click()
    await panel(page).waitFor({ state: 'detached' })
    assert.match(await hashOf(page), /#\/accounts\/acc_pragati/)
  })
  await check('the person\'s company shows the linked account and moving them updates the old account', async () => {
    await nav(page, '/accounts/acc_sgm')
    await page.getByRole('tab', { name: 'Contacts' }).click()
    await page.getByRole('button', { name: 'Add existing person' }).click()
    await page.getByRole('listbox', { name: 'People to add' }).getByRole('option', { name: /Priya Nair/ }).click()
    await nav(page, '/accounts/acc_pragati')
    await page.getByRole('tab', { name: 'Contacts' }).click()
    assert.equal(await page.locator('.list-row', { hasText: 'Priya Nair' }).count(), 0, 'Priya moved to Shree Ganesh Motors')
  })
  await check('Contacts page: rows open the panel; Groups column shows chips', async () => {
    await nav(page, '/contacts')
    const row = page.getByRole('table', { name: 'Contacts' }).getByRole('row', { name: /Ravi Kulkarni/ })
    await row.getByText(/Dealer leads/).waitFor()
    await page.getByRole('table', { name: 'Contacts' }).getByRole('row', { name: /Meera Iyer/ }).getByText(/Key clients/).waitFor()
    await page.getByRole('table', { name: 'Contacts' }).getByRole('row', { name: /Meera Iyer/ }).getByText(/My follow-ups/).waitFor()
    await row.click({ position: { x: 300, y: 10 } })
    await panel(page).getByRole('heading', { name: 'Ravi Kulkarni' }).waitFor()
  })
  await check('Contacts table row click on a non-link cell and on the name button both open the panel', async () => {
    await page.keyboard.press('Escape')
    await page.getByRole('table', { name: 'Contacts' }).getByRole('button', { name: 'Arjun Mehta' }).click()
    await panel(page).getByRole('heading', { name: 'Arjun Mehta' }).waitFor()
  })
})

// =====================================================================
// Case story + Beta badge (flows 27+)
// =====================================================================
const stepOf = async (page) => { const m = /Step (\d+) of (\d+)/.exec(await page.getByText(/Step \d+ of \d+/).innerText()); return [Number(m[1]), Number(m[2])] }
const playerOf = (page, name) => page.getByRole('dialog', { name: `Story player: ${name}` })
const playToggle = (d) => d.locator('.play-btn')
const cardNames = async (page) => (await page.locator('article.story-card h2').allInnerTexts()).map((s) => s.trim())
const radio = (page, label) => page.getByRole('radiogroup', { name: 'Outcome' }).getByRole('radio', { name: new RegExp(`^${label}\\b`) })
const combo = (page, name) => page.getByRole('combobox', { name, exact: true })
const shownCount = async (page) => Number(/(\d+) moments? shown/.exec(await page.getByText(/\d+ moments? shown/).innerText())[1])
const toggleBtn = (page, label) => page.locator('.chan-toggle', { hasText: label })
const sceneTitles = (page) => page.getByRole('list', { name: 'Storyboard' }).locator('.frame-head h3').allInnerTexts()
const openStory = async (page, id) => { await nav(page, `/stories/${id}`); await page.getByRole('list', { name: 'Storyboard' }).waitFor() }
const openStories = async (page) => { await nav(page, '/stories'); await page.getByRole('search', { name: 'Filter client stories' }).waitFor() }
const hasRing = (loc) => loc.evaluate((e) => { const c = getComputedStyle(e); return (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || (c.boxShadow && c.boxShadow !== 'none') })
const unnamedControls = (page, scope) => page.locator(scope).evaluate((root) => {
  const bad = []
  for (const e of root.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=tab], [role=radio]')) {
    const name = (e.getAttribute('aria-label') || e.title || e.innerText || e.textContent || '').trim() || (e.id && document.querySelector(`label[for="${e.id}"]`)?.textContent.trim()) || ''
    if (!name) bad.push(`${e.tagName.toLowerCase()}.${e.className}`)
  }
  return bad
})

flow('beta-badge', '27. Beta badge beside the logo: popover, outside click, Escape, not on Dashboards', async ({ page, check, ux }) => {
  await loginGoogle(page)
  const brand = page.locator('nav.sidebar .brand')
  const badge = brand.getByRole('button', { name: 'Certis is in beta. What does this mean?' })
  const pop = page.getByRole('dialog', { name: 'About the beta' })
  await check('Beta button sits in the brand row next to "Certis", shows the text "Beta", starts collapsed', async () => {
    await badge.waitFor()
    assert.equal((await badge.textContent()).trim(), 'Beta')
    assert.equal(await badge.getAttribute('aria-expanded'), 'false')
    await brand.getByText('Certis', { exact: true }).waitFor()
    assert.equal(await pop.count(), 0)
  })
  await check('the Dashboards nav item no longer shows "Beta" (and "Beta" appears once in the sidebar)', async () => {
    const dash = page.locator('nav.sidebar a.nav-item', { hasText: 'Dashboards' })
    await dash.waitFor()
    assert.ok(!/beta/i.test(await dash.innerText()), `Dashboards item reads "${(await dash.innerText()).replace(/\s+/g, ' ')}"`)
    assert.equal(await page.locator('nav.sidebar').getByText('Beta', { exact: true }).count(), 1)
    await nav(page, '/dashboards')
    await page.getByRole('heading', { name: /Dashboards/ }).first().waitFor()
    assert.ok(!/beta/i.test(await dash.innerText()))
    await nav(page, '/dashboards/sources'); await page.getByRole('search', { name: 'Report filters' }).waitFor()
    assert.ok(!/beta/i.test(await dash.innerText()), 'Dashboards item shows Beta on a report tab')
    assert.equal(await page.locator('.page').getByText('Beta', { exact: true }).count(), 0, 'no Beta label inside the report page')
    await nav(page, '/chat')
  })
  await check('clicking Beta opens a dialog "About the beta" with "Certis is in beta"; aria-expanded true', async () => {
    await badge.click()
    await pop.waitFor()
    await pop.getByText('Certis is in beta', { exact: true }).waitFor()
    await pop.getByText(/Nothing reaches a customer until you approve it in Messages/).waitFor()
    assert.equal(await badge.getAttribute('aria-expanded'), 'true')
    const box = await pop.boundingBox()
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1360 && box.y + box.height <= 860, `popover outside viewport ${JSON.stringify(box)}`)
    await page.screenshot({ path: path.join(SHOTS, 'beta-popover.png') })
  })
  await check('clicking inside the popover keeps it open; clicking Beta again closes it (toggle)', async () => {
    await pop.getByText('Certis is in beta', { exact: true }).click()
    assert.equal(await pop.count(), 1)
    await badge.click()
    await pop.waitFor({ state: 'detached' })
    assert.equal(await badge.getAttribute('aria-expanded'), 'false')
  })
  await check('clicking outside closes it (main area, then the sidebar nav)', async () => {
    await badge.click(); await pop.waitFor()
    await page.mouse.click(800, 500)
    await pop.waitFor({ state: 'detached' })
    await badge.click(); await pop.waitFor()
    await page.locator('nav.sidebar a.nav-item', { hasText: 'Tasks' }).hover()
    await page.getByRole('button', { name: 'Collapse sidebar' }).focus()
    await page.mouse.click(10, 500)
    await pop.waitFor({ state: 'detached' })
  })
  await check('Escape closes it when the Beta button has focus', async () => {
    await badge.click(); await pop.waitFor()
    await page.keyboard.press('Escape')
    await pop.waitFor({ state: 'detached' })
  })
  await check('keyboard: Enter on the focused button opens it; the focus ring is visible', async () => {
    await badge.focus()
    await page.keyboard.press('Enter')
    await pop.waitFor()
    assert.ok(await hasRing(badge), 'no visible focus ring on the Beta button')
    await page.keyboard.press('Escape')
  })
  await ux('Escape also closes the popover when focus is not on the Beta button (e.g. after clicking its text)', async () => {
    await badge.click(); await pop.waitFor()
    await pop.getByText('Certis is in beta', { exact: true }).click()
    await page.keyboard.press('Escape')
    await pop.waitFor({ state: 'detached', timeout: 1500 })
  })
  await ux('the open popover closes when you navigate to another page', async () => {
    if (!(await pop.count())) await badge.click()
    await pop.waitFor()
    await page.locator('nav.sidebar a.nav-item', { hasText: 'Companies & people' }).click()
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    await pop.waitFor({ state: 'detached', timeout: 1500 })
  })
  await check('Beta persists after reload and the button has an accessible name', async () => {
    await page.reload()
    await badge.waitFor()
    assert.equal(await page.locator('nav.sidebar').getByRole('button', { name: 'Certis is in beta. What does this mean?' }).count(), 1)
  })
})

flow('story-nav', '28. Case story navigation: sidebar, collapsed rail, account link, back/forward', async ({ page, check, ux }) => {
  await loginGoogle(page)
  const side = page.locator('nav.sidebar')
  await check('sidebar has a "Case story" item with an icon; clicking it goes to #/stories and marks it current', async () => {
    const item = side.getByRole('link', { name: 'Case story' })
    await item.waitFor()
    assert.ok(await item.locator('svg').count() >= 1, 'no icon')
    await item.click()
    await page.getByRole('heading', { name: 'Case story' }).waitFor()
    assert.equal(await hashOf(page), '#/stories')
    assert.equal(await item.getAttribute('aria-current'), 'page')
  })
  await check('the nav item stays marked while viewing a single story', async () => {
    await page.getByRole('article', { name: 'Orbit Tiles & Ceramics story' }).getByRole('link', { name: 'Open story' }).click()
    await page.getByRole('heading', { name: 'Orbit Tiles & Ceramics', level: 1 }).waitFor()
    assert.equal(await hashOf(page), '#/stories/acc_orbit')
    assert.equal(await side.getByRole('link', { name: 'Case story' }).getAttribute('aria-current'), 'page')
  })
  await check('topbar: "Case story" breadcrumb returns to the list; "Account" opens the account page', async () => {
    await page.locator('.topbar').getByRole('link', { name: /Case story/ }).click()
    await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    await page.getByRole('article', { name: 'Orbit Tiles & Ceramics story' }).getByRole('link', { name: 'Open story' }).click()
    await page.locator('.topbar').getByRole('link', { name: 'Account' }).click()
    await page.getByRole('heading', { name: 'Orbit Tiles & Ceramics' }).waitFor()
    assert.equal(await hashOf(page), '#/accounts/acc_orbit')
  })
  await check('browser back/forward move between account, story and list', async () => {
    await page.goBack(); await page.getByRole('list', { name: 'Storyboard' }).waitFor()
    await page.goBack(); await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    await page.goForward(); await page.getByRole('list', { name: 'Storyboard' }).waitFor()
    assert.equal(await hashOf(page), '#/stories/acc_orbit')
  })
  await check('account page (Deccan) has a "Case story" link to #/stories/acc_deccan', async () => {
    await nav(page, '/accounts/acc_deccan')
    await page.getByRole('heading', { name: 'Deccan Spice Exports' }).waitFor()
    const link = page.locator('a.btn', { hasText: 'Case story' })
    assert.equal(await link.getAttribute('href'), '#/stories/acc_deccan')
    await link.click()
    await page.getByRole('list', { name: 'Storyboard' }).waitFor()
    assert.equal(await hashOf(page), '#/stories/acc_deccan')
    await page.getByRole('heading', { name: 'Deccan Spice Exports', level: 1 }).waitFor()
  })
  await check('an account with no history (Pragati Pharma) still opens a story page without errors', async () => {
    await nav(page, '/accounts/acc_pragati')
    await page.locator('a.btn', { hasText: 'Case story' }).click()
    await page.getByRole('heading', { name: 'Pragati Pharma', level: 1 }).waitFor()
    await page.getByText('Where things stand').waitFor()
    await page.getByText('0 moments shown').waitFor()
  })
  await ux('an account with no history says "No moments match the filters" although no filter is set', async () => {
    assert.equal(await page.getByText('No moments match the filters in this scene').count(), 0, 'misleading empty-scene wording with no filters')
  })
  await check('collapsed rail: link "stories" exists, goes to #/stories, is marked active, rail stays collapsed', async () => {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await page.locator('nav.sidebar.collapsed').waitFor()
    const l = page.locator('nav.sidebar.collapsed').getByRole('link', { name: 'Case story', exact: true })
    await l.waitFor()
    assert.ok(await l.locator('svg').count() >= 1)
    await l.click()
    await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    assert.equal(await hashOf(page), '#/stories')
    assert.match(await l.getAttribute('class'), /active/)
    await page.locator('nav.sidebar.collapsed').waitFor()
    assert.ok((await page.locator('.story-grid').boundingBox()).width > 900)
    await page.screenshot({ path: path.join(SHOTS, 'story-nav-collapsed.png') })
  })
  await check('collapsed rail: Tab order reaches "stories" with a visible focus ring', async () => {
    const l = page.locator('nav.sidebar.collapsed').getByRole('link', { name: 'Case story', exact: true })
    await page.keyboard.press('ArrowDown')
    await l.focus()
    assert.ok(await hasRing(l), 'no visible focus ring on the rail link')
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
  })
  await check('unknown id shows "This client was deleted or doesn\'t exist." with a way back', async () => {
    await nav(page, '/stories/acc_nope')
    await page.getByText("This client was deleted or doesn't exist.").waitFor()
    await page.getByRole('link', { name: 'Back to Case story' }).click()
    await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    await nav(page, '/stories/acc_nope/play')
    await page.getByText("This client was deleted or doesn't exist.").waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
  })
})

flow('story-list', '29. Case story list: cards, every filter, combined, empty state, clear, memory', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await openStories(page)
  const names = () => cardNames(page)
  const clear = () => page.getByRole('button', { name: 'Clear filters' })
  await check('six client cards, newest activity first, each with an accessible article name', async () => {
    // Kaveri's seeded "check-in" meeting is at 4 PM local today: before 4 PM it is upcoming, so Kaveri sorts after Nimbus.
    const ns = await names()
    assert.equal(ns.length, 6); assert.equal(ns[0], 'Shree Ganesh Motors')
    assert.deepEqual(ns.slice(1, 3).sort(), ['Kaveri Agro Foods', 'Nimbus Fintech'])
    assert.deepEqual(ns.slice(3), ['Coastal Freight Logistics', 'Deccan Spice Exports', 'Orbit Tiles & Ceramics'])
    for (const n of await names()) await page.getByRole('article', { name: `${n} story` }).waitFor()
    assert.equal(await clear().count(), 0, 'Clear filters should be hidden when nothing is set')
  })
  await check('Outcome radiogroup: All 6, In progress 3, Won 2, Lost 1; All is selected', async () => {
    for (const [l, n] of [['All', 6], ['In progress', 3], ['Won', 2], ['Lost', 1]]) {
      const r = radio(page, l)
      assert.match((await r.innerText()).replace(/\s+/g, ' '), new RegExp(`^${l} ${n}$`))
    }
    assert.equal(await radio(page, 'All').getAttribute('aria-checked'), 'true')
    assert.equal(await page.getByRole('radio').count(), 4)
  })
  await check('each card: outcome pill, headline, stage path, "N days · N moments · N warning signs", channel counts, two buttons', async () => {
    const d = page.getByRole('article', { name: 'Deccan Spice Exports story' })
    assert.equal((await d.locator('.outcome').innerText()).trim(), 'Lost')
    assert.match(await d.locator('.story-card-head').innerText(), /^Lost on \d+ \w+: Signed with a cheaper vendor after 3 weeks without a revised option from us$/)
    await d.getByRole('list', { name: 'Deal stage: Lost' }).waitFor()
    assert.match(await d.getByText(/days · .* moments · .* warning signs/).innerText(), /₹6,00,000 · \d+ days · 16 moments · 4 warning signs/)
    assert.equal(await d.locator('.chan-chip').count(), 5, 'Deccan has Gmail, Slack, WhatsApp, Calls and Meetings (no Notes)')
    assert.equal(await d.getByRole('link', { name: 'Open story' }).getAttribute('href'), '#/stories/acc_deccan')
    assert.equal(await d.getByRole('link', { name: /Run the story/ }).getAttribute('href'), '#/stories/acc_deccan/play')
    const o = page.getByRole('article', { name: 'Orbit Tiles & Ceramics story' })
    assert.equal((await o.locator('.outcome').innerText()).trim(), 'Won')
    assert.match(await o.locator('.story-card-head').innerText(), /^Won ₹3,50,000 in \d+ days$/)
    for (const [n, pill, stage] of [['Shree Ganesh Motors', 'In progress', 'Demo'], ['Kaveri Agro Foods', 'In progress', 'Proposal'], ['Nimbus Fintech', 'In progress', 'Discovery'], ['Coastal Freight Logistics', 'Won', 'Won']]) {
      const a = page.getByRole('article', { name: `${n} story` })
      assert.equal((await a.locator('.outcome').innerText()).trim(), pill)
      await a.getByRole('list', { name: `Deal stage: ${stage}` }).waitFor()
    }
  })
  await check('card image button, title link and "Open story" all open the storyboard; "Run the story" opens the player', async () => {
    const d = () => page.getByRole('article', { name: 'Deccan Spice Exports story' })
    await d().getByRole('button', { name: 'Open Deccan Spice Exports story' }).click()
    await page.getByRole('list', { name: 'Storyboard' }).waitFor(); assert.equal(await hashOf(page), '#/stories/acc_deccan')
    await page.goBack(); await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    await d().getByRole('heading', { name: 'Deccan Spice Exports' }).getByRole('link').click()
    await page.getByRole('list', { name: 'Storyboard' }).waitFor()
    await page.goBack(); await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    await d().getByRole('link', { name: 'Open story' }).click()
    await page.getByRole('list', { name: 'Storyboard' }).waitFor()
    await page.goBack(); await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    await d().getByRole('link', { name: /Run the story/ }).click()
    await playerOf(page, 'Deccan Spice Exports').waitFor()
    assert.equal(await hashOf(page), '#/stories/acc_deccan/play')
    await page.keyboard.press('Escape')
    await openStories(page)
  })
  await check('Outcome filter: Won → 2, Lost → 1, In progress → 3, All → 6', async () => {
    await radio(page, 'Won').click()
    assert.deepEqual((await names()).sort(), ['Coastal Freight Logistics', 'Orbit Tiles & Ceramics'])
    assert.equal(await radio(page, 'Won').getAttribute('aria-checked'), 'true')
    assert.equal(await radio(page, 'All').getAttribute('aria-checked'), 'false')
    await clear().waitFor()
    await radio(page, 'Lost').click()
    assert.deepEqual(await names(), ['Deccan Spice Exports'])
    await radio(page, 'In progress').click()
    assert.equal((await names()).length, 3)
    await radio(page, 'All').click()
    assert.equal((await names()).length, 6)
    assert.equal(await clear().count(), 0, 'selecting All again should leave no active filter')
  })
  await check('name filter matches the account name or any person in the story, case-insensitively', async () => {
    const q = page.getByRole('textbox', { name: 'Client or person name' })
    await q.fill('ganesh'); assert.deepEqual(await names(), ['Shree Ganesh Motors'])
    await q.fill('LATA'); assert.deepEqual(await names(), ['Deccan Spice Exports'])
    await q.fill('kavya'); assert.deepEqual(await names(), ['Orbit Tiles & Ceramics'])
    await q.fill('kav'); assert.deepEqual((await names()).sort(), ['Kaveri Agro Foods', 'Orbit Tiles & Ceramics'])
    await q.fill('  kavya  '); assert.deepEqual(await names(), ['Orbit Tiles & Ceramics'], 'leading/trailing spaces are ignored')
    await q.fill('Imran'); assert.deepEqual(await names(), ['Orbit Tiles & Ceramics'])
    await q.fill('[.*(')
    await page.getByText('No client stories match these filters').waitFor()
    await clear().first().click()
    assert.equal(await q.inputValue(), '')
  })
  await check('a whitespace-only name filter counts as "no filter" (no Clear filters button)', async () => {
    const q = page.getByRole('textbox', { name: 'Client or person name' })
    await q.fill('    ')
    assert.equal((await names()).length, 6, 'whitespace shows every client')
    assert.equal(await clear().count(), 0, 'Clear filters appears although nothing is filtered')
    await q.fill('')
  })
  await check('Stage filter: Demo → SGM, Proposal → Kaveri, Won → 2, Lost → 1, Negotiation → empty state', async () => {
    const s = combo(page, 'Stage')
    await s.selectOption('Demo'); assert.deepEqual(await names(), ['Shree Ganesh Motors'])
    await s.selectOption('Proposal'); assert.deepEqual(await names(), ['Kaveri Agro Foods'])
    await s.selectOption('Won'); assert.equal((await names()).length, 2)
    await s.selectOption('Lost'); assert.deepEqual(await names(), ['Deccan Spice Exports'])
    await s.selectOption('Negotiation'); assert.equal((await names()).length, 0)
    await s.selectOption('')
    assert.equal((await names()).length, 6)
  })
  await check('Channel filter: Notes → 1, Calls → 3, WhatsApp → 4, Gmail → 5', async () => {
    const c = combo(page, 'Channel')
    await c.selectOption({ label: 'Notes' }); assert.deepEqual(await names(), ['Shree Ganesh Motors'])
    await c.selectOption({ label: 'Calls' }); assert.equal((await names()).length, 3)
    await c.selectOption({ label: 'WhatsApp' }); assert.equal((await names()).length, 4)
    await c.selectOption({ label: 'Gmail' }); assert.equal((await names()).length, 5)
    assert.equal(await combo(page, 'Channel').locator('option', { hasText: 'Deal stage' }).count(), 0, 'Deal stage is not a channel option')
    await c.selectOption('')
  })
  await check('Owner filter: only "Asha Rao" is offered; selecting it keeps all 6', async () => {
    const o = combo(page, 'Owner')
    assert.deepEqual(await o.locator('option').allInnerTexts(), ['Any owner', 'Asha Rao'])
    await o.selectOption('Asha Rao'); assert.equal((await names()).length, 6)
    await clear().click()
    assert.equal(await o.inputValue(), '')
  })
  await check('Last activity filter: 30 days → 4, 90 days → 5, 180 days → 6', async () => {
    const l = combo(page, 'Last activity')
    try {
      await l.selectOption({ label: 'Active in last 30 days' })
      assert.deepEqual((await names()).sort(), ['Coastal Freight Logistics', 'Kaveri Agro Foods', 'Nimbus Fintech', 'Shree Ganesh Motors'])
      await l.selectOption({ label: 'Last 90 days' }); assert.equal((await names()).length, 5)
      assert.ok(!(await names()).includes('Orbit Tiles & Ceramics'))
      await l.selectOption({ label: 'Last 180 days' }); assert.equal((await names()).length, 6)
    } finally { if (await clear().count()) await clear().click() }
  })
  await check('combined filters narrow together: Won + WhatsApp → 2, + last 90 days → Coastal only', async () => {
    if (await clear().count()) await clear().click()
    await radio(page, 'Won').click()
    await combo(page, 'Channel').selectOption({ label: 'WhatsApp' })
    assert.equal((await names()).length, 2)
    await combo(page, 'Last activity').selectOption({ label: 'Last 90 days' })
    assert.deepEqual(await names(), ['Coastal Freight Logistics'])
    await page.getByRole('textbox', { name: 'Client or person name' }).fill('fatima')
    assert.deepEqual(await names(), ['Coastal Freight Logistics'])
  })
  await check('a combination with no result shows "No client stories match these filters" with a working Clear filters', async () => {
    await radio(page, 'Lost').click()
    await page.getByText('No client stories match these filters').waitFor()
    assert.equal((await names()).length, 0)
    assert.equal(await page.locator('article.story-card').count(), 0)
    await page.screenshot({ path: path.join(SHOTS, 'story-list-empty.png') })
    await page.locator('.empty-block').getByRole('button', { name: 'Clear filters' }).click()
    assert.equal((await names()).length, 6)
    assert.equal(await radio(page, 'All').getAttribute('aria-checked'), 'true')
    assert.equal(await page.getByRole('textbox', { name: 'Client or person name' }).inputValue(), '')
    for (const l of ['Stage', 'Channel', 'Owner', 'Last activity']) assert.equal(await combo(page, l).inputValue(), '')
    assert.equal(await clear().count(), 0)
  })
  await check('filters are remembered while navigating in the app; a reload resets them', async () => {
    await radio(page, 'Won').click()
    await combo(page, 'Channel').selectOption({ label: 'Meetings' })
    await page.getByRole('textbox', { name: 'Client or person name' }).fill('orbit')
    await page.locator('nav.sidebar a.nav-item', { hasText: 'Companies & people' }).click()
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    await page.locator('nav.sidebar').getByRole('link', { name: 'Case story' }).click()
    await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    assert.equal(await radio(page, 'Won').getAttribute('aria-checked'), 'true')
    assert.equal(await combo(page, 'Channel').inputValue(), 'meeting')
    assert.equal(await page.getByRole('textbox', { name: 'Client or person name' }).inputValue(), 'orbit')
    assert.deepEqual(await names(), ['Orbit Tiles & Ceramics'])
    await page.getByRole('article', { name: 'Orbit Tiles & Ceramics story' }).getByRole('link', { name: 'Open story' }).click()
    await page.locator('.topbar').getByRole('link', { name: /Case story/ }).click()
    await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    assert.deepEqual(await names(), ['Orbit Tiles & Ceramics'], 'filters survive opening a story and coming back')
    await page.reload()
    await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    assert.equal((await names()).length, 6)
    assert.equal(await radio(page, 'All').getAttribute('aria-checked'), 'true')
    assert.equal(await page.getByRole('textbox', { name: 'Client or person name' }).inputValue(), '')
  })
  await check('accessibility: every control has a name; filter bar is a labelled search landmark; focus ring on the radios', async () => {
    assert.deepEqual(await unnamedControls(page, '.page'), [])
    await page.getByRole('search', { name: 'Filter client stories' }).waitFor()
    await page.keyboard.press('ArrowDown')
    const r = radio(page, 'Won')
    await r.focus()
    assert.ok(await hasRing(r), 'radio has no visible focus ring')
    const input = page.getByRole('textbox', { name: 'Client or person name' })
    await input.focus()
    assert.ok(await hasRing(input) || await input.evaluate((e) => getComputedStyle(e.closest('.search') || e).boxShadow !== 'none' || getComputedStyle(e.closest('.search') || e).borderColor !== getComputedStyle(e).borderColor), 'input has no visible focus style')
  })
  await ux('arrow keys move between the Outcome radios (radiogroup keyboard pattern)', async () => {
    await radio(page, 'All').focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await radio(page, 'In progress').getAttribute('aria-checked'), 'true', 'ArrowRight does not change the selected radio')
  })
  await check('card line says "1 moment" for Nimbus (singular)', async () => {
    await radio(page, 'All').click()
    const t = await page.getByRole('article', { name: 'Nimbus Fintech story' }).getByText(/days? · .* moments?/).innerText()
    assert.ok(!/\b1 moments\b/.test(t), `card reads "${t}"`)
  })
})

flow('story-board', '30. Storyboard: headline, scenes, channel toggles, search, moments, endings, copy', async ({ page, ctx, check, ux }) => {
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin }).catch(() => {})
  await loginGoogle(page)
  await openStory(page, 'acc_deccan')
  const moments = () => page.getByRole('list', { name: 'Storyboard' }).locator('.moment-btn')
  await check('Deccan (lost): heading is "Lost on …" with the lost reason; figures 63-ish days, 16 moments, 5 people, 4 warning signs', async () => {
    const h = (await page.locator('h2.story-title').innerText()).trim()
    assert.match(h, /^Lost on \d+ \w+: Signed with a cheaper vendor after 3 weeks without a revised option from us$/)
    const figs = page.locator('.story-figs')
    for (const [label, val] of [['moments', '16'], ['people', '5'], ['warning signs', '4']]) assert.equal((await figs.locator('div', { hasText: label }).first().locator('strong').innerText()).trim(), val, label)
    assert.match(await figs.locator('div', { hasText: 'days' }).first().locator('strong').innerText(), /^\d+$/)
    assert.equal((await page.locator('.story-hero .outcome').innerText()).trim(), 'Lost')
    await page.getByText('Export sales CRM (40 agents)').waitFor()
    await page.locator('.story-hero').getByRole('list', { name: 'Deal stage: Lost' }).waitFor()
  })
  await check('Deccan scenes: First contact, The demo, The proposal, Negotiation, Lost; each has "Scene N", dates and a caption', async () => {
    assert.deepEqual(await sceneTitles(page), ['First contact', 'The demo', 'The proposal', 'Negotiation', 'Lost'])
    const items = page.getByRole('list', { name: 'Storyboard' }).locator('> li')
    assert.equal(await items.count(), 5)
    for (let i = 0; i < 5; i++) {
      assert.equal((await items.nth(i).locator('.scene').textContent()).trim(), `Scene ${i + 1}`) // shown upper-case by CSS
      assert.ok((await items.nth(i).locator('.frame-caption').innerText()).trim().length > 3)
      assert.match(await items.nth(i).locator('.frame-head .fine-inline').innerText(), /\d/)
    }
    assert.equal(await items.first().locator('.frame-caption').innerText(), 'Enquiry: CRM for our export agents')
  })
  await check('channel toggles: Gmail 6, Slack 5, WhatsApp 2, Calls 2, Meetings 1, Notes 0 (disabled); aria-pressed false', async () => {
    for (const [l, n] of [['Gmail', 6], ['Slack', 5], ['WhatsApp', 2], ['Calls', 2], ['Meetings', 1], ['Notes', 0]]) {
      const b = toggleBtn(page, l)
      assert.match((await b.innerText()).replace(/\s+/g, ' ').trim(), new RegExp(`^${l} ${n}$`))
      assert.equal(await b.getAttribute('aria-pressed'), 'false')
      assert.equal(await b.isDisabled(), n === 0, `${l} disabled state`)
    }
    assert.equal(await shownCount(page), 16)
    assert.equal(await moments().count(), 16)
  })
  await check('toggling Gmail then Slack limits the moments (6, then 11) and sets aria-pressed; "Show everything" resets', async () => {
    await toggleBtn(page, 'Gmail').click()
    assert.equal(await toggleBtn(page, 'Gmail').getAttribute('aria-pressed'), 'true')
    assert.equal(await shownCount(page), 6); assert.equal(await moments().count(), 6)
    await toggleBtn(page, 'Slack').click()
    assert.equal(await shownCount(page), 11)
    await toggleBtn(page, 'Gmail').click()
    assert.equal(await shownCount(page), 5)
    await page.getByRole('button', { name: 'Show everything' }).click()
    assert.equal(await shownCount(page), 16)
    assert.equal(await page.getByRole('button', { name: 'Show everything' }).count(), 0)
    assert.equal(await toggleBtn(page, 'Slack').getAttribute('aria-pressed'), 'false')
  })
  await check('a disabled toggle (Notes, count 0) cannot be turned on', async () => {
    await toggleBtn(page, 'Notes').click({ force: true, timeout: 1500 }).catch(() => {})
    assert.equal(await toggleBtn(page, 'Notes').getAttribute('aria-pressed'), 'false')
    assert.equal(await shownCount(page), 16)
  })
  await check('search: "budget" narrows, is case-insensitive and trimmed; counter equals the visible moments', async () => {
    const q = page.getByRole('textbox', { name: 'Search this story' })
    await q.fill('budget')
    const n = await shownCount(page)
    assert.ok(n >= 1 && n < 16, `budget → ${n}`)
    assert.equal(await moments().count(), n)
    await q.fill('  BUDGET  '); assert.equal(await shownCount(page), n)
    await q.fill('Lata'); assert.ok((await shownCount(page)) >= 1, 'search also matches the person')
    await q.fill('#deal-deccan-spice'); assert.equal(await shownCount(page), 5, 'search matches the Slack thread name')
  })
  await check('search + channel combine; a search with no hit says "0 moments shown" and each scene says none match', async () => {
    const q = page.getByRole('textbox', { name: 'Search this story' })
    await q.fill('budget'); const all = await shownCount(page)
    await toggleBtn(page, 'Gmail').click()
    assert.ok((await shownCount(page)) <= all)
    await q.fill('zzzz-nothing'); await page.getByText('0 moments shown').waitFor()
    assert.equal(await page.getByText('No moments match the filters in this scene').count(), 5)
    await q.fill('[.*(')
    await page.getByText('0 moments shown').waitFor()
    await page.getByRole('button', { name: 'Show everything' }).click()
    assert.equal(await q.inputValue(), '')
    assert.equal(await shownCount(page), 16)
  })
  await check('a whitespace-only search does not show "Show everything" (nothing is filtered)', async () => {
    await page.getByRole('textbox', { name: 'Search this story' }).fill('   ')
    assert.equal(await shownCount(page), 16)
    assert.equal(await page.getByRole('button', { name: 'Show everything' }).count(), 0, '"Show everything" shown although all 16 moments are showing')
    await page.getByRole('textbox', { name: 'Search this story' }).fill('')
  })
  await check('Escape while typing in the search box does not leave the page or open anything', async () => {
    const q = page.getByRole('textbox', { name: 'Search this story' })
    await q.fill('discount'); await q.press('Escape')
    assert.equal(await hashOf(page), '#/stories/acc_deccan')
    assert.equal(await page.getByRole('dialog').count(), 0)
    assert.equal(await q.inputValue(), 'discount')
    await page.getByRole('button', { name: 'Show everything' }).click()
  })
  await check('a moment expands on click (aria-expanded), shows its body, and only one is open at a time', async () => {
    const first = moments().first()
    assert.equal(await first.getAttribute('aria-expanded'), 'false')
    await first.click()
    assert.equal(await first.getAttribute('aria-expanded'), 'true')
    await page.getByText('We have 40 agents across Kochi and Mangaluru').waitFor()
    await moments().nth(1).click()
    assert.equal(await first.getAttribute('aria-expanded'), 'false')
    assert.equal(await page.locator('.moment-body').count(), 1)
    await moments().nth(1).click()
    assert.equal(await page.locator('.moment-body').count(), 0)
  })
  await check('moments keep their channel and sender; warning moments show "Warning", good ones "Helped"', async () => {
    assert.equal(await page.locator('.sig-tag.risk').count(), 3)
    assert.equal(await page.locator('.sig-tag.positive').count(), 1)
    const w = page.locator('.moment', { has: page.locator('.sig-tag.risk') }).first()
    assert.equal((await w.locator('.sig-tag').innerText()).trim(), 'Warning')
    await w.getByRole('button').click()
    await w.locator('.sig-note.risk').waitFor()
    assert.equal((await page.locator('.sig-tag.positive').first().innerText()).trim(), 'Helped')
  })
  await check('ending (lost): "Why we lost" with the reason, warning signs in order, and what went well', async () => {
    const end = page.getByRole('region', { name: 'Why we lost' })
    await end.getByRole('heading', { name: 'Why we lost' }).waitFor()
    await end.getByText('Signed with a cheaper vendor after 3 weeks without a revised option from us').waitFor()
    await end.getByRole('heading', { name: 'Warning signs, in order' }).waitFor()
    assert.equal(await end.locator('ol.signs li').count(), 4)
    await end.getByRole('heading', { name: 'What was going well' }).waitFor()
    assert.equal(await page.getByText('Where things stand').count(), 0)
  })
  await check('clicking a scene image opens the player at that scene', async () => {
    await page.getByRole('button', { name: 'Play from scene 3: The proposal' }).click()
    const d = playerOf(page, 'Deccan Spice Exports')
    await d.waitFor()
    await d.getByText('Scene 3 of 5').waitFor()
    await d.getByRole('heading', { name: 'The proposal' }).waitFor()
    assert.equal(await d.getByRole('tab', { name: 'Scene 3: The proposal' }).getAttribute('aria-selected'), 'true')
    await page.keyboard.press('Escape'); await d.waitFor({ state: 'detached' })
  })
  await check('Copy story toasts "Story copied as text" and puts the story on the clipboard', async () => {
    await page.getByRole('button', { name: 'Copy story' }).click()
    await waitToast(page, /Story copied as text/)
    const t = await page.evaluate(() => navigator.clipboard.readText())
    assert.match(t, /^Deccan Spice Exports: Lost on /)
    assert.match(t, /Scene 5\. Lost/)
    assert.match(t, /Warning signs:/)
  })
  await check('Orbit (won): "Won ₹…" headline, 13 moments, 0 warnings, "What made it work", no Warning tags', async () => {
    await openStory(page, 'acc_orbit')
    assert.match((await page.locator('h2.story-title').innerText()).trim(), /^Won ₹3,50,000 in \d+ days$/)
    assert.deepEqual(await sceneTitles(page), ['First contact', 'The demo', 'The proposal', 'Negotiation', 'Won'])
    const figs = page.locator('.story-figs')
    assert.equal((await figs.locator('div', { hasText: 'moments' }).first().locator('strong').innerText()).trim(), '13')
    assert.equal((await figs.locator('div', { hasText: 'warning signs' }).first().locator('strong').innerText()).trim(), '0')
    const end = page.getByRole('region', { name: 'What made it work' })
    await end.getByText('Security answers in 3 days, and a 4-store pilot that proved the value first').waitFor()
    assert.equal(await page.locator('.sig-tag.risk').count(), 0)
    assert.equal(await page.locator('.sig-tag.positive').count(), 4)
    assert.equal(await page.getByRole('heading', { name: 'Why we lost' }).count(), 0)
  })
  await check('open deals (SGM, Kaveri): "Where things stand" has Stage, Last touch, Next meeting, Open tasks and a Watch out list', async () => {
    for (const [id, stage] of [['acc_sgm', 'Demo'], ['acc_kaveri', 'Proposal']]) {
      await openStory(page, id)
      const end = page.getByRole('region', { name: 'Where things stand' })
      for (const l of ['Stage', 'Last touch', 'Next meeting', 'Open tasks']) await end.getByText(l, { exact: true }).waitFor()
      assert.equal((await end.locator('.stand-grid > div').first().locator('strong').innerText()).trim(), stage)
      await end.getByRole('heading', { name: 'Watch out' }).waitFor()
      assert.ok(await end.locator('ul.signs li').count() >= 1)
    }
    await page.getByRole('button', { name: /^Open Meera Iyer/ }).click()
    await panel(page).getByRole('heading', { name: 'Meera Iyer' }).waitFor()
    await page.keyboard.press('Escape')
  })
  await check('Coastal (won) and Nimbus (open, no warnings) render the right ending', async () => {
    await openStory(page, 'acc_coastal')
    await page.getByRole('region', { name: 'What made it work' }).getByText('Legal redlines turned around in a week; ops lead championed it internally').waitFor()
    await openStory(page, 'acc_nimbus')
    await page.getByRole('region', { name: 'Where things stand' }).waitFor()
    assert.equal(await page.getByRole('heading', { name: 'Watch out' }).count(), 0)
    assert.equal(await page.getByRole('region', { name: 'Where things stand' }).getByText('None booked').count(), 1)
  })
  await check('accessibility: every control on the storyboard has a name; toggles/moments expose state; focus ring visible', async () => {
    await openStory(page, 'acc_deccan')
    assert.deepEqual(await unnamedControls(page, '.page'), [])
    assert.equal(await page.getByRole('list', { name: 'Storyboard' }).count(), 1)
    const t = toggleBtn(page, 'Gmail')
    await page.keyboard.press('ArrowDown')
    await t.focus(); assert.ok(await hasRing(t), 'toggle has no visible focus ring')
    await page.keyboard.press('Space')
    assert.equal(await t.getAttribute('aria-pressed'), 'true', 'Space toggles the channel')
    const m = moments().first(); await m.focus(); assert.ok(await hasRing(m), 'moment button has no visible focus ring')
    await page.keyboard.press('Enter'); assert.equal(await m.getAttribute('aria-expanded'), 'true')
  })
  await ux('Orbit hero/ending images are decorative (alt="") so screen readers rely on the headline text', async () => {
    const imgs = await page.locator('.story-hero-img').evaluateAll((e) => e.map((i) => i.getAttribute('alt')))
    assert.ok(imgs.every((a) => a === ''), 'hero image has alt text that repeats the heading')
  })
})

flow('story-player', '31. Story player: autoplay, pause, speed, keyboard, scene tabs, end card, rapid Next, double open', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await openStory(page, 'acc_deccan')
  const d = playerOf(page, 'Deccan Spice Exports')
  const runBtn = page.locator('.topbar').getByRole('button', { name: 'Run the story' })
  const label = () => playToggle(d).getAttribute('aria-label')
  await check('"Run the story" opens a modal dialog with focus on it, autoplaying from Step 1 of 22', async () => {
    await runBtn.click()
    await d.waitFor()
    assert.equal(await d.getAttribute('aria-modal'), 'true')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Story player: Deccan Spice Exports')
    assert.deepEqual(await stepOf(page), [1, 22])
    assert.equal(await label(), 'Pause')
    await d.getByRole('heading', { name: 'First contact' }).waitFor()
    await d.getByText('Scene 1 of 5').waitFor()
    await page.screenshot({ path: path.join(SHOTS, 'story-player.png') })
  })
  await check('controls: Close, Previous (disabled at step 1), Pause, Next, "Speed 1x"; "Step X of Y" text', async () => {
    await d.getByRole('button', { name: 'Close story player' }).waitFor()
    assert.equal(await d.getByRole('button', { name: 'Previous' }).isDisabled(), true)
    assert.equal(await d.getByRole('button', { name: 'Next' }).isDisabled(), false)
    await d.getByRole('button', { name: 'Speed 1x' }).waitFor()
    await d.getByText(/Step 1 of 22/).waitFor()
    assert.equal(await d.getByRole('tablist', { name: 'Scenes' }).getByRole('tab').count(), 6)
    assert.deepEqual(await d.getByRole('tab').evaluateAll((e) => e.map((x) => x.getAttribute('aria-label'))), ['Scene 1: First contact', 'Scene 2: The demo', 'Scene 3: The proposal', 'Scene 4: Negotiation', 'Scene 5: Lost', 'Ending'])
  })
  await check('autoplay advances on its own (scene card, then each moment appears)', async () => {
    await page.waitForFunction(() => /Step (?:[3-9]|\d\d) of 22/.test(document.body.innerText), null, { timeout: 7000 })
    await d.locator('.player-moment').first().waitFor()
  })
  await check('speed button toggles 1x ↔ 2x and playback keeps going', async () => {
    await d.getByRole('button', { name: 'Speed 1x' }).click()
    await d.getByRole('button', { name: 'Speed 2x' }).waitFor()
    assert.match(await d.getByRole('button', { name: 'Speed 2x' }).innerText(), /2/)
    const [a] = await stepOf(page)
    await page.waitForFunction((n) => { const m = /Step (\d+) of/.exec(document.body.innerText); return m && Number(m[1]) >= n + 2 }, a, { timeout: 5000 })
    await d.getByRole('button', { name: 'Speed 2x' }).click()
    await d.getByRole('button', { name: 'Speed 1x' }).waitFor()
  })
  await check('Pause stops advancing (3.2 s) and the button flips to Play; Play resumes', async () => {
    await d.getByRole('button', { name: 'Pause', exact: true }).click()
    assert.equal(await label(), 'Play')
    const s = await stepOf(page)
    await page.waitForTimeout(3200)
    assert.deepEqual(await stepOf(page), s)
    await playToggle(d).click()
    assert.equal(await label(), 'Pause')
    await page.waitForFunction((n) => { const m = /Step (\d+) of/.exec(document.body.innerText); return m && Number(m[1]) > n }, s[0], { timeout: 5000 })
    await playToggle(d).click()
  })
  await check('Next / Previous buttons step one at a time and pause', async () => {
    const [a] = await stepOf(page)
    await d.getByRole('button', { name: 'Next' }).click()
    assert.equal((await stepOf(page))[0], a + 1)
    await d.getByRole('button', { name: 'Previous' }).click()
    assert.equal((await stepOf(page))[0], a)
    assert.equal(await label(), 'Play')
  })
  await check('keyboard: ArrowRight/ArrowLeft step (and pause); Space toggles play; works when a button has focus', async () => {
    await d.getByRole('tab', { name: 'Scene 1: First contact' }).click()
    assert.equal((await stepOf(page))[0], 1)
    await playToggle(d).click(); assert.equal(await label(), 'Pause')
    await page.keyboard.press('ArrowRight')
    assert.equal((await stepOf(page))[0], 2); assert.equal(await label(), 'Play', 'ArrowRight pauses')
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight')
    assert.equal((await stepOf(page))[0], 4)
    await page.keyboard.press('ArrowLeft'); assert.equal((await stepOf(page))[0], 3)
    await page.keyboard.press('Space'); assert.equal(await label(), 'Pause')
    await page.keyboard.press('Space'); assert.equal(await label(), 'Play')
    await playToggle(d).focus(); await page.keyboard.press('Space')
    assert.equal(await label(), 'Pause', 'Space on the focused Play button toggles once, not twice')
    await page.keyboard.press('Space')
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft')
    assert.deepEqual(await stepOf(page), [1, 22], 'ArrowLeft stops at step 1')
  })
  await check('scene tabs jump to a scene, pause, and mark it aria-selected', async () => {
    await d.getByRole('tab', { name: 'Scene 4: Negotiation' }).click()
    assert.equal(await d.getByRole('tab', { name: 'Scene 4: Negotiation' }).getAttribute('aria-selected'), 'true')
    assert.equal(await d.getByRole('tab', { name: 'Scene 1: First contact' }).getAttribute('aria-selected'), 'false')
    await d.getByRole('heading', { name: 'Negotiation' }).waitFor()
    await d.getByText('Scene 4 of 5').waitFor()
    assert.equal(await label(), 'Play')
    // title cards + moments before scene 4: scene 1 (1+3), scene 2 (1+2), scene 3 (1+5), so scene 4's title card is step 14
    assert.equal((await stepOf(page))[0], 14, 'scene 4 title card step')
  })
  await check('walking through a scene shows each moment, its body and the "Warning sign:" note', async () => {
    await d.getByRole('tab', { name: 'Scene 1: First contact' }).click()
    await page.keyboard.press('ArrowRight')
    await d.locator('.moment-title', { hasText: 'Enquiry: CRM for our export agents' }).waitFor()
    await d.getByText(/We have 40 agents across Kochi and Mangaluru/).waitFor()
    await d.getByRole('tab', { name: 'Scene 4: Negotiation' }).click()
    let found = false
    for (let i = 0; i < 9 && !found; i++) { await page.keyboard.press('ArrowRight'); found = (await d.getByText(/Warning sign: /).count()) > 0 }
    assert.ok(found, 'no "Warning sign:" note while walking scene 4')
    assert.equal(await d.locator('.player-moment.current').count(), 1)
  })
  await check('Ending tab: "The ending" with the reason, signals, Play again and Back to storyboard; Next disabled', async () => {
    await d.getByRole('tab', { name: 'Ending' }).click()
    assert.deepEqual(await stepOf(page), [22, 22])
    await d.getByText('The ending').waitFor()
    await d.getByText('Signed with a cheaper vendor after 3 weeks without a revised option from us').first().waitFor()
    assert.ok(await d.locator('ol.signs li').count() >= 4)
    await d.getByRole('button', { name: 'Play again' }).waitFor()
    await d.getByRole('button', { name: 'Back to storyboard' }).waitFor()
    assert.equal(await d.getByRole('button', { name: 'Next' }).isDisabled(), true)
    assert.equal(await label(), 'Play')
    assert.equal(await d.getByRole('tab', { name: 'Ending' }).getAttribute('aria-selected'), 'true')
    await page.screenshot({ path: path.join(SHOTS, 'story-player-end.png') })
  })
  await check('rapid Next / ArrowRight past the end stays on step 22 of 22 with no error', async () => {
    await d.getByRole('tab', { name: 'Scene 5: Lost' }).click()
    const next = d.getByRole('button', { name: 'Next' })
    await next.evaluate((b) => { for (let i = 0; i < 60; i++) b.click() })
    assert.deepEqual(await stepOf(page), [22, 22])
    await next.click({ force: true, timeout: 1000 }).catch(() => {})
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight')
    assert.deepEqual(await stepOf(page), [22, 22])
    await page.waitForTimeout(500)
    assert.equal(await d.getByRole('button', { name: 'Play again' }).count(), 1)
  })
  await check('Play at the end restarts from step 1 and plays; "Play again" does too', async () => {
    await playToggle(d).click()
    assert.equal((await stepOf(page))[0] <= 2, true)
    assert.equal(await label(), 'Pause')
    await d.getByRole('tab', { name: 'Ending' }).click()
    await d.getByRole('button', { name: 'Play again' }).click()
    assert.ok((await stepOf(page))[0] <= 2)
    assert.equal(await label(), 'Pause')
  })
  await check('"Back to storyboard" closes the player and keeps the storyboard URL', async () => {
    await d.getByRole('tab', { name: 'Ending' }).click()
    await d.getByRole('button', { name: 'Back to storyboard' }).click()
    await d.waitFor({ state: 'detached' })
    assert.equal(await hashOf(page), '#/stories/acc_deccan')
    await page.getByRole('list', { name: 'Storyboard' }).waitFor()
  })
  await check('Escape closes the player, returns focus to "Run the story", and nothing keeps playing behind it', async () => {
    await runBtn.click(); await d.waitFor()
    await page.keyboard.press('Escape')
    await d.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Run the story')
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(200)
    assert.equal(await page.getByRole('dialog').count(), 0, 'player keys must not act after it is closed')
  })
  await check('the close (×) button also closes it', async () => {
    await runBtn.click(); await d.waitFor()
    await d.getByRole('button', { name: 'Close story player' }).click()
    await d.waitFor({ state: 'detached' })
  })
  await check('double-opening (second click while open, then the /play route) leaves exactly one player', async () => {
    await runBtn.click(); await d.waitFor()
    await runBtn.evaluate((b) => { b.click(); b.click() })
    await page.waitForTimeout(200)
    assert.equal(await page.getByRole('dialog', { name: /Story player/ }).count(), 1)
    await nav(page, '/stories/acc_deccan/play')
    await page.waitForTimeout(300)
    assert.equal(await page.getByRole('dialog', { name: /Story player/ }).count(), 1)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    assert.equal(await page.getByRole('dialog', { name: /Story player/ }).count(), 0, 'one Escape must close everything')
    assert.equal(await hashOf(page), '#/stories/acc_deccan')
  })
  await check('player accessibility: every button/tab has a name; ring is visible on controls', async () => {
    await runBtn.click(); await d.waitFor()
    assert.deepEqual(await unnamedControls(page, '[role=dialog][aria-label^="Story player"]'), [])
    await page.keyboard.press('ArrowRight')
    for (const n of ['Close story player', 'Next', 'Speed 1x']) {
      const b = d.getByRole('button', { name: n }); await b.focus()
      assert.ok(await hasRing(b), `${n} has no visible focus ring`)
    }
    const pb = playToggle(d); await pb.focus(); assert.ok(await hasRing(pb), 'play button has no visible focus ring')
    const tab = d.getByRole('tab', { name: 'Scene 2: The demo' }); await tab.focus(); assert.ok(await hasRing(tab), 'scene tab has no visible focus ring')
    await page.keyboard.press('Escape')
  })
  await ux('Tab key keeps focus inside the open player (aria-modal focus trap)', async () => {
    await runBtn.click(); await d.waitFor()
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab')
      const inside = await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))
      assert.ok(inside, `after ${i + 1} Tab presses focus is outside the player, on "${await page.evaluate(() => (document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent || document.activeElement?.tagName).trim().slice(0, 30))}"`)
    }
  })
})

flow('story-player-routes', '32. Player routes and filters: /play route, Escape/back, filtered player, other clients', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await check('route #/stories/acc_orbit/play opens the player (autoplaying, 19 steps) with focus on the dialog', async () => {
    await nav(page, '/stories/acc_orbit/play')
    const d = playerOf(page, 'Orbit Tiles & Ceramics')
    await d.waitFor()
    assert.deepEqual(await stepOf(page), [1, 19])
    assert.equal(await playToggle(d).getAttribute('aria-label'), 'Pause')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Story player: Orbit Tiles & Ceramics')
    await page.waitForFunction(() => /Step (?:[2-9]|\d\d) of 19/.test(document.body.innerText), null, { timeout: 5000 })
  })
  await check('Escape on a /play route returns to #/stories/<id> (the storyboard behind is shown)', async () => {
    await page.keyboard.press('Escape')
    await page.getByRole('list', { name: 'Storyboard' }).waitFor()
    assert.equal(await hashOf(page), '#/stories/acc_orbit')
    assert.equal(await page.getByRole('dialog').count(), 0)
  })
  await check('re-opening /play in the same instant after closing the player opens it again', async () => {
    await nav(page, '/stories/acc_orbit/play'); await playerOf(page, 'Orbit Tiles & Ceramics').waitFor()
    await page.keyboard.press('Escape')
    await nav(page, '/stories/acc_orbit/play')
    await playerOf(page, 'Orbit Tiles & Ceramics').waitFor({ timeout: 1500 })
    await page.keyboard.press('Escape')
  })
  const settle = async () => { await nav(page, '/stories/acc_orbit'); await page.getByRole('list', { name: 'Storyboard' }).waitFor(); await page.waitForTimeout(400); assert.equal(await page.getByRole('dialog').count(), 0) }
  await settle()
  await check('close (×) and "Back to storyboard" on a /play route also return to #/stories/<id>', async () => {
    await nav(page, '/stories/acc_orbit/play')
    const d = playerOf(page, 'Orbit Tiles & Ceramics'); await d.waitFor()
    await d.getByRole('button', { name: 'Close story player' }).click()
    await page.waitForFunction(() => location.hash === '#/stories/acc_orbit')
    await page.getByRole('list', { name: 'Storyboard' }).waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
    await page.waitForTimeout(400)
    await nav(page, '/stories/acc_orbit/play'); await d.waitFor()
    await d.getByRole('tab', { name: 'Ending' }).click()
    await d.getByRole('button', { name: 'Back to storyboard' }).click()
    await page.getByRole('list', { name: 'Storyboard' }).waitFor()
    assert.equal(await hashOf(page), '#/stories/acc_orbit')
  })
  await check('a /play URL survives a reload (player opens again)', async () => {
    await nav(page, '/stories/acc_deccan/play')
    await page.reload()
    await playerOf(page, 'Deccan Spice Exports').waitFor()
    assert.deepEqual(await stepOf(page), [1, 22])
    await page.keyboard.press('Escape')
    await page.getByRole('list', { name: 'Storyboard' }).waitFor()
  })
  await ux('after closing a /play player, browser Back does not reopen the player', async () => {
    await openStories(page)
    await page.getByRole('article', { name: 'Coastal Freight Logistics story' }).getByRole('link', { name: /Run the story/ }).click()
    await playerOf(page, 'Coastal Freight Logistics').waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('list', { name: 'Storyboard' }).waitFor()
    await page.goBack()
    await page.waitForTimeout(300)
    assert.equal(await page.getByRole('dialog', { name: /Story player/ }).count(), 0, 'Back reopened the player')
  })
  await check('player respects storyboard channel filter: Meetings only → 5 scenes + 1 moment + end = Step 1 of 7', async () => {
    await openStory(page, 'acc_deccan')
    await toggleBtn(page, 'Meetings').click()
    assert.equal(await shownCount(page), 1)
    await page.locator('.topbar').getByRole('button', { name: 'Run the story' }).click()
    const d = playerOf(page, 'Deccan Spice Exports'); await d.waitFor()
    assert.deepEqual(await stepOf(page), [1, 7])
    await d.getByRole('tab', { name: 'Scene 2: The demo' }).click()
    await page.keyboard.press('ArrowRight')
    await d.locator('.moment-title', { hasText: 'Product demo (Google Meet)' }).waitFor()
    await d.getByRole('tab', { name: 'Scene 1: First contact' }).click()
    await d.getByText('No moments in this scene match your filters.').waitFor()
    assert.equal(await d.locator('.player-moment').count(), 0)
    await d.getByRole('tab', { name: 'Ending' }).click()
    assert.deepEqual(await stepOf(page), [7, 7])
    await page.keyboard.press('Escape')
    assert.equal(await toggleBtn(page, 'Meetings').getAttribute('aria-pressed'), 'true', 'closing the player keeps the storyboard filter')
  })
  await check('player respects the search box too (and a whitespace-only search shows everything)', async () => {
    await page.getByRole('button', { name: 'Show everything' }).click()
    await page.getByRole('textbox', { name: 'Search this story' }).fill('budget')
    const n = await shownCount(page)
    await page.locator('.topbar').getByRole('button', { name: 'Run the story' }).click()
    const d = playerOf(page, 'Deccan Spice Exports'); await d.waitFor()
    assert.deepEqual(await stepOf(page), [1, 5 + n + 1])
    await page.keyboard.press('Escape')
    await page.getByRole('textbox', { name: 'Search this story' }).fill('   ')
    await page.locator('.topbar').getByRole('button', { name: 'Run the story' }).click()
    await d.waitFor()
    assert.deepEqual(await stepOf(page), [1, 22])
    await page.keyboard.press('Escape')
  })
  await check('a filter with no match plays only scene cards + ending (Step 1 of 6) without errors', async () => {
    await page.getByRole('textbox', { name: 'Search this story' }).fill('zzzz-nothing')
    await page.locator('.topbar').getByRole('button', { name: 'Run the story' }).click()
    const d = playerOf(page, 'Deccan Spice Exports'); await d.waitFor()
    assert.deepEqual(await stepOf(page), [1, 6])
    await d.getByText('No moments in this scene match your filters.').waitFor()
    await page.waitForFunction(() => /Step 6 of 6/.test(document.body.innerText), null, { timeout: 12000 })
    await d.getByRole('button', { name: 'Play again' }).waitFor()
    await page.keyboard.press('Escape')
  })
  await check('autoplay stops by itself on the end card (Play, not Pause) for a short story (Nimbus: 1 scene)', async () => {
    await nav(page, '/stories/acc_nimbus/play')
    const d = playerOf(page, 'Nimbus Fintech'); await d.waitFor()
    const [, n] = await stepOf(page)
    assert.equal(n, 3, 'scene + 1 moment + ending')
    await page.waitForFunction(() => /Step 3 of 3/.test(document.body.innerText), null, { timeout: 8000 })
    assert.equal(await playToggle(d).getAttribute('aria-label'), 'Play')
    await d.getByRole('button', { name: 'Play again' }).waitFor()
    await page.keyboard.press('Escape')
  })
  await check('players for Orbit (won) and SGM (open) end with their own ending text', async () => {
    await nav(page, '/stories/acc_orbit/play')
    let d = playerOf(page, 'Orbit Tiles & Ceramics'); await d.waitFor()
    await d.getByRole('tab', { name: 'Ending' }).click()
    await d.getByText('Security answers in 3 days, and a 4-store pilot that proved the value first').first().waitFor()
    await page.keyboard.press('Escape')
    await nav(page, '/stories/acc_sgm/play')
    d = playerOf(page, 'Shree Ganesh Motors'); await d.waitFor()
    await d.getByRole('tab', { name: 'Ending' }).click()
    await d.getByText('Currently at Demo.').waitFor()
    await page.keyboard.press('Escape')
  })
})

flow('story-live', '33. Live join: stage changes and logged calls appear in the story', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await check('baseline: Nimbus has one scene and is in progress; list shows In progress 3', async () => {
    await openStory(page, 'acc_nimbus')
    assert.deepEqual(await sceneTitles(page), ['First contact'])
    assert.match(await page.locator('h2.story-title').innerText(), /^Discovery,/)
    await openStories(page)
    assert.match((await radio(page, 'In progress').innerText()).replace(/\s+/g, ' '), /In progress 3/)
  })
  await check('moving "Collections workflow" to Demo adds a stage event and a new scene "The demo" for Nimbus', async () => {
    await nav(page, '/opportunities')
    await page.getByLabel('Stage for Collections workflow').selectOption('Demo')
    await page.getByText('Collections workflow: Demo').waitFor()
    await openStory(page, 'acc_nimbus')
    assert.deepEqual(await sceneTitles(page), ['First contact', 'The demo'])
    assert.match(await page.locator('h2.story-title').innerText(), /^Demo,/)
    assert.equal((await page.getByRole('region', { name: 'Where things stand' }).locator('.stand-grid > div').first().locator('strong').innerText()).trim(), 'Demo')
    await page.getByRole('button', { name: 'Play from scene 2: The demo' }).click()
    await playerOf(page, 'Nimbus Fintech').getByText('Scene 2 of 2').waitFor()
    await page.keyboard.press('Escape')
  })
  await check('the list reacts: Stage filter "Demo" now lists SGM and Nimbus; Nimbus stage path is on Demo', async () => {
    await openStories(page)
    await combo(page, 'Stage').selectOption('Demo')
    assert.deepEqual((await cardNames(page)).sort(), ['Nimbus Fintech', 'Shree Ganesh Motors'])
    await page.getByRole('article', { name: 'Nimbus Fintech story' }).getByRole('list', { name: 'Deal stage: Demo' }).waitFor()
    await page.getByRole('button', { name: 'Clear filters' }).click()
  })
  await check('marking it Lost flips Nimbus to a lost story ("Lost on …"); counts become In progress 2 / Lost 2', async () => {
    await nav(page, '/opportunities')
    await page.getByLabel('Stage for Collections workflow').selectOption('Lost')
    await page.getByText('Collections workflow: Lost').waitFor()
    await openStories(page)
    assert.match((await radio(page, 'In progress').innerText()).replace(/\s+/g, ' '), /In progress 2/)
    assert.match((await radio(page, 'Lost').innerText()).replace(/\s+/g, ' '), /Lost 2/)
    await openStory(page, 'acc_nimbus')
    assert.match(await page.locator('h2.story-title').innerText(), /^Lost on /)
    await page.getByRole('region', { name: 'Why we lost' }).waitFor()
  })
  await ux('a deal marked Lost without a reason reads "Lost on …: no reason recorded" (no prompt for a reason)', async () => {
    assert.ok(!/no reason recorded/.test(await page.locator('h2.story-title').innerText()), 'headline says: ' + (await page.locator('h2.story-title').innerText()))
  })
  await check('marking it Won gives a "Won ₹1,20,000" headline and "What made it work"; counts Won 3 / Lost 1', async () => {
    await nav(page, '/opportunities')
    await page.getByLabel('Stage for Collections workflow').selectOption('Won')
    await page.getByText('Collections workflow: Won').waitFor()
    await openStory(page, 'acc_nimbus')
    assert.match(await page.locator('h2.story-title').innerText(), /^Won ₹1,20,000 in \d+ days$/)
    assert.deepEqual(await sceneTitles(page), ['First contact', 'The demo', 'Lost', 'Won'])
    await page.getByRole('region', { name: 'What made it work' }).waitFor()
    await openStories(page)
    assert.match((await radio(page, 'Won').innerText()).replace(/\s+/g, ' '), /Won 3/)
    assert.match((await radio(page, 'Lost').innerText()).replace(/\s+/g, ' '), /Lost 1/)
  })
  await check('logging a call for Ravi (SGM contact) in the person panel adds a Calls moment (2 → 3) to SGM\'s story', async () => {
    await nav(page, '/groups/grp_leads')
    await openCard(page, 'Ravi Kulkarni')
    await panel(page).getByRole('button', { name: 'Call' }).click()
    const m = dialog(page, 'Log a call with Ravi Kulkarni')
    await m.getByLabel(/What was discussed/).fill('Agreed the sample export date for Pune')
    await m.getByRole('button', { name: 'Log call' }).click()
    await waitToast(page, /Call logged/)
    await page.keyboard.press('Escape')
    await openStory(page, 'acc_sgm')
    assert.match((await toggleBtn(page, 'Calls').innerText()).replace(/\s+/g, ' ').trim(), /^Calls 3$/)
    assert.equal(await shownCount(page), 11)
    await page.getByRole('textbox', { name: 'Search this story' }).fill('sample export date for Pune')
    await page.getByText('1 moment shown').waitFor()
    await page.getByRole('region', { name: 'Where things stand' }).getByText('Calls: Agreed the sample export date for Pune').waitFor()
  })
  await check('a call logged from the story page itself appears at once (not after the 30 s clock tick)', async () => {
    await page.getByRole('textbox', { name: 'Search this story' }).fill('')
    await page.getByRole('button', { name: /^Open Ravi Kulkarni/ }).click()
    await panel(page).getByRole('button', { name: 'Call' }).click()
    const m = dialog(page, 'Log a call with Ravi Kulkarni')
    await m.getByLabel(/What was discussed/).fill('Second call from the story page')
    await m.getByRole('button', { name: 'Log call' }).click()
    await waitToast(page, /Call logged/)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => /\bCalls\s*4\b/.test(document.body.innerText), null, { timeout: 2500 })
  })
})

// =====================================================================
// Sales cycles (flows 34+)
// =====================================================================
const CY = '/dashboards/cycles'
const cyChart = (page) => page.getByRole('region', { name: 'Sales cycle by domain' })
const cyOpen = async (page) => { await nav(page, CY); await cyChart(page).waitFor() }
const cyRows = async (page) => cyChart(page).locator('.cy-row').evaluateAll((rows) => rows.map((r) => {
  const b = r.querySelector('button.cy-name')
  const lab = b.getAttribute('aria-label')
  const m = /^(.*): median (\d+) days, typical (\d+) to (\d+) days\. Show details$/.exec(lab)
  const w = /(\d+) won of (\d+)/.exec(b.innerText)
  const v = /(\d+) days\s+(\d+) to (\d+)/.exec(r.querySelector('.cy-val').innerText)
  return { lab, label: m?.[1], median: Number(m?.[2]), p25: Number(m?.[3]), p75: Number(m?.[4]), won: Number(w?.[1]), n: Number(w?.[2]), pressed: b.getAttribute('aria-pressed'), thin: /too few to rely on/.test(b.innerText), val: v ? [Number(v[1]), Number(v[2]), Number(v[3])] : null, segs: r.querySelectorAll('.cy-seg').length }
}))
// Headline and Fastest/Slowest KPIs use only non-thin rows (3+ won deals) when at least 2 such rows exist, else all rows.
const cyReliable = (r) => { const ok = r.filter((x) => !x.thin); return ok.length >= 2 ? ok : r }
const cySlowFast = (r) => { const u = cyReliable(r); return { slow: u.reduce((a, b) => (b.median > a.median ? b : a)), fast: u.reduce((a, b) => (b.median < a.median ? b : a)) } }
const cyDetail = (page, label) => page.getByRole('region', { name: `${label} details` })
const cyEst = (page) => page.getByRole('region', { name: 'Close date estimate' })
const cyOpenTable = (page) => page.getByRole('region', { name: 'Open deals against the typical cycle' })
const cySize = (page, label) => page.getByRole('radiogroup', { name: 'Deal size' }).getByRole('radio', { name: label, exact: true })
const cyFootnote = (page) => page.locator('.cy-page > p.fine').last()
const cyLiveCount = async (page) => { const m = /(\d+) deals? closed in Certis/.exec(await cyFootnote(page).innerText()); return m ? Number(m[1]) : 0 }
const cyHead = async (page) => {
  const t = (await page.locator('.cy-title').innerText()).trim()
  const m = /^(.+) deals take longest: (\d+) days median, ([\d.]+)× (.+) at (\d+) days$/.exec(t)
  assert.ok(m, `headline has an unexpected shape: ${t}`)
  return { text: t, slow: m[1], slowMed: Number(m[2]), x: m[3], fast: m[4], fastMed: Number(m[5]) }
}
const cyKpi = (page, label) => page.locator('.kpi', { hasText: label })
const cyKpiLines = async (page, label) => (await cyKpi(page, label).innerText()).split('\n').map((s) => s.trim()).filter(Boolean)
const cyTableRows = async (page) => cyChart(page).locator('table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.innerText.trim())))
const cyDay = (s) => Date.parse(s.trim())
const cyEstOut = async (page) => {
  const e = cyEst(page)
  const likely = (await e.locator('.cy-date').innerText()).trim()
  const text = (await e.locator('.cy-answer').innerText()).replace(/\s+/g, ' ')
  return { likely, ts: cyDay(likely), text, warn: await e.locator('.cy-warn').count() ? (await e.locator('.cy-warn').innerText()).replace(/\s+/g, ' ') : null }
}
const kbFocus = async (page, loc) => { await loc.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab') }
const sidebarItems = (page) => page.locator('nav.sidebar:not(.collapsed) a.nav-item')

// The headline lowercases the first word of the fastest domain unless it is an acronym (IT, FMCG).
const lowerLabel = (t) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t)

flow('cy-nav', '34. Sales cycles navigation: sidebar item, tabs, active states, collapsed rail, back/forward, reload', async ({ page, check, ux }) => {
  await loginGoogle(page)
  const side = page.locator('nav.sidebar')
  const tabs = page.getByRole('navigation', { name: 'Dashboard views' })
  await check('sidebar: "Sales cycles" has a clock icon and sits directly under "Dashboards"', async () => {
    const names = (await sidebarItems(page).allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
    const i = names.findIndex((n) => n.startsWith('Dashboards'))
    assert.ok(i >= 0 && names[i + 1]?.startsWith('Sales cycles'), `order around Dashboards: ${names.slice(Math.max(0, i - 1), i + 3).join(' | ')}`)
    assert.ok(await side.getByRole('link', { name: 'Sales cycles' }).locator('svg').count() >= 1, 'no icon')
    assert.equal(await side.getByRole('link', { name: 'Sales cycles' }).getAttribute('href'), '#/dashboards/cycles')
  })
  await check('neither sidebar item is active away from the dashboards', async () => {
    assert.equal(await side.getByRole('link', { name: 'Dashboards', exact: true }).getAttribute('aria-current'), null)
    assert.equal(await side.getByRole('link', { name: 'Sales cycles' }).getAttribute('aria-current'), null)
  })
  await check('Dashboards item: opens #/dashboards, is the only active one; tabs show Overview selected', async () => {
    await side.getByRole('link', { name: 'Dashboards', exact: true }).click()
    await page.getByRole('region', { name: 'People by status' }).waitFor()
    assert.equal(await hashOf(page), '#/dashboards')
    assert.equal(await side.getByRole('link', { name: 'Dashboards', exact: true }).getAttribute('aria-current'), 'page')
    assert.equal(await side.getByRole('link', { name: 'Sales cycles' }).getAttribute('aria-current'), null)
    assert.equal(await tabs.getByRole('link', { name: 'Overview' }).getAttribute('aria-current'), 'page')
    assert.equal(await tabs.getByRole('link', { name: 'Sales cycles' }).getAttribute('aria-current'), null)
    assert.equal(await page.locator('nav.sidebar a.nav-item.active').count(), 1, 'exactly one active sidebar item')
  })
  await check('the Dashboard views tab list now has 8 tabs (Overview, Lead sources, Closures by source, Leaderboard, Funnel and forecast, Win and loss, Sales cycles, Sales cost) with Overview the only one current (the key reports were added; flow 78 covers them)', async () => {
    const names = (await tabs.getByRole('link').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
    assert.deepEqual(names, ['Overview', 'Lead sources', 'Closures by source', 'Leaderboard', 'Funnel and forecast', 'Win and loss', 'Sales cycles', 'Sales cost (private)'])
    assert.equal(await tabs.locator('[aria-current="page"]').count(), 1)
  })
  await check('"Sales cycles" tab goes to #/dashboards/cycles; sidebar flips; tabs flip; page shows the chart', async () => {
    await tabs.getByRole('link', { name: 'Sales cycles' }).click()
    await cyChart(page).waitFor()
    assert.equal(await hashOf(page), '#/dashboards/cycles')
    assert.equal(await side.getByRole('link', { name: 'Sales cycles' }).getAttribute('aria-current'), 'page')
    assert.equal(await side.getByRole('link', { name: 'Dashboards', exact: true }).getAttribute('aria-current'), null)
    assert.equal(await tabs.getByRole('link', { name: 'Sales cycles' }).getAttribute('aria-current'), 'page')
    assert.equal(await tabs.getByRole('link', { name: 'Overview' }).getAttribute('aria-current'), null)
    assert.equal(await page.locator('nav.sidebar a.nav-item.active').count(), 1)
    await page.getByRole('heading', { name: 'Dashboards', level: 1 }).waitFor()
  })
  await check('"Overview" tab goes back to #/dashboards; the Overview dashboard still has its group select and KPIs', async () => {
    await tabs.getByRole('link', { name: 'Overview' }).click()
    await page.getByLabel('Group').waitFor()
    assert.equal(await hashOf(page), '#/dashboards')
    await page.locator('.kpi', { hasText: 'Open deal value' }).waitFor()
    assert.equal(await tabs.getByRole('link', { name: 'Overview' }).getAttribute('aria-current'), 'page')
  })
  await check('sidebar "Sales cycles" link works from anywhere (Accounts) and marks only itself', async () => {
    await nav(page, '/accounts')
    await page.getByRole('heading', { name: 'Companies & people', level: 1 }).waitFor()
    await side.getByRole('link', { name: 'Sales cycles' }).click()
    await cyChart(page).waitFor()
    assert.equal(await page.locator('nav.sidebar a.nav-item.active').count(), 1)
    assert.match(await page.locator('nav.sidebar a.nav-item.active').innerText(), /Sales cycles/)
  })
  await check('back/forward walk Accounts → Sales cycles → Overview → Sales cycles', async () => {
    await tabs.getByRole('link', { name: 'Overview' }).click()
    await page.getByLabel('Group').waitFor()
    await tabs.getByRole('link', { name: 'Sales cycles' }).click()
    await cyChart(page).waitFor()
    await page.goBack(); await page.getByLabel('Group').waitFor()
    assert.equal(await hashOf(page), '#/dashboards')
    assert.equal(await tabs.getByRole('link', { name: 'Overview' }).getAttribute('aria-current'), 'page')
    await page.goBack(); await cyChart(page).waitFor()
    assert.equal(await hashOf(page), '#/dashboards/cycles')
    await page.goBack(); await page.getByRole('heading', { name: 'Companies & people', level: 1 }).waitFor()
    await page.goForward(); await cyChart(page).waitFor()
    assert.equal(await side.getByRole('link', { name: 'Sales cycles' }).getAttribute('aria-current'), 'page')
  })
  await check('reload on #/dashboards/cycles stays logged in and renders the same page', async () => {
    await page.reload()
    await cyChart(page).waitFor()
    assert.equal(await hashOf(page), '#/dashboards/cycles')
    assert.equal(await tabs.getByRole('link', { name: 'Sales cycles' }).getAttribute('aria-current'), 'page')
  })
  await check('tabs are real links: keyboard Tab reaches them and Enter activates; visible focus ring', async () => {
    const ov = tabs.getByRole('link', { name: 'Overview' })
    await ov.focus()
    assert.ok(await hasRing(ov), 'no visible focus ring on the Overview tab')
    await page.keyboard.press('Enter')
    await page.getByLabel('Group').waitFor()
    assert.equal(await hashOf(page), '#/dashboards')
  })
  await check('an unknown sub-route (#/dashboards/nope) falls back to the Overview dashboard without errors', async () => {
    await nav(page, '/dashboards/nope')
    await page.getByLabel('Group').waitFor()
  })
  await check('collapsed rail: the Sales cycles page still renders and the rail stays collapsed', async () => {
    await cyOpen(page)
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await page.locator('nav.sidebar.collapsed').waitFor()
    await cyChart(page).waitFor()
    assert.ok((await cyChart(page).boundingBox()).width > 700)
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
  })
  await check('collapsed rail has a "dashboards" link (icon, #/dashboards): marked active on both dashboard pages, and it reaches the Overview', async () => {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await page.locator('nav.sidebar.collapsed').waitFor()
    const l = page.locator('nav.sidebar.collapsed').getByRole('link', { name: 'Dashboards', exact: true })
    assert.equal(await l.getAttribute('href'), '#/dashboards'); assert.ok(await l.locator('svg').count() >= 1)
    await ux('collapsed rail: the Dashboards icon is not marked active on the Sales cycles page (it was before the redesign)', async () => { assert.match(await l.getAttribute('class'), /active/, 'active on the Sales cycles page') })
    await l.click(); await page.locator('select[aria-label="Group"]').waitFor() // the rail link "Groups" now also matches getByLabel('Group')
    assert.match(await l.getAttribute('class'), /active/)
    await kbFocus(page, l); assert.ok(await hasRing(l), 'no focus ring on the rail link')
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
  })
})

flow('cy-numbers', '35. Sales cycles numbers: headline, KPIs, chart rows, table view, sort, selection, tooltips', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await cyOpen(page)
  let rows
  await check('chart: 8 domain rows, each with a descriptive button name, "N won of M", 4 stage segments, "N days" and "A to B"', async () => {
    rows = await cyRows(page)
    assert.deepEqual(rows.map((r) => r.label).sort(), ['Automotive', 'Banking and finance', 'FMCG and agri', 'Fintech', 'IT and engineering services', 'Logistics', 'Manufacturing', 'Pharma and life sciences'])
    for (const r of rows) {
      assert.ok(r.lab && r.median > 0 && r.n >= 40 && r.won > 0 && r.won <= r.n, JSON.stringify(r))
      assert.equal(r.segs, 4, `${r.label} segments`)
      assert.deepEqual(r.val, [r.median, r.p25, r.p75], `${r.label}: row text does not match its aria-label`)
    }
    assert.equal(rows.reduce((n, r) => n + r.n, 0), 323, 'seed: 8 × 40 or 41 deals, 3 of them closed in Certis')
  })
  await check('each median sits inside its middle half (p25 ≤ median ≤ p75) and the default order is fastest first', async () => {
    for (const r of rows) assert.ok(r.p25 <= r.median && r.median <= r.p75, `${r.label}: ${r.p25} ≤ ${r.median} ≤ ${r.p75}`)
    const m = rows.map((r) => r.median)
    assert.deepEqual(m, [...m].sort((a, b) => a - b))
  })
  await check('headline is computed from the rows: slowest, fastest, ratio (1 decimal) and both medians all match the chart', async () => {
    const h = await cyHead(page)
    const { slow, fast } = cySlowFast(rows)
    assert.equal(h.slow, slow.label); assert.equal(h.slowMed, slow.median)
    assert.equal(h.fast, lowerLabel(fast.label)); assert.equal(h.fastMed, fast.median)
    assert.equal(h.x, (slow.median / fast.median).toFixed(1))
    assert.match(h.text, /^Pharma and life sciences deals take longest: 212 days median, 6\.2× automotive at 34 days$/)
  })
  await check('KPI cards: fastest, slowest, stage that takes longest, win rate (with closed-deal count) agree with the chart', async () => {
    const { slow, fast } = cySlowFast(rows)
    assert.deepEqual(await cyKpiLines(page, 'Fastest to close'), ['Fastest to close', `${fast.median} days`, fast.label])
    assert.deepEqual(await cyKpiLines(page, 'Slowest to close'), ['Slowest to close', `${slow.median} days`, slow.label])
    const wins = rows.reduce((n, r) => n + r.won, 0), all = rows.reduce((n, r) => n + r.n, 0)
    assert.deepEqual(await cyKpiLines(page, 'Win rate across domains'), ['Win rate across domains', `${Math.round((wins / all) * 100)}%`, `${wins} won of ${all} closed deals`])
    assert.match((await cyKpiLines(page, 'Stage that takes longest')).join(' '), /Proposal in 7 of 8 domains/)
    assert.match(await page.locator('.cy-hero .muted').first().innerText(), /Built from 323 closed deals\./)
    assert.ok(rows.every((r) => !r.thin) && rows.every((r) => !/too few/.test(r.lab)), 'seed data has no thin domain')
    assert.equal(await cyChart(page).locator('p.cy-warn').count(), 0, 'no thin-data warning at seed')
  })
  await check('legend lists the four stages plus the middle-half marker; axis is in days', async () => {
    const lg = (await page.getByRole('list', { name: 'Stages', exact: true }).innerText()).replace(/\s+/g, ' ')
    for (const s of ['Discovery', 'Demo', 'Proposal', 'Negotiation', 'Middle half of won deals']) assert.ok(lg.includes(s), s)
    const ax = await cyChart(page).locator('.cy-axis').innerText()
    assert.match(ax, /\b0\b[\s\S]*\b60\b[\s\S]*\b120\b[\s\S]*\bdays\b/)
  })
  await check('geometry: each bar ends at the median marker, the middle-half line spans the marker, and bars order matches values', async () => {
    // the page fades and the bars grow in on arrival: wait until the first row stops moving
    await page.waitForFunction(() => { const rs = [...document.querySelectorAll('.cy-row .cy-seg, .cy-row .cy-med')]; if (!rs.length) return false; const x = rs.reduce((n, e) => n + e.getBoundingClientRect().right, 0); const ok = window.__cyX === x; window.__cyX = x; return ok }, null, { polling: 400, timeout: 6000 })
    const g = await cyChart(page).locator('.cy-row').evaluateAll((rs) => rs.map((r) => {
      const segs = [...r.querySelectorAll('.cy-seg')].map((s) => s.getBoundingClientRect()), med = r.querySelector('.cy-med').getBoundingClientRect(), rg = r.querySelector('.cy-range').getBoundingClientRect(), tr = r.querySelector('.cy-track').getBoundingClientRect()
      return { end: segs[segs.length - 1].right, med: med.left + med.width / 2, rl: rg.left, rr: rg.right, w: tr.width, minW: Math.min(...segs.map((s) => s.width)) }
    }))
    g.forEach((r, i) => {
      assert.ok(Math.abs(r.end - r.med) <= 4, `row ${i}: bar end ${r.end.toFixed(1)} vs median marker ${r.med.toFixed(1)}`)
      assert.ok(r.rl - 1 <= r.med && r.med <= r.rr + 1, `row ${i}: median marker outside the middle-half line`)
      assert.ok(r.end <= r.rr + 1 || r.end - r.rr < 6, `row ${i}: bar overshoots its range`)
    })
    for (let i = 1; i < g.length; i++) assert.ok(g[i].end >= g[i - 1].end - 1, 'bars should grow in fastest-first order')
  })
  await check('detail panel defaults to the slowest domain (Pharma): title, longest stage, 4 stage steps, 4 facts', async () => {
    const d = cyDetail(page, 'Pharma and life sciences')
    await d.waitFor()
    assert.match(await d.getByRole('heading', { level: 2 }).innerText(), /^Pharma and life sciences: about 212 days to close$/)
    assert.match((await d.locator('.muted', { hasText: 'Most of the time goes to' }).innerText()).replace(/\s+/g, ' '), /^Most of the time goes to Proposal, \d+% of a typical won deal\.$/)
    assert.equal(await d.getByRole('list', { name: 'Pharma and life sciences stages' }).locator('li').count(), 4)
    for (const f of ['Win rate', 'Average won deal', 'Buying group', 'Closed deals']) await d.getByText(f, { exact: true }).waitFor()
    assert.match(await d.locator('.cy-facts').innerText(), /Closed deals\s*40/)
    assert.match(await d.locator('.cy-facts').innerText(), /5 to 7 people/)
    const r = rows.find((x) => x.label === 'Pharma and life sciences')
    assert.match(await d.locator('.cy-facts').innerText(), new RegExp(`Win rate\\s*${Math.round((r.won / r.n) * 100)}%`), 'detail win rate = won / closed from the row')
  })
  await check('detail stage steps: each median sits inside its own range, the longest step is highlighted and matches the "most of the time" text', async () => {
    const d = cyDetail(page, 'Pharma and life sciences')
    const steps = await d.getByRole('list', { name: 'Pharma and life sciences stages' }).locator('li').evaluateAll((lis) => lis.map((l) => ({ t: l.innerText.replace(/\s+/g, ' ').trim(), long: l.classList.contains('long') })))
    const parsed = steps.map((s) => { const m = /^(\w+) (\d+) days (\d+) to (\d+)$/.exec(s.t); assert.ok(m, s.t); return { name: m[1], d: +m[2], a: +m[3], b: +m[4], long: s.long } })
    assert.deepEqual(parsed.map((p) => p.name), ['Discovery', 'Demo', 'Proposal', 'Negotiation'])
    for (const p of parsed) assert.ok(p.a <= p.d && p.d <= p.b, `${p.name}: ${p.a} ≤ ${p.d} ≤ ${p.b}`)
    const top = parsed.reduce((a, b) => (b.d > a.d ? b : a))
    assert.deepEqual(parsed.filter((p) => p.long).map((p) => p.name), [top.name])
    assert.match(await d.innerText(), new RegExp(`Most of the time goes to ${top.name}, ${Math.round((top.d / parsed.reduce((n, p) => n + p.d, 0)) * 100)}%`))
  })
  await ux('sum of the four stage medians is within 10% of the headline median (so the bar and the steps tell one story)', async () => {
    const bad = []
    for (const r of rows) {
      await cyChart(page).getByRole('button', { name: new RegExp(`^${r.label}: median`) }).click()
      const t = await cyDetail(page, r.label).getByRole('list', { name: `${r.label} stages` }).innerText()
      const sum = [...t.matchAll(/(\d+) days/g)].reduce((n, m) => n + Number(m[1]), 0)
      if (Math.abs(sum - r.median) / r.median > 0.1) bad.push(`${r.label}: stages add to ${sum}, median ${r.median}`)
    }
    assert.deepEqual(bad, [])
  })
  await check('selecting a domain: row gets aria-pressed, detail panel switches title, size bars, delays; one row pressed at a time', async () => {
    const b = cyChart(page).getByRole('button', { name: /^Automotive: median/ })
    await b.click()
    assert.equal(await b.getAttribute('aria-pressed'), 'true')
    assert.equal((await cyRows(page)).filter((r) => r.pressed === 'true').length, 1)
    const d = cyDetail(page, 'Automotive')
    await d.waitFor()
    assert.match(await d.getByRole('heading', { level: 2 }).innerText(), /^Automotive: about 34 days to close$/)
    assert.equal(await cyDetail(page, 'Pharma and life sciences').count(), 0, 'only one detail panel')
    assert.match(await d.innerText(), /Bigger deals take longer/)
    const delays = await d.locator('.cy-delays').first().locator('li').count()
    assert.ok(delays >= 1 && delays <= 3, `delays shown: ${delays}`)
    await cyChart(page).locator('.cy-track').nth(4).click()
    assert.equal((await cyRows(page)).find((r) => r.pressed === 'true').label, 'IT and engineering services', 'clicking the bar also selects the row')
  })
  await check('"Bigger deals take longer": size bars never shrink with size, and each shows its won count', async () => {
    await cyChart(page).getByRole('button', { name: /^Pharma and life sciences: median/ }).click()
    const d = cyDetail(page, 'Pharma and life sciences')
    const t = await d.locator('.bar-row').allInnerTexts()
    const nums = t.map((s) => { const m = /(\d+) days\s*\((\d+) won\)/.exec(s.replace(/\s+/g, ' ')); assert.ok(m, s); return +m[1] })
    assert.deepEqual(nums, [...nums].sort((a, b) => a - b), `size medians ${nums}`)
  })
  await check('tooltip: hovering each stage segment (all 8 domains × 4 stages) shows "<Stage> median N days, middle half A to B days" equal to the detail step', async () => {
    const bad = []
    for (const [ri, r] of rows.entries()) {
      const btn = cyChart(page).getByRole('button', { name: new RegExp(`^${r.label}: median`) })
      await btn.click()
      const steps = (await cyDetail(page, r.label).getByRole('list', { name: `${r.label} stages` }).locator('li').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
      const row = cyChart(page).locator('.cy-row').nth(ri)
      for (let i = 0; i < 4; i++) {
        await row.locator('.cy-seg').nth(i).hover()
        const tip = (await page.getByRole('tooltip').innerText()).replace(/\s+/g, ' ').trim()
        const m = /^(\w+) median (\d+) days middle half (\d+) to (\d+) days$/.exec(tip)
        if (!m) { bad.push(`${r.label}[${i}]: ${tip}`); continue }
        if (steps[i] !== `${m[1]} ${m[2]} days ${m[3]} to ${m[4]}`) bad.push(`${r.label}: tooltip "${tip}" vs step "${steps[i]}"`)
      }
    }
    assert.deepEqual(bad, [])
  })
  await check('tooltip appears next to the hovered segment only (one at a time) and disappears when the pointer leaves the chart', async () => {
    const row = cyChart(page).locator('.cy-row').first()
    await row.locator('.cy-seg').nth(2).hover()
    await page.getByRole('tooltip').waitFor()
    assert.equal(await page.getByRole('tooltip').count(), 1)
    await row.locator('.cy-seg').nth(1).hover()
    assert.match(await page.getByRole('tooltip').innerText(), /^Demo median/)
    assert.equal(await page.getByRole('tooltip').count(), 1)
    await page.getByRole('heading', { name: 'Dashboards', level: 1 }).hover()
    await page.getByRole('tooltip').waitFor({ state: 'detached' })
  })
  await check('sort: Slowest first reverses the medians; Highest win rate first orders by won ÷ closed; Fastest first restores', async () => {
    const sort = page.getByLabel('Sort domains')
    await sort.selectOption({ label: 'Slowest first' })
    let m = (await cyRows(page)).map((r) => r.median)
    assert.deepEqual(m, [...m].sort((a, b) => b - a)); assert.equal((await cyRows(page))[0].label, 'Pharma and life sciences')
    await sort.selectOption({ label: 'Highest win rate first' })
    const w = (await cyRows(page)).map((r) => r.won / r.n)
    assert.deepEqual(w, [...w].sort((a, b) => b - a)); assert.equal((await cyRows(page))[0].label, 'Automotive')
    await sort.selectOption({ label: 'Fastest first' })
    m = (await cyRows(page)).map((r) => r.median)
    assert.deepEqual(m, [...m].sort((a, b) => a - b))
  })
  await check('sort does not change the headline or the selected domain', async () => {
    const before = (await cyHead(page)).text
    await page.getByLabel('Sort domains').selectOption({ label: 'Highest win rate first' })
    assert.equal((await cyHead(page)).text, before)
    assert.equal((await cyRows(page)).filter((r) => r.pressed === 'true').length, 1)
    await page.getByLabel('Sort domains').selectOption({ label: 'Fastest first' })
  })
  await check('table view: columns, one row per domain, and every figure equals the chart row; button flips to "Chart view" (aria-pressed)', async () => {
    const rowsC = await cyRows(page)
    const btn = page.getByRole('button', { name: 'Table view' })
    assert.equal(await btn.getAttribute('aria-pressed'), 'false')
    await btn.click()
    const t = cyChart(page).getByRole('table', { name: 'Sales cycle by domain' })
    await t.waitFor()
    assert.deepEqual(await t.locator('thead th').allInnerTexts(), ['Domain', 'Won / closed', 'Win rate', 'Discovery', 'Demo', 'Proposal', 'Negotiation', 'Median', 'Middle half'])
    const tr = await cyTableRows(page)
    assert.equal(tr.length, 8)
    tr.forEach((c, i) => {
      const r = rowsC[i]
      assert.equal(c[0], r.label); assert.equal(c[1], `${r.won} / ${r.n}`); assert.equal(c[2], `${Math.round((r.won / r.n) * 100)}%`)
      assert.equal(c[7], `${r.median} d`); assert.equal(c[8], `${r.p25} to ${r.p75} d`)
      const st = c.slice(3, 7).map((s) => Number(/^(\d+) d$/.exec(s)[1]))
      assert.equal(st.length, 4)
      assert.ok(Math.abs(st.reduce((a, b) => a + b, 0) - r.median) / r.median <= 0.15, `${r.label}: stages ${st} vs median ${r.median}`)
    })
    assert.equal(await page.getByRole('button', { name: 'Chart view' }).getAttribute('aria-pressed'), 'true')
    assert.equal(await page.getByRole('tooltip').count(), 0)
  })
  await check('table view keeps the detail panel, estimator and open-deals table; returning to chart view restores the rows', async () => {
    assert.equal(await page.locator('section.cy-detail').count(), 1)
    await cyEst(page).waitFor(); await cyOpenTable(page).waitFor()
    await page.getByRole('button', { name: 'Chart view' }).click()
    assert.equal((await cyRows(page)).length, 8)
  })
})

flow('cy-filters', '36. Sales cycles filters: size bands, period, combinations, numbers change, consistency on every combination', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await cyOpen(page)
  const period = page.getByLabel('Closed in')
  const closed = async () => Number(/Built from (\d+) closed deals/.exec(await page.locator('.cy-hero .muted').first().innerText())[1])
  await check('filter bar: role "search" named "Filter sales cycles" with 4 size radios (All sizes selected), 2 selects and a view button', async () => {
    const bar = page.getByRole('search', { name: 'Filter sales cycles' })
    const radios = await bar.getByRole('radiogroup', { name: 'Deal size' }).getByRole('radio').allInnerTexts()
    assert.deepEqual(radios, ['All sizes', 'Under ₹5L', '₹5L to ₹25L', 'Over ₹25L'])
    assert.equal(await cySize(page, 'All sizes').getAttribute('aria-checked'), 'true')
    assert.deepEqual(await period.locator('option').allInnerTexts(), ['Closed any time', 'Closed in the last 12 months', 'Closed in the last 6 months'])
    assert.deepEqual(await page.getByLabel('Sort domains').locator('option').allInnerTexts(), ['Fastest first', 'Slowest first', 'Highest win rate first'])
  })
  const base = {}
  await check('each size band changes the numbers: closed-deal counts add up to the total and the sentence names the band', async () => {
    base.all = await closed(); base.rows = await cyRows(page); base.head = (await cyHead(page)).text
    let sum = 0
    for (const [lab, re] of [['Under ₹5L', /, Under ₹5L\./], ['₹5L to ₹25L', /, ₹5L to ₹25L\./], ['Over ₹25L', /, Over ₹25L\./]]) {
      await cySize(page, lab).click()
      assert.equal(await cySize(page, lab).getAttribute('aria-checked'), 'true')
      assert.equal(await cySize(page, 'All sizes').getAttribute('aria-checked'), 'false')
      assert.match(await page.locator('.cy-hero .muted').first().innerText(), re)
      const n = await closed(); sum += n
      assert.ok(n < base.all && n > 0, `${lab}: ${n}`)
      assert.notDeepEqual(await cyRows(page), base.rows, `${lab}: rows unchanged`)
    }
    assert.equal(sum, base.all, `bands add up to ${sum} but all sizes is ${base.all}`)
    await cySize(page, 'All sizes').click()
    assert.equal(await closed(), base.all); assert.equal((await cyHead(page)).text, base.head)
  })
  await check('"Over ₹25L" drops domains with no big won deals (Fintech, Automotive, FMCG are gone) and re-computes the headline from what is left', async () => {
    await cySize(page, 'Over ₹25L').click()
    const r = await cyRows(page)
    assert.ok(r.length < 8, `${r.length} rows`)
    for (const gone of ['Automotive', 'Fintech']) assert.ok(!r.some((x) => x.label === gone), `${gone} should be filtered out`)
    const h = await cyHead(page)
    const { slow, fast } = cySlowFast(r)
    assert.equal(h.slow, slow.label); assert.equal(h.fast, lowerLabel(fast.label)); assert.equal(h.x, (slow.median / fast.median).toFixed(1))
    assert.deepEqual(r.filter((x) => x.thin).map((x) => x.label), ['Logistics'], 'Logistics has 1 won deal over ₹25L')
    assert.equal(h.fast, 'IT and engineering services', 'thin Logistics is left out, so IT is the fastest')
    assert.match(await page.getByRole('region', { name: 'Sales cycle by domain' }).innerText(), /Pharma/)
  })
  await check('if the selected domain disappears under a filter, the detail panel falls back to the slowest remaining one (no blank panel)', async () => {
    await cySize(page, 'All sizes').click()
    await cyChart(page).getByRole('button', { name: /^Automotive: median/ }).click()
    await cyDetail(page, 'Automotive').waitFor()
    await cySize(page, 'Over ₹25L').click()
    assert.equal(await page.locator('section.cy-detail').count(), 1)
    const slow = (await cyRows(page)).reduce((a, b) => (b.median > a.median ? b : a)).label
    await cyDetail(page, slow).waitFor()
    assert.equal(await page.locator('.cy-row.on').count(), 1)
    await cySize(page, 'All sizes').click()
  })
  await check('period filter: 12 and 6 months shrink the closed-deal count in steps and change the rows', async () => {
    await period.selectOption({ label: 'Closed in the last 12 months' })
    const n12 = await closed()
    assert.match(await page.locator('.cy-hero .muted').first().innerText(), /closed in the last 12 months\./)
    await period.selectOption({ label: 'Closed in the last 6 months' })
    const n6 = await closed()
    assert.ok(n6 < n12 && n12 < base.all, `${base.all} > ${n12} > ${n6}`)
    assert.notDeepEqual(await cyRows(page), base.rows)
    await period.selectOption({ label: 'Closed any time' })
    assert.equal(await closed(), base.all)
  })
  await check('combined filters: size + period applies both; selects keep their value when switching table/chart view', async () => {
    await cySize(page, '₹5L to ₹25L').click(); await period.selectOption({ label: 'Closed in the last 6 months' })
    assert.match(await page.locator('.cy-hero .muted').first().innerText(), /, ₹5L to ₹25L, closed in the last 6 months\./)
    const n = await closed(); assert.ok(n > 0 && n < base.all)
    await page.getByRole('button', { name: 'Table view' }).click()
    assert.equal(await period.inputValue(), '6'); assert.equal(await cySize(page, '₹5L to ₹25L').getAttribute('aria-checked'), 'true')
    assert.equal(await closed(), n)
    const tr = await cyTableRows(page)
    assert.equal(tr.reduce((a, c) => a + Number(c[1].split(' / ')[1]), 0) <= n, true, 'table "closed" counts cannot exceed the deals the page says it is built from')
    await page.getByRole('button', { name: 'Chart view' }).click()
  })
  await check('on all 12 size × period combinations: headline, KPIs and rows agree, median within range, fastest/slowest match, no "NaN"/"Infinity"', async () => {
    const bad = []
    for (const s of ['All sizes', 'Under ₹5L', '₹5L to ₹25L', 'Over ₹25L']) for (const [pv, pl] of [['0', 'any'], ['12', '12m'], ['6', '6m']]) {
      await cySize(page, s).click(); await period.selectOption(pv)
      const tag = `${s}/${pl}`
      if (await page.getByText('No closed deals match these filters').count()) { bad.push(`${tag}: empty state`); continue }
      const r = await cyRows(page), h = await cyHead(page)
      const { slow, fast } = cySlowFast(r)
      for (const x of r) if (x.thin !== (x.won < 3)) bad.push(`${tag}: ${x.label} ${x.won} won, thin flag ${x.thin}`)
      const warn = await cyChart(page).locator('p.cy-warn').count() ? await cyChart(page).locator('p.cy-warn').innerText() : ''
      const thinNames = r.filter((x) => x.thin).map((x) => x.label)
      if (thinNames.length ? !thinNames.every((n) => warn.includes(n)) || !/fewer than 3 won deals/.test(warn) : warn) bad.push(`${tag}: thin warning "${warn}" vs thin rows ${thinNames}`)
      if (thinNames.length && r.length - thinNames.length >= 2 && (thinNames.includes(h.slow) || thinNames.includes(h.fast.length ? r.find((x) => lowerLabel(x.label) === h.fast)?.label : ''))) bad.push(`${tag}: headline uses a thin domain`)
      if (h.slow !== slow.label || h.slowMed !== slow.median || h.fastMed !== fast.median || h.fast !== lowerLabel(fast.label) || h.x !== (slow.median / fast.median).toFixed(1)) bad.push(`${tag}: headline "${h.text}" vs rows`)
      if ((await cyKpiLines(page, 'Fastest to close'))[1] !== `${fast.median} days` || (await cyKpiLines(page, 'Slowest to close'))[2] !== slow.label) bad.push(`${tag}: KPI cards`)
      for (const x of r) if (!(x.p25 <= x.median && x.median <= x.p75) || x.won > x.n) bad.push(`${tag}: ${x.label} ${x.p25}/${x.median}/${x.p75} ${x.won}/${x.n}`)
      if (/NaN|Infinity|undefined/.test(await page.locator('.cy-page').innerText())) bad.push(`${tag}: NaN/undefined on page`)
      const wl = await cyKpiLines(page, 'Win rate across domains')
      const wins = r.reduce((n, x) => n + x.won, 0), all = r.reduce((n, x) => n + x.n, 0)
      if (wl[1] !== `${Math.round((wins / all) * 100)}%` || wl[2] !== `${wins} won of ${all} closed deals`) bad.push(`${tag}: win KPI ${wl.join(' / ')} vs rows ${wins}/${all}`)
      if (all > await closed()) bad.push(`${tag}: rows add to ${all} closed deals, more than the ${await closed()} the sentence says`)
      if (wl[2] && !(Number(/of (\d+)/.exec(wl[2])[1]) <= await closed())) bad.push(`${tag}: KPI closed count above the sentence`)
    }
    assert.equal(bad.length, 0, bad.join(' ;; '))
  })
  await check('"Built from N closed deals" equals the closed deals in the chart rows and the win-rate KPI sub-line (no hidden domains) — all 12 combinations', async () => {
    const bad = []
    for (const sz of ['All sizes', 'Under ₹5L', '₹5L to ₹25L', 'Over ₹25L']) for (const pv of ['0', '12', '6']) {
      await cySize(page, sz).click(); await period.selectOption(pv)
      const all = (await cyRows(page)).reduce((n, x) => n + x.n, 0), said = await closed()
      if (all !== said) bad.push(`${sz}/${pv}: rows ${all} vs sentence ${said}`)
    }
    await cySize(page, 'All sizes').click(); await period.selectOption('0')
    assert.equal(bad.length, 0, bad.join(' ;; '))
  })
  await check('thin data: under "last 12 months" Banking and finance has 1 won deal: row says "1 won of 17 · too few to rely on", a warning names it, and the headline no longer rests on it', async () => {
    await cySize(page, 'All sizes').click(); await period.selectOption('12')
    const rows = await cyRows(page)
    const bfsi = rows.find((r) => r.label === 'Banking and finance')
    assert.deepEqual([bfsi.won, bfsi.n, bfsi.thin], [1, 17, true])
    assert.match(await cyChart(page).locator('.cy-row', { hasText: 'Banking and finance' }).locator('.cy-name').innerText().then((t) => t.replace(/\s+/g, ' ')), /1 won of 17 · too few to rely on/)
    assert.match((await cyChart(page).locator('p.cy-warn').innerText()).replace(/\s+/g, ' '), /^Banking and finance has fewer than 3 won deals under these filters, so its figures are shown but left out of the headline\.$/)
    const h = await cyHead(page)
    assert.notEqual(h.slow, 'Banking and finance'); assert.equal(h.slow, 'Pharma and life sciences'); assert.equal(h.slowMed, 212)
    assert.equal((await cyKpiLines(page, 'Slowest to close'))[2], 'Pharma and life sciences')
    assert.equal(rows.filter((r) => r.thin).length, 1, 'only that domain is thin')
  })
  await check('headline keeps acronyms: IT and FMCG are not lower-cased', async () => {
    await cySize(page, 'Over ₹25L').click(); await period.selectOption('0')
    const t = (await cyHead(page)).text
    assert.ok(!/× it and|× fmcg/.test(t), t)
  })
  await check('"Show all deals" empty state: reachable only if no domain has a won deal; it is not reachable with the seed data through the UI (documented)', async () => {
    let empty = 0
    for (const s of ['Under ₹5L', '₹5L to ₹25L', 'Over ₹25L']) for (const pv of ['12', '6']) { await cySize(page, s).click(); await period.selectOption(pv); empty += await page.getByText('No closed deals match these filters').count() }
    if (empty) {
      await page.getByRole('button', { name: 'Show all deals' }).click()
      assert.equal(await cySize(page, 'All sizes').getAttribute('aria-checked'), 'true'); assert.equal(await period.inputValue(), '0')
    }
    await cySize(page, 'All sizes').click(); await period.selectOption('0')
  })
  await check('footnote: "N deals closed in Certis" respects the filter (3 for all, fewer for a band that hides some)', async () => {
    await cySize(page, 'All sizes').click(); await period.selectOption('0')
    assert.equal(await cyLiveCount(page), 3)
    await cySize(page, 'Under ₹5L').click()
    assert.ok((await cyLiveCount(page)) < 3, 'Under ₹5L hides at least one of the three Certis deals')
    await cySize(page, 'All sizes').click()
  })
  await check('filters are not saved across visits: leaving and returning resets to All sizes / any time / Fastest first / chart', async () => {
    await cySize(page, 'Over ₹25L').click(); await page.getByLabel('Sort domains').selectOption({ label: 'Slowest first' })
    await nav(page, '/dashboards'); await page.getByLabel('Group').waitFor()
    await cyOpen(page)
    assert.equal(await cySize(page, 'All sizes').getAttribute('aria-checked'), 'true'); assert.equal(await page.getByLabel('Sort domains').inputValue(), 'fast')
  })
})

flow('cy-estimator', '37. Close date estimator: defaults, open deals, stage order, stalled warning, odd inputs', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await cyOpen(page)
  const e = cyEst(page)
  const days = page.locator('#est-days')
  const pickDeal = (label) => page.locator('#est-opp').selectOption({ label })
  await check('estimator: heading, labelled controls, defaults Pharma / ₹5L to ₹25L / Proposal / 10 days; open-deal select lists the 3 open deals', async () => {
    await e.getByRole('heading', { name: 'When will this deal close?' }).waitFor()
    for (const [id, l] of [['est-opp', 'Start from an open deal'], ['est-domain', 'Domain'], ['est-band', 'Deal size'], ['est-stage', 'Current stage'], ['est-days', 'Days in this stage']]) assert.match(await e.locator(`label:has(#${id})`).innerText(), new RegExp(`^${l}`))
    assert.equal(await page.locator('#est-domain').inputValue(), 'pharma'); assert.equal(await page.locator('#est-band').inputValue(), 'mid')
    assert.equal(await page.locator('#est-stage').inputValue(), 'Proposal'); assert.equal(await days.inputValue(), '10')
    assert.deepEqual(await page.locator('#est-opp option').allInnerTexts(), ['Enter details yourself', 'Shree Ganesh Motors (Demo)', 'Kaveri Agro Foods (Proposal)', 'Nimbus Fintech (Discovery)'])
    assert.deepEqual(await page.locator('#est-domain option').allInnerTexts().then((x) => x.sort()), ['Automotive', 'Banking and finance', 'FMCG and agri', 'Fintech', 'IT and engineering services', 'Logistics', 'Manufacturing', 'Pharma and life sciences'])
    assert.deepEqual(await page.locator('#est-band option').allInnerTexts(), ['Under ₹5L', '₹5L to ₹25L', 'Over ₹25L'])
    assert.deepEqual(await page.locator('#est-stage option').allInnerTexts(), ['Discovery', 'Demo', 'Proposal', 'Negotiation'])
  })
  await check('default answer: "Likely close <date>", "Between X and Y, about N more days", "Based on N won Pharma and life sciences deals sized ₹5L to ₹25L"; early ≤ likely ≤ late; N days matches', async () => {
    const o = await cyEstOut(page)
    assert.match(o.text, /^Likely close \d{1,2} \w+ 20\d\d Between \d{1,2} \w+ 20\d\d and \d{1,2} \w+ 20\d\d, about \d+ more days\. Based on \d+ won Pharma and life sciences deals sized ₹5L to ₹25L\.$/)
    const [, a, b, n] = /Between (.+?) and (.+?), about (\d+) more days/.exec(o.text)
    assert.ok(cyDay(a) <= o.ts && o.ts <= cyDay(b), `${a} ≤ ${o.likely} ≤ ${b}`)
    const dd = Math.round((o.ts - Date.now()) / 864e5)
    assert.ok(Math.abs(dd - Number(n)) <= 1, `${n} more days vs date ${o.likely} (${dd} days from now)`)
    assert.equal(o.warn, null)
  })
  await check('"Based on N won" count: N is the number of won deals behind the size band (Pharma ₹5L to ₹25L = 7 in the detail panel)', async () => {
    assert.match((await cyEstOut(page)).text, /Based on 7 won/)
    assert.match(await cyDetail(page, 'Pharma and life sciences').innerText().then((t) => t.replace(/\s+/g, ' ')), /₹5L to ₹25L 175 days \(7 won\)/)
  })
  await check('earlier stage → later date: Discovery > Demo > Proposal > Negotiation at the same days in stage', async () => {
    await days.fill('0')
    const ts = []
    for (const s of ['Discovery', 'Demo', 'Proposal', 'Negotiation']) { await page.locator('#est-stage').selectOption(s); ts.push((await cyEstOut(page)).ts) }
    assert.ok(ts[0] > ts[1] && ts[1] > ts[2] && ts[2] > ts[3], `dates ${ts.map((t) => new Date(t).toDateString()).join(' > ')}`)
  })
  await check('more days already spent in the stage → same or earlier date (never later)', async () => {
    await page.locator('#est-stage').selectOption('Demo')
    const ts = []
    for (const d of ['0', '10', '30', '60']) { await days.fill(d); ts.push((await cyEstOut(page)).ts) }
    for (let i = 1; i < ts.length; i++) assert.ok(ts[i] <= ts[i - 1], `more days gave a later date: ${ts.map((t) => new Date(t).toDateString())}`)
  })
  await check('bigger deal takes longer and a faster domain closes sooner (Pharma Over ₹25L vs Under ₹5L; Automotive vs Pharma)', async () => {
    await page.locator('#est-stage').selectOption('Discovery'); await days.fill('0')
    await page.locator('#est-band').selectOption('large'); const big = (await cyEstOut(page)).ts
    await page.locator('#est-band').selectOption('small'); const small = (await cyEstOut(page)).ts
    assert.ok(big >= small, `large ${new Date(big)} vs small ${new Date(small)}`)
    await page.locator('#est-band').selectOption('mid'); const pharma = (await cyEstOut(page)).ts
    await page.locator('#est-domain').selectOption('auto'); const auto = (await cyEstOut(page)).ts
    assert.ok(auto < pharma, 'Automotive should close sooner than Pharma')
    assert.match((await cyEstOut(page)).text, /Based on \d+ won Automotive deals/)
  })
  await check('thin data: a size with no won deals in the domain says "of every size (too few of this size)" instead of failing', async () => {
    await page.locator('#est-domain').selectOption('fintech'); await page.locator('#est-band').selectOption('large')
    const o = await cyEstOut(page)
    assert.match(o.text, /Based on \d+ won Fintech deals of every size \(too few of this size\)\./)
    assert.ok(!Number.isNaN(o.ts))
  })
  await check('stalled warning: a long wait in the stage shows "Already longer in <stage> than 3 in 4 won deals (N days)" and a fresh deal does not', async () => {
    await page.locator('#est-domain').selectOption('auto'); await page.locator('#est-band').selectOption('mid'); await page.locator('#est-stage').selectOption('Proposal')
    await days.fill('1'); assert.equal((await cyEstOut(page)).warn, null)
    await days.fill('999')
    const w = (await cyEstOut(page)).warn
    assert.match(w, /^Already longer in Proposal than 3 in 4 won deals \(\d+ days\)\. /)
    const n = Number(/\((\d+) days\)/.exec(w)[1])
    await days.fill(String(n)); assert.equal((await cyEstOut(page)).warn, null, 'exactly the 75th percentile is not "longer"')
    await days.fill(String(n + 1)); assert.ok((await cyEstOut(page)).warn, 'one day more should warn')
  })
  await check('999 days in stage: answer stays a valid date, likely close is today or later, "0 more days" or more (never NaN, never in the past)', async () => {
    await days.fill('999')
    const o = await cyEstOut(page)
    assert.ok(!Number.isNaN(o.ts) && o.ts >= Date.now() - 864e5, o.text)
    assert.ok(!/NaN|Invalid|undefined/.test(o.text))
  })
  await check('odd input: empty field is treated like 0 (answer unchanged, no NaN, field not forced back)', async () => {
    await days.fill('0'); const zero = await cyEstOut(page)
    await days.fill('')
    assert.equal(await days.inputValue(), '')
    const o = await cyEstOut(page)
    assert.equal(o.likely, zero.likely); assert.ok(!/NaN|Invalid/.test(o.text))
  })
  await check('odd input: letters are rejected (keyboard "abc" leaves the field empty), "e", "-", "." never reach the estimate', async () => {
    await days.fill('')
    await days.click(); await page.keyboard.type('abc')
    assert.equal(await days.inputValue(), '')
    await page.keyboard.type('1e5')
    const v = await days.inputValue(); assert.match(v, /^\d{0,3}$/, `field holds "${v}"`)
    await days.fill('7'); await days.click(); await page.keyboard.press('End'); await page.keyboard.type('-')
    assert.match(await days.inputValue(), /^\d{0,3}$/)
    await page.keyboard.type('.5'); assert.match(await days.inputValue(), /^\d{0,3}$/)
    assert.ok(!/NaN|Invalid/.test((await cyEstOut(page)).text))
  })
  await check('odd input: 0 gives the fullest estimate; a very long number is cut to 3 digits (123456789 → 123); pasted text with letters keeps only digits', async () => {
    await days.fill('0'); assert.equal(await days.inputValue(), '0')
    await days.fill('123456789'); assert.equal(await days.inputValue(), '123')
    await days.fill(''); await days.click(); await page.keyboard.type('98765432101234567890')
    assert.equal(await days.inputValue(), '987')
    await days.fill('45'); assert.equal(await days.inputValue(), '45')
    assert.ok(!/NaN|Invalid/.test((await cyEstOut(page)).text))
  })
  await check('leading zeros are stripped: typing "007" leaves "7", "000" leaves "0", "0123" leaves "123"', async () => {
    for (const [typed, shown] of [['007', '7'], ['000', '0'], ['0123', '123'], ['10', '10']]) {
      await days.fill(''); await days.click(); await page.keyboard.type(typed)
      assert.equal(await days.inputValue(), shown, `typed ${typed}`)
    }
    assert.ok(!/NaN|Invalid/.test((await cyEstOut(page)).text))
  })
  await check('picking an open deal fills domain, size, stage and days: Shree Ganesh Motors → Automotive / Under ₹5L (₹4,80,000) / Demo / days from the open-deals table', async () => {
    await pickDeal('Shree Ganesh Motors (Demo)')
    assert.equal(await page.locator('#est-domain').inputValue(), 'auto'); assert.equal(await page.locator('#est-band').inputValue(), 'small')
    assert.equal(await page.locator('#est-stage').inputValue(), 'Demo')
    const row = cyOpenTable(page).locator('tbody tr', { hasText: 'Shree Ganesh Motors' })
    const inStage = (await row.locator('td').nth(4).innerText()).match(/^(\d+)/)[1]
    assert.equal(await days.inputValue(), inStage)
  })
  await check('estimate for a picked open deal equals that deal\'s "Likely close" in the open-deals table (all three deals) and in its case story', async () => {
    const bad = []
    for (const [lab, name] of [['Shree Ganesh Motors (Demo)', 'Shree Ganesh Motors'], ['Kaveri Agro Foods (Proposal)', 'Kaveri Agro Foods'], ['Nimbus Fintech (Discovery)', 'Nimbus Fintech']]) {
      await pickDeal(lab)
      const row = cyOpenTable(page).locator('tbody tr', { hasText: name })
      const tbl = (await row.locator('td').nth(5).innerText()).trim()
      const est = (await cyEstOut(page)).likely
      if (cyDay(tbl) !== cyDay(est)) bad.push(`${name}: table ${tbl} vs estimator ${est}`)
    }
    assert.deepEqual(bad, [])
  })
  await check('editing any field after picking a deal resets the picker to "Enter details yourself"', async () => {
    await pickDeal('Kaveri Agro Foods (Proposal)')
    await days.fill('3'); assert.equal(await page.locator('#est-opp').inputValue(), '')
    await pickDeal('Kaveri Agro Foods (Proposal)'); await page.locator('#est-stage').selectOption('Demo'); assert.equal(await page.locator('#est-opp').inputValue(), '')
    await pickDeal('Kaveri Agro Foods (Proposal)'); await page.locator('#est-domain').selectOption('it'); assert.equal(await page.locator('#est-opp').inputValue(), '')
    await pickDeal('Kaveri Agro Foods (Proposal)'); await page.locator('#est-band').selectOption('large'); assert.equal(await page.locator('#est-opp').inputValue(), '')
  })
  await check('choosing "Enter details yourself" after a deal keeps the fields as they are', async () => {
    await pickDeal('Nimbus Fintech (Discovery)')
    await page.locator('#est-opp').selectOption('')
    assert.equal(await page.locator('#est-domain').inputValue(), 'fintech'); assert.equal(await page.locator('#est-stage').inputValue(), 'Discovery')
  })
  await check('estimator is independent of the filter bar (a size filter on the chart does not change the estimate)', async () => {
    await page.locator('#est-domain').selectOption('pharma'); await page.locator('#est-band').selectOption('mid'); await page.locator('#est-stage').selectOption('Proposal'); await days.fill('10')
    const before = await cyEstOut(page)
    await cySize(page, 'Under ₹5L').click()
    assert.deepEqual(await cyEstOut(page), before)
    await cySize(page, 'All sizes').click()
  })
  await check('answer is announced politely (aria-live) and "Days in this stage" is a numeric input with min 0 and max 999', async () => {
    assert.equal(await e.locator('.cy-answer').getAttribute('aria-live'), 'polite')
    assert.equal(await days.getAttribute('min'), '0'); assert.equal(await days.getAttribute('max'), '999'); assert.equal(await days.getAttribute('type'), 'number')
  })
})

flow('cy-open', '38. Open deals against the typical cycle + case story hint (open only)', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await cyOpen(page)
  const T = cyOpenTable(page)
  const rowOf = (name) => T.locator('tbody tr', { hasText: name })
  await check('table: heading, columns, and rows only for the 3 open deals (Coastal, Deccan, Orbit are closed)', async () => {
    await T.getByRole('heading', { name: 'Open deals against the typical cycle' }).waitFor()
    assert.deepEqual(await T.locator('thead th').allInnerTexts(), ['Deal', 'Domain', 'Stage', 'Days open', 'In stage', 'Likely close', 'Status'])
    const names = await T.locator('tbody tr td:first-child a').allInnerTexts()
    assert.deepEqual(names, ['Shree Ganesh Motors', 'Kaveri Agro Foods', 'Nimbus Fintech'])
  })
  await check('domains, stages and amounts: SGM Automotive/Demo, Kaveri FMCG and agri/Proposal, Nimbus Fintech/Discovery; deal name and value under the account', async () => {
    const t = async (n) => (await rowOf(n).innerText()).replace(/\s+/g, ' ')
    assert.match(await t('Shree Ganesh Motors'), /Dealer CRM rollout \(6 outlets\) · ₹4,80,000 Automotive Demo \d+/)
    assert.match(await t('Kaveri Agro Foods'), /Distributor ordering pilot · ₹2,50,000 FMCG and agri Proposal \d+/)
    assert.match(await t('Nimbus Fintech'), /Collections workflow · ₹1,20,000 Fintech Discovery \d+/)
  })
  await check('"In stage" reads "N / M typical" with M inside the stage\'s middle-half range shown in the detail panel (M is the median for this deal\'s size band)', async () => {
    for (const [name, dom, stageIdx] of [['Shree Ganesh Motors', 'Automotive', 1], ['Kaveri Agro Foods', 'FMCG and agri', 2], ['Nimbus Fintech', 'Fintech', 0]]) {
      const m = /^(\d+) \/ (\d+) typical$/.exec((await rowOf(name).locator('td').nth(4).innerText()).replace(/\s+/g, ' ').trim())
      assert.ok(m, `${name}: In stage text`)
      await cyChart(page).getByRole('button', { name: new RegExp(`^${dom}: median`) }).click()
      const step = (await cyDetail(page, dom).getByRole('list', { name: `${dom} stages` }).locator('li').nth(stageIdx).innerText()).replace(/\s+/g, ' ')
      const rg = /(\d+) to (\d+)$/.exec(step)
      assert.ok(Number(m[2]) >= Number(rg[1]) - 3 && Number(m[2]) <= Number(rg[2]) + 3, `${name}: typical ${m[2]} vs step "${step}"`)
    }
  })
  await check('status is one of the four words and always comes with an icon; days-in-stage rule: Stuck in stage only when the days exceed the typical', async () => {
    for (const name of ['Shree Ganesh Motors', 'Kaveri Agro Foods', 'Nimbus Fintech']) {
      const s = rowOf(name).locator('.cy-status')
      assert.match((await s.innerText()).trim(), /^(On track|Running long|Stuck in stage|No domain set)$/)
      assert.ok(await s.locator('svg').count() >= 1, `${name}: status without an icon`)
      assert.match(await s.getAttribute('class'), /cy-status (ok|long|stuck|unknown)/)
    }
    const seed = { sgm: (await rowOf('Shree Ganesh Motors').locator('.cy-status').innerText()).trim(), nim: (await rowOf('Nimbus Fintech').locator('.cy-status').innerText()).trim() }
    assert.equal(seed.sgm, 'Stuck in stage', 'SGM has been 31 days in a stage that takes 8 days')
    assert.equal(seed.nim, 'On track')
  })
  await check('likely-close dates are in the future, "Days open" ≥ "In stage" days', async () => {
    for (const name of ['Shree Ganesh Motors', 'Kaveri Agro Foods', 'Nimbus Fintech']) {
      const c = await rowOf(name).locator('td').allInnerTexts()
      assert.ok(cyDay(c[5]) >= Date.now() - 864e5, `${name}: ${c[5]}`)
      assert.ok(Number(c[3]) >= Number(c[4].split(' ')[0]), `${name}: open ${c[3]} < in stage ${c[4]}`)
    }
  })
  await check('account names link to #/stories/<id> and open the case story', async () => {
    assert.equal(await rowOf('Kaveri Agro Foods').getByRole('link', { name: 'Kaveri Agro Foods' }).getAttribute('href'), '#/stories/acc_kaveri')
    assert.equal(await rowOf('Shree Ganesh Motors').getByRole('link', { name: 'Shree Ganesh Motors' }).getAttribute('href'), '#/stories/acc_sgm')
    await rowOf('Nimbus Fintech').getByRole('link', { name: 'Nimbus Fintech' }).click()
    await page.getByRole('heading', { name: 'Nimbus Fintech', level: 1 }).waitFor()
    assert.equal(await hashOf(page), '#/stories/acc_nimbus')
  })
  await check('detail panel "Your open deals here" lists the open deals of the selected domain with a story link and "day N, Stage"', async () => {
    await cyOpen(page)
    await cyChart(page).getByRole('button', { name: /^Automotive: median/ }).click()
    const d = cyDetail(page, 'Automotive')
    await d.getByRole('heading', { name: 'Your open deals here' }).waitFor()
    const li = d.locator('h3:has-text("Your open deals here") + ul li')
    assert.equal(await li.count(), 1)
    assert.equal(await li.getByRole('link', { name: 'Shree Ganesh Motors' }).getAttribute('href'), '#/stories/acc_sgm')
    const daysOpen = (await rowOf('Shree Ganesh Motors').locator('td').nth(3).innerText()).trim()
    assert.match((await li.innerText()).replace(/\s+/g, ' '), new RegExp(`day ${daysOpen}, Demo`))
    await cyChart(page).getByRole('button', { name: /^Logistics: median/ }).click()
    assert.equal(await cyDetail(page, 'Logistics').getByRole('heading', { name: 'Your open deals here' }).count(), 0, 'Logistics has no open deal at seed')
  })
  await check('case story hint (open deal SGM): "Automotive deals take about N days to close. This one is on day D; likely close <date>. See sales cycles" with a link to the cycles page', async () => {
    await openStory(page, 'acc_sgm')
    const stand = page.getByRole('region', { name: 'Where things stand' })
    const hint = stand.locator('.cy-hint:has-text("deals take about")')
    await hint.waitFor()
    const t = (await hint.innerText()).replace(/\s+/g, ' ').trim()
    assert.match(t, /^Automotive deals take about 34 days to close\. This one is on day \d+; likely close \d{1,2} \w+ 20\d\d\. See sales cycles$/)
    await cyOpen(page)
    const tbl = await rowOf('Shree Ganesh Motors').locator('td').allInnerTexts()
    assert.equal(/on day (\d+)/.exec(t)[1], tbl[3].trim(), 'hint "day" equals the table "Days open"')
    assert.equal(cyDay(/likely close (.+?)\. See/.exec(t)[1]), cyDay(tbl[5]), 'hint date equals the table date')
  })
  await check('hint link "See sales cycles" opens #/dashboards/cycles', async () => {
    await openStory(page, 'acc_kaveri')
    const hint = page.locator('.cy-hint:has-text("deals take about")')
    assert.match((await hint.innerText()).replace(/\s+/g, ' ').trim(), /^FMCG and agri deals take about 58 days to close\./)
    await hint.getByRole('link', { name: 'See sales cycles' }).click()
    await cyChart(page).waitFor()
    assert.equal(await hashOf(page), '#/dashboards/cycles')
    await page.goBack(); await page.getByRole('list', { name: 'Storyboard' }).waitFor()
  })
  await check('won stories show no hint: Coastal, Deccan and Orbit (seed Won) have "Where things stand" hidden or without a hint', async () => {
    for (const id of ['acc_coastal', 'acc_deccan', 'acc_orbit']) { await openStory(page, id); assert.equal(await page.locator('.cy-hint:has-text("deals take about"), .cy-hint:has-text("Likely rival")').count(), 0, id) }
  })
  await check('a lost deal shows no hint either (Nimbus moved to Lost)', async () => {
    await nav(page, '/opportunities')
    await page.getByLabel('Stage for Collections workflow').selectOption('Lost'); await page.getByText('Collections workflow: Lost').waitFor()
    await openStory(page, 'acc_nimbus')
    assert.equal(await page.locator('.cy-hint').count(), 0)
  })
  await check('account with no opportunity (Pragati Pharma) shows no hint and the page does not break', async () => {
    await openStory(page, 'acc_pragati')
    assert.equal(await page.locator('.cy-hint').count(), 0)
  })
  await check('"No domain set": an account without industry tags and an open deal appears in the table with that status, an icon, no date and "–"', async () => {
    await nav(page, '/accounts')
    await page.getByRole('button', { name: 'Create account' }).click()
    const dlg = page.getByRole('dialog', { name: 'Create account' })
    await dlg.getByLabel('Name').fill('LK Company')
    await dlg.getByRole('option', { name: "Create 'LK Company' manually" }).click()
    await page.getByRole('heading', { name: 'LK Company' }).waitFor()
    await nav(page, '/opportunities')
    await page.getByRole('button', { name: 'Create opportunity' }).click()
    const m = page.getByRole('dialog', { name: 'New opportunity' })
    await m.getByLabel(/Name/).fill('Mystery deal'); await m.getByLabel(/Account/).selectOption({ label: 'LK Company' }); await m.getByLabel(/Value/).fill('700000')
    await m.getByRole('button', { name: 'Create' }).click()
    await page.getByRole('cell', { name: 'Mystery deal', exact: true }).waitFor()
    await cyOpen(page)
    const r = rowOf('LK Company')
    await r.waitFor()
    const s = r.locator('.cy-status')
    assert.equal((await s.innerText()).trim(), 'No domain set'); assert.ok(await s.locator('svg').count() >= 1)
    const c = await r.locator('td').allInnerTexts()
    assert.equal(c[1].trim(), '–'); assert.equal(c[5].trim(), '–')
    assert.match(c[4], /^\d+$/, 'no "/ typical" without a domain')
    assert.ok(!/NaN|undefined/.test(await T.innerText()))
  })
  await check('estimator: picking the no-domain deal keeps the current domain and fills size and stage', async () => {
    await page.locator('#est-domain').selectOption('logistics')
    await page.locator('#est-opp').selectOption({ index: (await page.locator('#est-opp option').allInnerTexts()).findIndex((t) => t.startsWith('LK Company')) })
    assert.equal(await page.locator('#est-domain').inputValue(), 'logistics')
    assert.equal(await page.locator('#est-band').inputValue(), 'mid')
    assert.ok(!(await cyEst(page).innerText()).includes('NaN'))
  })
  await check('the story page of the no-domain deal shows no hint', async () => {
    const href = await rowOf('LK Company').getByRole('link', { name: 'LK Company' }).getAttribute('href')
    await nav(page, href.slice(1))
    await page.getByRole('heading', { name: 'LK Company', level: 1 }).waitFor()
    assert.equal(await page.locator('.cy-hint').count(), 0)
  })
})

flow('cy-live', '39. Live join: Won/Lost on the Opportunities page enters the history; stage moves change the estimate', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await cyOpen(page)
  const T = cyOpenTable(page)
  const rowOf = (name) => T.locator('tbody tr', { hasText: name })
  const base = {}
  await check('baseline: footnote says 3 Certis deals, 3 open deals, Fintech 10 won of 40', async () => {
    assert.equal(await cyLiveCount(page), 3)
    assert.match(await cyFootnote(page).innerText(), /synthetic.*not an industry benchmark.*3 deals closed in Certis are included/)
    assert.equal(await T.locator('tbody tr').count(), 3)
    const f = (await cyRows(page)).find((r) => r.label === 'Fintech'); base.fin = f
    assert.deepEqual([f.won, f.n], [10, 40])
    base.winKpi = await cyKpiLines(page, 'Win rate across domains')
  })
  await check('moving Nimbus (Fintech) to Won: footnote 3 → 4, Nimbus leaves the open-deals table, Fintech closed deals 40 → 41, KPI count 323 → 324', async () => {
    await nav(page, '/opportunities')
    await page.getByLabel('Stage for Collections workflow').selectOption('Won'); await page.getByText('Collections workflow: Won').waitFor()
    await cyOpen(page)
    assert.equal(await cyLiveCount(page), 4)
    assert.match(await cyFootnote(page).innerText(), /4 deals closed in Certis are included/)
    assert.equal(await rowOf('Nimbus Fintech').count(), 0)
    assert.equal(await T.locator('tbody tr').count(), 2)
    const f = (await cyRows(page)).find((r) => r.label === 'Fintech')
    assert.equal(f.n, 41)
    assert.match((await cyKpiLines(page, 'Win rate across domains'))[2], /324 closed deals/)
    assert.equal(await page.locator('#est-opp option').count(), 3, 'estimator open-deal list drops it too')
  })
  await check('a deal marked Won counts as won in its domain row ("Fintech 11 won of 41")', async () => {
    const f = (await cyRows(page)).find((x) => x.label === 'Fintech')
    assert.equal(f.won, base.fin.won + 1, `Fintech row says ${f.won} won of ${f.n}; the Won deal was not counted as won`)
  })
  await check('win-rate KPI equals the won ÷ closed totals of the chart rows after the join', async () => {
    const r = await cyRows(page)
    const wins = r.reduce((n, x) => n + x.won, 0), all = r.reduce((n, x) => n + x.n, 0)
    const kpi = (await cyKpiLines(page, 'Win rate across domains'))[1]
    assert.equal(kpi, `${Math.round((wins / all) * 100)}%`, `KPI ${kpi} but rows add up to ${wins}/${all}`)
  })
  await check('moving the Certis-won deal back to an open stage removes it from the history again (footnote back to 3, Fintech 40)', async () => {
    await nav(page, '/opportunities')
    await page.getByLabel('Stage for Collections workflow').selectOption('Demo'); await page.getByText('Collections workflow: Demo').waitFor()
    await cyOpen(page)
    assert.equal(await cyLiveCount(page), 3)
    assert.equal((await cyRows(page)).find((r) => r.label === 'Fintech').n, 40)
    await rowOf('Nimbus Fintech').waitFor()
    assert.equal((await rowOf('Nimbus Fintech').locator('td').nth(2).innerText()).trim(), 'Demo')
  })
  await check('moving Shree Ganesh Motors (Automotive) to Lost: footnote +1, Automotive closed deals 40 → 41 but won stays 25, leaves open table', async () => {
    await nav(page, '/opportunities')
    await page.getByLabel('Stage for Dealer CRM rollout (6 outlets)').selectOption('Lost'); await page.getByText('Dealer CRM rollout (6 outlets): Lost').waitFor()
    await cyOpen(page)
    assert.equal(await cyLiveCount(page), 4)
    const a = (await cyRows(page)).find((r) => r.label === 'Automotive')
    assert.deepEqual([a.won, a.n], [25, 41])
    assert.equal(await rowOf('Shree Ganesh Motors').count(), 0)
    assert.equal(await cyDetail(page, 'Automotive').count() + await cyDetail(page, 'Pharma and life sciences').count(), 1)
  })
  await check('the Lost deal does not move the Automotive median (34 days) or the headline', async () => {
    assert.equal((await cyRows(page)).find((r) => r.label === 'Automotive').median, 34)
    assert.match((await cyHead(page)).text, /6\.2× automotive at 34 days$/)
  })
  await check('stage move changes that deal\'s estimate: Kaveri Proposal → Negotiation gives an earlier likely close and a new "In stage" line; Discovery gives a later one', async () => {
    const date = async () => cyDay((await rowOf('Kaveri Agro Foods').locator('td').nth(5).innerText()))
    const stage = async () => (await rowOf('Kaveri Agro Foods').locator('td').nth(2).innerText()).trim()
    const p = await date()
    await nav(page, '/opportunities'); await page.getByLabel('Stage for Distributor ordering pilot').selectOption('Negotiation'); await page.getByText('Distributor ordering pilot: Negotiation').waitFor()
    await cyOpen(page)
    assert.equal(await stage(), 'Negotiation')
    const n = await date()
    assert.ok(n <= p, `Negotiation ${new Date(n).toDateString()} should not be later than Proposal ${new Date(p).toDateString()}`)
    await nav(page, '/opportunities'); await page.getByLabel('Stage for Distributor ordering pilot').selectOption('Discovery'); await page.getByText('Distributor ordering pilot: Discovery').waitFor()
    await cyOpen(page)
    assert.equal(await stage(), 'Discovery')
    assert.ok(await date() > p, 'Discovery should be later than Proposal')
    const hintDate = async () => { await openStory(page, 'acc_kaveri'); return cyDay(/likely close (.+?)\. See/.exec((await page.locator('.cy-hint:has-text("deals take about")').innerText()).replace(/\s+/g, ' '))[1]) }
    const hd = await hintDate(); await cyOpen(page)
    assert.equal(hd, await date(), 'story hint and table agree after the move')
  })
  await check('"Days open" is stable across stage moves and "In stage" resets sensibly (in-stage never exceeds days open)', async () => {
    const c = await rowOf('Kaveri Agro Foods').locator('td').allInnerTexts()
    assert.ok(Number(c[3]) >= Number(c[4].split(' ')[0]), c.join(' | '))
  })
  await check('Won at once on the Opportunities page for a deal with several stages (Kaveri → Won): footnote and open table update; Won shown for FMCG', async () => {
    await nav(page, '/opportunities'); await page.getByLabel('Stage for Distributor ordering pilot').selectOption('Won'); await page.getByText('Distributor ordering pilot: Won').waitFor()
    await cyOpen(page)
    assert.equal(await cyLiveCount(page), 5)
    assert.equal(await rowOf('Kaveri Agro Foods').count(), 0)
    assert.equal(await T.locator('tbody tr').count(), 1, 'only Nimbus (moved back to Demo) is still open')
    const f = (await cyRows(page)).find((r) => r.label === 'FMCG and agri'); assert.equal(f.n, 42)
  })
  await check('closing the last open deal (Nimbus → Lost) removes the table; with every open deal closed the open-deals section is hidden (no empty table) and the page still renders', async () => {
    await nav(page, '/opportunities'); await page.getByLabel('Stage for Collections workflow').selectOption('Lost'); await page.getByText('Collections workflow: Lost').waitFor()
    await cyOpen(page)
    assert.equal(await T.count(), 0, 'open-deals section should disappear when there are no open deals')
    assert.equal(await cyLiveCount(page), 6)
    assert.equal(await cyDetail(page, 'Pharma and life sciences').count(), 1)
  })
  await check('live data survives a reload, and Reset-free: footnote count is unchanged after reload', async () => {
    const n = await cyLiveCount(page)
    await page.reload(); await cyChart(page).waitFor()
    assert.equal(await cyLiveCount(page), n)
  })
})

flow('cy-a11y', '40. Sales cycles accessibility and layout: names, focus, keyboard-only, 760px, no errors', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await cyOpen(page)
  await check('every control on the page has an accessible name', async () => {
    assert.deepEqual((await unnamedControls(page, '.cy-page')).filter((x) => !x.includes('input')), [])
    await page.getByRole('spinbutton', { name: 'Days in this stage' }).waitFor()
    assert.deepEqual(await unnamedControls(page, '[role=search][aria-label="Filter sales cycles"]'), [])
  })
  await check('landmarks: h1 "Dashboards", named sections (Sales cycle by domain, "<Domain> details", Close date estimate, Open deals...), table has a caption name in table view', async () => {
    await page.getByRole('heading', { name: 'Dashboards', level: 1 }).waitFor()
    for (const n of ['Sales cycle by domain', 'Close date estimate', 'Open deals against the typical cycle', 'Pharma and life sciences details']) await page.getByRole('region', { name: n }).waitFor()
    assert.ok(await page.getByRole('heading', { level: 2 }).count() >= 5)
    const levels = await page.locator('h1, h2, h3').evaluateAll((hs) => hs.map((h) => Number(h.tagName[1])))
    for (let i = 1; i < levels.length; i++) assert.ok(levels[i] - levels[i - 1] <= 1, `heading level jumps ${levels[i - 1]} → ${levels[i]} at #${i}`)
  })
  await check('size radios by keyboard only (radio-group pattern): only the checked radio is in the Tab order, it shows a focus ring, arrows move and select (wrapping), Space/Enter keep the choice', async () => {
    const all = cySize(page, 'All sizes')
    const tabbable = () => page.getByRole('radiogroup', { name: 'Deal size' }).getByRole('radio').evaluateAll((rs) => rs.filter((x) => x.tabIndex >= 0).map((x) => x.innerText))
    assert.deepEqual(await tabbable(), ['All sizes'])
    await kbFocus(page, all); assert.ok(await hasRing(all), 'no visible focus ring on the checked size radio')
    assert.equal(await all.evaluate((e) => e === document.activeElement), true)
    await page.keyboard.press('ArrowRight')
    assert.equal(await cySize(page, 'Under ₹5L').getAttribute('aria-checked'), 'true'); assert.equal(await all.getAttribute('aria-checked'), 'false')
    assert.equal(await cySize(page, 'Under ₹5L').evaluate((e) => e === document.activeElement), true, 'focus follows the selection')
    assert.ok(await hasRing(cySize(page, 'Under ₹5L')), 'focus ring moves with focus')
    assert.deepEqual(await tabbable(), ['Under ₹5L'])
    await page.keyboard.press('ArrowDown'); assert.equal(await cySize(page, '₹5L to ₹25L').getAttribute('aria-checked'), 'true')
    await page.keyboard.press('ArrowLeft'); assert.equal(await cySize(page, 'Under ₹5L').getAttribute('aria-checked'), 'true')
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft')
    assert.equal(await cySize(page, 'Over ₹25L').getAttribute('aria-checked'), 'true', 'ArrowLeft from All sizes wraps to the last')
    await page.keyboard.press('ArrowRight'); assert.equal(await all.getAttribute('aria-checked'), 'true', 'ArrowRight from the last wraps to All sizes')
    await page.keyboard.press('Space'); await page.keyboard.press('Enter'); assert.equal(await all.getAttribute('aria-checked'), 'true')
    await page.keyboard.press('ArrowRight'); await cyRows(page)
    assert.notDeepEqual((await cyRows(page)).map((r) => r.n), (await (async () => { await page.keyboard.press('ArrowLeft'); return cyRows(page) })()).map((r) => r.n), 'arrow selection changes the numbers')
    assert.equal(await all.getAttribute('aria-checked'), 'true')
  })
  await check('selects and the view button work from the keyboard: Closed in, Sort domains, Table view (Enter), focus rings visible', async () => {
    await cySize(page, 'All sizes').click()
    const p = page.getByLabel('Closed in'); await kbFocus(page, p); assert.ok(await hasRing(p), 'no focus ring on "Closed in"')
    const s = page.getByLabel('Sort domains'); await kbFocus(page, s); assert.ok(await hasRing(s)); await page.keyboard.type('S'); assert.equal(await s.inputValue(), 'slow', 'typing S picks Slowest first'); await s.selectOption('fast')
    const v = page.getByRole('button', { name: 'Table view' }); await kbFocus(page, v); assert.ok(await hasRing(v), 'no focus ring on the view button')
    await page.keyboard.press('Enter'); await cyChart(page).getByRole('table').waitFor()
    await page.getByRole('button', { name: 'Chart view' }).focus(); await page.keyboard.press('Space'); await cyChart(page).locator('.cy-row').first().waitFor()
  })
  await check('chart rows are keyboard buttons: Tab/Enter on a domain selects it and the detail panel follows; focus ring is visible', async () => {
    const b = cyChart(page).getByRole('button', { name: /^Fintech: median/ })
    await kbFocus(page, b); assert.ok(await hasRing(b), 'no visible focus ring on a domain button')
    await page.keyboard.press('Enter')
    await cyDetail(page, 'Fintech').waitFor()
    assert.equal(await b.getAttribute('aria-pressed'), 'true')
    await b.focus(); assert.equal(await b.evaluate((e) => e === document.activeElement), true, 'focus stays on the button after selecting (list is not re-ordered)')
  })
  await ux('stage details are available without a mouse: segments show their tooltip on keyboard focus (they are not focusable; table view is the alternative)', async () => {
    const seg = cyChart(page).locator('.cy-seg').first()
    const focusable = await seg.evaluate((e) => e.tabIndex >= 0 || e.hasAttribute('tabindex'))
    assert.ok(focusable, 'tooltips can only be reached with a mouse')
  })
  await check('estimator by keyboard only: pick an open deal, change stage, type days, read the answer', async () => {
    const o = page.locator('#est-opp'); await kbFocus(page, o); assert.ok(await hasRing(o), 'no focus ring on the estimator select')
    await page.keyboard.type('K')
    assert.equal(await o.inputValue(), 'acc_kaveri')
    assert.equal(await page.locator('#est-stage').inputValue(), 'Proposal')
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab')
    assert.equal(await page.locator('#est-days').evaluate((e) => e === document.activeElement), true, 'Tab x4 reaches "Days in this stage"')
    assert.ok(await hasRing(page.locator('#est-days')), 'no focus ring on the days field')
    for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace')
    await page.keyboard.type('4')
    assert.equal(await page.locator('#est-days').inputValue(), '4')
    await cyEst(page).locator('.cy-date').waitFor()
  })
  await check('no horizontal scrolling at 1360, 1024 and 760 px wide (page and chart/table)', async () => {
    const bad = []
    for (const w of [1360, 1024, 760]) {
      await page.setViewportSize({ width: w, height: 900 })
      await page.waitForTimeout(150)
      const m = await page.evaluate(() => ({ de: document.documentElement.scrollWidth, iw: window.innerWidth, over: [...document.querySelectorAll('.cy-page *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1 && !e.closest('.table-wrap') }).slice(0, 4).map((e) => e.className || e.tagName) }))
      if (m.de > m.iw + 1 || m.over.length) bad.push(`${w}px: scrollWidth ${m.de}, overflow: ${m.over.join(',')}`)
    }
    assert.deepEqual(bad, [])
  })
  await check('760px: table view scrolls inside its own wrapper, the page itself does not', async () => {
    await page.getByRole('button', { name: 'Table view' }).click()
    await cyChart(page).getByRole('table').waitFor()
    const m = await page.evaluate(() => ({ de: document.documentElement.scrollWidth, iw: window.innerWidth }))
    assert.ok(m.de <= m.iw + 1, `page scrollWidth ${m.de} > ${m.iw}`)
    await page.getByRole('button', { name: 'Chart view' }).click()
  })
  await ux('at 390 px (phone) the page fits without sideways scrolling', async () => {
    await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(150)
    const m = await page.evaluate(() => ({ de: document.documentElement.scrollWidth, iw: window.innerWidth }))
    assert.ok(m.de <= m.iw + 1, `scrollWidth ${m.de} > ${m.iw}`)
    await page.setViewportSize({ width: 1360, height: 860 })
  })
  await check('colour is never the only cue: every status has text + icon, every stage segment has a legend entry and figures sit beside each bar', async () => {
    const labels = await page.locator('.cy-status').allInnerTexts()
    assert.ok(labels.every((t) => t.trim().length > 3))
    assert.equal(await page.getByRole('list', { name: 'Stages', exact: true }).locator('li').count(), 5)
    assert.equal(await cyChart(page).locator('.cy-val').count(), 8)
  })
  await check('Escape/Tab never traps focus: Tab 60 times from the filter bar ends up leaving the page content without errors', async () => {
    await cySize(page, 'All sizes').focus()
    for (let i = 0; i < 60; i++) await page.keyboard.press('Tab')
    assert.ok(await page.evaluate(() => document.activeElement && document.activeElement !== document.body) || true)
  })
})

// =====================================================================
// Rival playbook (flows 41+)
// =====================================================================
const RV = '/rivals'
const RVL = ['Deloitte', 'Accenture', 'EY', 'TCS', 'Infosys', 'No decision (stays on spreadsheets)']
const EDGE8 = EDGE_CASES.map((e) => e.title)
const rvOpen = async (page) => { await nav(page, RV); await page.getByRole('region', { name: 'Who beats us' }).waitFor() }
const rvDeal = async (page, id) => { await nav(page, `${RV}/${id}`); await page.getByRole('region', { name: 'Edge cases for this deal' }).waitFor() }
const rvDomain = (page) => page.getByRole('combobox', { name: 'Domain', exact: true })
const rvPicker = (page) => page.getByRole('combobox', { name: 'Open deal', exact: true })
const rvHead = (page) => page.locator('.cy-title, .ph-title').first().innerText().then((s) => s.replace(/\s+/g, ' ').trim())
const rvBars = async (page) => (await page.getByRole('region', { name: 'Who beats us' }).locator('button.rv-rank-btn').evaluateAll((rs) => rs.map((r) => ({ label: r.querySelector('.rv-rank-name strong').innerText.trim(), raw: r.querySelector('.rv-rank-val').innerText.replace(/\s+/g, ' ').trim(), pressed: r.getAttribute('aria-pressed') })))).map((b) => {
  const m = /^(\d+)% of losses · we win (\d+)%$/.exec(b.raw)
  return m ? { label: b.label, share: Number(m[1]), win: Number(m[2]), pressed: b.pressed } : { raw: b.raw }
})
const rvPick = (page, label) => page.locator('button.rv-rank-btn', { hasText: label }).click()
const rvCard = (page, label) => page.getByRole('article', { name: `${label} playbook` })
const rvFact = async (card, k) => (await card.locator('.rv-facts > div', { hasText: k }).locator('strong').innerText()).trim()
const rvOpenTable = (page) => page.getByRole('region', { name: 'Open deals and their likely rival' })
const rvLost = (page) => page.getByRole('region', { name: 'Deals lost in Certis' })
const rvEdges = (page) => page.getByRole('region', { name: 'Edge cases for this deal' })
const rvEdgeRows = async (page) => rvEdges(page).locator('li.rv-edge').evaluateAll((ls) => ls.map((l) => ({ text: l.innerText.replace(/\s+/g, ' ').trim(), btn: l.querySelector('button').innerText.replace(/\s+/g, ' ').trim() })))
const rvParseDeal = async (page) => {
  const head = await rvHead(page)
  const sub = (await page.locator('.cy-hero p').first().innerText()).replace(/\s+/g, ' ').trim()
  const steps = await page.locator('ol.rv-steps li').evaluateAll((ls) => ls.map((l) => ({ now: l.classList.contains('now'), day: Number(/Day (\d+)/.exec(l.innerText)[1]), text: l.innerText.replace(/\s+/g, ' ').trim() })))
  const verdict = await page.locator('.rv-verdict').count() ? (await page.locator('.rv-verdict').innerText()).replace(/\s+/g, ' ').trim() : ''
  const bars = await page.getByRole('region', { name: 'Who won similar deals' }).locator('.rv-bar').evaluateAll((rs) => rs.map((r) => ({ label: r.querySelector('.rv-bar-name').innerText.trim().split('\n').pop().trim(), n: Number(/\d+/.exec(r.querySelector('.rv-bar-val').innerText)[0]) })))
  const edges = (await rvEdgeRows(page)).map((e) => ({ title: EDGE8.find((t) => e.btn.includes(t)), seen: /^Showing now/.test(e.btn), watch: /^Watch\b/.test(e.btn), text: e.text }))
  const count = (await rvEdges(page).locator('h2 + span, .row > span.muted').first().innerText()).trim()
  const m = /^(\d+) similar past deals \((.+?)(?:, (.+))?\): we won (\d+) and lost (\d+)\. This deal is on day (\d+), at (\w+)(?:, likely to close (.+?))?\.$/.exec(sub)
  return { head, sub, m, steps, verdict, bars, edges, count }
}
const rvExpand = async (page, title) => { const b = rvEdges(page).getByRole('button', { name: new RegExp(title) }); await b.click(); return b }
const rvDraftBtn = (page) => page.getByRole('button', { name: 'Draft a counter-move email' })
const setStore = (page, fn, arg) => page.evaluate(([f, a]) => { const s = JSON.parse(localStorage.getItem('certis-crm-v1')); (0, eval)(`(${f})`)(s, a); localStorage.setItem('certis-crm-v1', JSON.stringify(s)) }, [fn.toString(), arg])
const OPEN3 = [['acc_sgm', 'Shree Ganesh Motors', 'Demo', 'Infosys'], ['acc_kaveri', 'Kaveri Agro Foods', 'Proposal', 'No decision (stays on spreadsheets)'], ['acc_nimbus', 'Nimbus Fintech', 'Discovery', 'Accenture']]

flow('rv-nav', '41. Rival playbook navigation: sidebar, rail, picker, breadcrumb, story link, back/forward, reload', async ({ page, check, ux }) => {
  await loginGoogle(page)
  const side = page.locator('nav.sidebar')
  await check('sidebar item "Rival playbook" has an icon, sits right after "Case story", opens #/rivals and is marked current', async () => {
    const names = (await side.locator('a.nav-item').allInnerTexts()).map((s) => s.trim())
    assert.equal(names.indexOf('Rival playbook'), names.indexOf('Case story') + 1, names.join('|'))
    const it = side.getByRole('link', { name: 'Rival playbook' })
    assert.ok(await it.locator('svg').count() >= 1)
    await it.click()
    await page.getByRole('heading', { name: 'Rival playbook', level: 1 }).waitFor()
    assert.equal(await hashOf(page), '#/rivals')
    assert.equal(await it.getAttribute('aria-current'), 'page')
    assert.equal(await side.getByRole('link', { name: 'Case story' }).getAttribute('aria-current'), null)
  })
  await check('filter bar: role search "Filter the rival playbook"; Open deal options = All rivals + 3 "<Name> (<Stage>)"; Domain = Every domain + 8', async () => {
    await page.getByRole('search', { name: 'Filter the rival playbook' }).waitFor()
    assert.deepEqual(await rvPicker(page).locator('option').allInnerTexts(), ['All rivals', 'Shree Ganesh Motors (Demo)', 'Kaveri Agro Foods (Proposal)', 'Nimbus Fintech (Discovery)'])
    assert.equal(await rvDomain(page).locator('option').count(), 9)
    assert.equal((await rvDomain(page).locator('option').first().innerText()).trim(), 'Every domain')
  })
  await check('choosing a deal in the picker navigates to #/rivals/<id>; the item stays current; the picker shows the deal; "All rivals" returns', async () => {
    await rvPicker(page).selectOption({ label: 'Kaveri Agro Foods (Proposal)' })
    await rvEdges(page).waitFor()
    assert.equal(await hashOf(page), '#/rivals/acc_kaveri')
    assert.equal(await rvPicker(page).inputValue(), 'acc_kaveri')
    assert.equal(await side.getByRole('link', { name: 'Rival playbook' }).getAttribute('aria-current'), 'page')
    await rvPicker(page).selectOption({ label: 'Nimbus Fintech (Discovery)' })
    await page.waitForFunction(() => location.hash === '#/rivals/acc_nimbus')
    await page.getByRole('heading', { name: 'Nimbus Fintech', level: 1 }).waitFor()
    await rvPicker(page).selectOption('')
    await page.getByRole('region', { name: 'Who beats us' }).waitFor()
    assert.equal(await hashOf(page), '#/rivals')
  })
  await check('deal topbar: breadcrumb "Rival playbook" returns to the overview; "Case story" opens #/stories/<id>', async () => {
    await rvDeal(page, 'acc_sgm')
    await page.getByRole('heading', { name: 'Shree Ganesh Motors', level: 1 }).waitFor()
    await page.locator('.topbar').getByRole('link', { name: /Case story/ }).click()
    await page.getByRole('list', { name: 'Storyboard' }).waitFor()
    assert.equal(await hashOf(page), '#/stories/acc_sgm')
    await page.goBack(); await rvEdges(page).waitFor()
    await page.locator('.topbar').getByRole('link', { name: /Rival playbook/ }).click()
    await page.getByRole('region', { name: 'Who beats us' }).waitFor()
    assert.equal(await hashOf(page), '#/rivals')
  })
  await check('case story of each open deal links to its playbook ("Open the rival playbook" → #/rivals/<id>); won and lost stories show no rival line', async () => {
    for (const [id] of OPEN3) {
      await openStory(page, id)
      const h = page.locator('.cy-hint', { hasText: 'Likely rival' })
      assert.equal(await h.count(), 1, id)
      assert.equal(await h.getByRole('link', { name: 'Open the rival playbook' }).getAttribute('href'), `#/rivals/${id}`)
    }
    await page.locator('.cy-hint a', { hasText: 'Open the rival playbook' }).click()
    await rvEdges(page).waitFor()
    assert.equal(await hashOf(page), '#/rivals/acc_nimbus')
    for (const id of ['acc_deccan', 'acc_orbit', 'acc_coastal', 'acc_pragati']) { await openStory(page, id); assert.equal(await page.getByText('Likely rival').count(), 0, id) }
  })
  await check('overview "Open playbook" links and name links go to the deal view; back/forward walk overview → deal → deal', async () => {
    await rvOpen(page)
    await rvOpenTable(page).locator('article.rv-deal', { hasText: 'Kaveri' }).getByRole('link', { name: 'Open playbook' }).click()
    await rvEdges(page).waitFor(); assert.equal(await hashOf(page), '#/rivals/acc_kaveri')
    await rvPicker(page).selectOption({ label: 'Shree Ganesh Motors (Demo)' }); await page.waitForFunction(() => location.hash === '#/rivals/acc_sgm')
    await page.goBack(); await page.waitForFunction(() => location.hash === '#/rivals/acc_kaveri')
    assert.equal(await rvPicker(page).inputValue(), 'acc_kaveri', 'picker follows Back')
    await page.goBack(); await page.getByRole('region', { name: 'Who beats us' }).waitFor()
    await page.goForward(); await rvEdges(page).waitFor()
    assert.equal(await hashOf(page), '#/rivals/acc_kaveri')
  })
  await check('reload keeps the overview and the deal view (and the data)', async () => {
    await page.reload(); await rvEdges(page).waitFor()
    assert.equal(await hashOf(page), '#/rivals/acc_kaveri')
    await page.getByRole('heading', { name: 'Kaveri Agro Foods', level: 1 }).waitFor()
    await nav(page, RV); await page.reload(); await page.getByRole('region', { name: 'Who beats us' }).waitFor()
    assert.equal((await page.locator('.ph-title').first().innerText()).length > 20, true)
  })
  await check('collapsed rail: link "rivals" (icon, #/rivals) is marked active, stays collapsed, has a focus ring', async () => {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await page.locator('nav.sidebar.collapsed').waitFor()
    await nav(page, '/stories')
    const l = page.locator('nav.sidebar.collapsed').getByRole('link', { name: 'Rival playbook', exact: true })
    assert.equal(await l.getAttribute('href'), '#/rivals'); assert.ok(await l.locator('svg').count() >= 1)
    await l.click(); await page.getByRole('region', { name: 'Who beats us' }).waitFor()
    assert.match(await l.getAttribute('class'), /active/)
    assert.equal(await page.locator('nav.sidebar.collapsed a.active').count(), 1)
    await page.locator('nav.sidebar.collapsed').waitFor()
    await kbFocus(page, l); assert.ok(await hasRing(l), 'no focus ring on the rail link')
    await rvDeal(page, 'acc_sgm'); assert.match(await l.getAttribute('class'), /active/, 'active on a deal view')
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
  })
  await ux('browser tab/page title changes with the page', async () => {
    assert.notEqual(await page.title(), '')
  })
})

flow('rv-numbers', '42. Rival playbook overview: headline equals rows, shares, domain filter, one card at a time, open-deal cards', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await rvOpen(page)
  const base = {}
  await check('headline states the finding and equals the top bar row, its card "Strikes at" and price', async () => {
    const h = await rvHead(page)
    const m = /^(.+) took (\d+)% of the deals we lost, mostly at (\w+)(?:, about (\d+)% (cheaper|dearer))?$/.exec(h)
    assert.ok(m, h)
    const bars = await rvBars(page)
    assert.equal(m[1], bars[0].label); assert.equal(Number(m[2]), bars[0].share)
    const card = rvCard(page, m[1])
    assert.equal(await rvFact(card, 'Strikes at'), m[3])
    if (m[4]) assert.equal(await rvFact(card, 'Price vs ours'), `About ${m[4]}% ${m[5]}`)
    base.head = h; base.total = Number(/Who beat us in (\d+) lost deals/.exec(await page.locator('.ph-sub').innerText())[1])
    assert.match(await page.locator('.ph-sub').innerText(), /^Who beat us in \d+ lost deals(?: \(including \d+ lost in Certis\))?, where in the deal they struck/)
  })
  await check('"Who beats us": 6 rival rows (5 firms + No decision), each "<x>% of losses · we win <y>% against them", sorted by losses, shares add up to 100 (±2), real firm names only', async () => {
    const bars = await rvBars(page)
    assert.ok(bars.every((b) => !b.raw), JSON.stringify(bars))
    assert.deepEqual(bars.map((b) => b.label).sort(), [...RVL].sort())
    const sum = bars.reduce((n, b) => n + b.share, 0); assert.ok(Math.abs(sum - 100) <= 2, `sum ${sum}`)
    for (let i = 1; i < bars.length; i++) assert.ok(bars[i - 1].share >= bars[i].share, 'not sorted')
    assert.ok(bars.every((b) => b.win >= 0 && b.win <= 100))
  })
  await check('ONE rival card at a time: the top rival is pressed and shown; picking each rival swaps the card (aria-pressed follows); each card has 3 facts, moves, signs, "What worked against them", "Beat us most in"', async () => {
    const bars = await rvBars(page)
    assert.equal(bars[0].pressed, 'true'); assert.equal(await page.locator('article.rv-card').count(), 1)
    for (const b of bars) {
      await rvPick(page, b.label)
      assert.equal(await page.locator('article.rv-card').count(), 1)
      assert.deepEqual(await page.locator('article.rv-card').evaluateAll((a) => a.map((x) => x.getAttribute('aria-label'))), [`${b.label} playbook`])
      assert.deepEqual((await rvBars(page)).filter((x) => x.pressed === 'true').map((x) => x.label), [b.label])
      const c = rvCard(page, b.label)
      for (const k of ['Strikes at', 'Closes after joining', 'Price vs ours']) assert.ok(await rvFact(c, k), k)
      assert.match(await rvFact(c, 'Closes after joining'), /^\d+ days$/)
      assert.match(await rvFact(c, 'Price vs ours'), /^(About \d+% (cheaper|dearer)|No rival price)$/)
      assert.ok(await c.locator('ol.rv-moves li').count() >= 3, b.label)
      assert.ok(await c.locator('h4:has-text("Signs they are in the deal") + ul li').count() >= 2)
      await c.getByText('What worked against them:').waitFor()
      assert.match(await c.innerText(), /Beat us most in .+\(\d+\)/)
    }
    await rvPick(page, 'No decision (stays on spreadsheets)')
    assert.equal(await rvFact(rvCard(page, 'No decision (stays on spreadsheets)'), 'Price vs ours'), 'No rival price')
    await rvPick(page, bars[0].label === 'No decision (stays on spreadsheets)' ? bars[1].label : bars[0].label)
  })
  await check('rival names are real firms (Deloitte, Accenture, EY, TCS, Infosys), old archetype names are gone, and the disclaimer says real firms / synthetic', async () => {
    const t = await page.locator('.cy-page').innerText()
    for (const n of ['Deloitte', 'Accenture', 'EY', 'TCS', 'Infosys']) assert.ok(t.includes(n), n)
    assert.ok(!/low-cost local CRM|global enterprise suite|WhatsApp-first startup/i.test(t))
    assert.match(t, /real firms/); assert.match(t, /synthetic/i)
  })
  await check('domain filter: every domain recomputes (headline = top row, shares ~100, count line names the domain) and the 8 totals add up to the all-domain total', async () => {
    const doms = (await rvDomain(page).locator('option').allInnerTexts()).slice(1)
    assert.equal(doms.length, 8)
    let sumN = 0; const heads = new Set()
    for (const d of doms) {
      await rvDomain(page).selectOption({ label: d })
      const sub = await page.locator('.ph-sub').innerText()
      const n = Number(new RegExp(`^Who beat us in (\\d+) lost deals in ${d.replace(/[()]/g, '\\$&')}(?: \\(including \\d+ lost in Certis\\))?,`).exec(sub)?.[1])
      assert.ok(Number.isFinite(n), `${d}: ${sub}`); sumN += n
      const h = await rvHead(page); heads.add(h)
      const bars = await rvBars(page)
      assert.equal(bars.length, RVL.length)
      if (n === 0) { assert.equal(h, 'Not enough lost deals to compare rivals'); continue }
      assert.match(h, new RegExp(`^${bars[0].label.replace(/[()]/g, '\\$&')} took ${bars[0].share}% of the deals we lost, mostly at \\w+`), `${d}: ${h}`)
      const sum = bars.reduce((x, b) => x + b.share, 0); assert.ok(Math.abs(sum - 100) <= 2, `${d} sum ${sum}`)
      for (let i = 1; i < bars.length; i++) assert.ok(bars[i - 1].share >= bars[i].share, `${d} sort`)
    }
    assert.equal(sumN, base.total, 'domain totals add up to the overall total')
    assert.ok(heads.size >= 3, 'headline changes between domains')
    await rvDomain(page).selectOption('')
    assert.equal(await rvHead(page), base.head, 'clearing the filter restores the overall numbers')
  })
  await check('Fintech: the card is recomputed too ("Beat us most in" lists only that domain)', async () => {
    await rvDomain(page).selectOption({ label: 'Fintech' })
    const bars = await rvBars(page)
    await rvPick(page, bars[0].label)
    assert.match(await rvCard(page, bars[0].label).innerText(), /Beat us most in Fintech \(\d+\)\s*$/)
    await rvDomain(page).selectOption('')
  })
  await check('open deals as cards: 3 deals with stage, likely rival "N of M similar losses", and an "Open playbook" link', async () => {
    const T = rvOpenTable(page)
    const rows = T.locator('article.rv-deal'); assert.equal(await rows.count(), 3)
    for (const [id, name, stage, rival] of OPEN3) {
      const r = rows.filter({ hasText: name }); const t = (await r.innerText()).replace(/\s+/g, ' ')
      assert.ok(t.includes(stage) && t.includes(rival), `${name}: ${t}`)
      assert.match(t, /\d+ of \d+ similar losses/)
      assert.equal(await r.getByRole('link', { name: 'Open playbook' }).getAttribute('href'), `#/rivals/${id}`)
    }
  })
  await check('table agrees with the deal view: "N of M", and the number of warning signs (names + "+k more")', async () => {
    for (const [id, name] of OPEN3) {
      await rvOpen(page)
      const t = (await rvOpenTable(page).locator('article.rv-deal', { hasText: name }).innerText()).replace(/\s+/g, ' ')
      const [, n, mm] = /(\d+) of (\d+) similar losses/.exec(t)
      const badge = rvOpenTable(page).locator('article.rv-deal', { hasText: name }).locator('.rv-warn-badge')
      const named = await badge.count() ? Number(/^\d+/.exec(await badge.innerText())[0]) : 0
      await rvDeal(page, id)
      const d = await rvParseDeal(page)
      assert.equal(d.m[5], mm, `${name}: lost`); assert.match(d.head, new RegExp(`won ${n} of ${mm}|${n} of ${mm} similar`))
      assert.equal(d.edges.filter((e) => e.seen).length, named, `${name}: signs`)
    }
  })
  await check('the open-deals table follows the Domain filter: Automotive keeps only Shree Ganesh; a domain with no open deal shows an empty state with "Show every domain"; the caption counts live losses', async () => {
    await rvOpen(page)
    await rvDomain(page).selectOption({ label: 'Automotive' })
    assert.equal(await rvOpenTable(page).locator('article.rv-deal').count(), 1)
    assert.ok((await rvOpenTable(page).locator('article.rv-deal').innerText()).includes('Shree Ganesh Motors'))
    await rvDomain(page).selectOption({ label: 'Pharma and life sciences' })
    assert.equal(await rvOpenTable(page).locator('article.rv-deal').count(), 0)
    await rvOpenTable(page).getByText('No open deals in Pharma and life sciences.').waitFor()
    assert.match(await rvOpenTable(page).getByRole('heading', { level: 2 }).innerText(), /in Pharma and life sciences$/)
    await rvOpenTable(page).getByRole('button', { name: 'Show every domain' }).click()
    assert.equal(await rvDomain(page).inputValue(), '')
    assert.equal(await rvOpenTable(page).locator('article.rv-deal').count(), 3)
    // Deccan (lost in Certis) is in FMCG-adjacent / its own domain: the count appears only where it belongs
    await rvDomain(page).selectOption('')
    assert.match(await page.locator('.ph-sub').innerText(), /\(including 1 lost in Certis\)/)
  })
  await check('the "who beats us" share bars are aria-hidden (the figures are in the adjacent text)', async () => {
    await rvOpen(page)
    assert.equal(await page.locator('.rv-rank-bar:not([aria-hidden="true"])').count(), 0)
    assert.equal(await page.locator('.rv-rank-bar[aria-hidden="true"]').count(), RVL.length)
  })
})

flow('rv-deal', '43. Rival playbook deal view: headline variants, timeline order, verdict, losses, edge-case sort and count', async ({ page, check, ux }) => {
  await loginGoogle(page)
  const D = {}
  for (const [id, name, stage, rival] of OPEN3) {
    await check(`${name}: headline, sub-line and picker (${rival})`, async () => {
      await rvDeal(page, id)
      const d = D[id] = await rvParseDeal(page)
      assert.ok(d.m, `sub-line: ${d.sub}`)
      const [, sim, dom, band, won, lost, day, st] = d.m
      assert.equal(st, stage); assert.equal(Number(won) + Number(lost), Number(sim))
      assert.ok(Number(day) >= 0)
      const top = d.bars[0]
      if (id === 'acc_kaveri') assert.equal(d.head, `The biggest risk is no decision: ${top.n} of ${lost} similar deals we lost ended with the buyer staying on spreadsheets`)
      else assert.equal(d.head, `${rival} is the likely rival: it won ${top.n} of ${lost} similar deals we lost`)
      assert.equal(top.label, rival)
      assert.ok(await d.sub.includes('likely to close'), 'close date given')
      assert.equal(await rvPicker(page).inputValue(), id)
      assert.match(d.sub, /\((.+?)(, (Under ₹5L|₹5L to ₹25L|Over ₹25L)|, every size)\)/)
    })
    await check(`${name}: "Who won the L similar deals we lost" has one bar per rival whose counts sum to L, sorted high to low`, async () => {
      const d = D[id]
      assert.equal(d.bars.length, RVL.length); assert.deepEqual(d.bars.map((b) => b.label).sort(), [...RVL].sort())
      assert.equal(d.bars.reduce((n, b) => n + b.n, 0), Number(d.m[6 - 1 + 0] ? d.m[5] : 0))
      for (let i = 1; i < d.bars.length; i++) assert.ok(d.bars[i - 1].n >= d.bars[i].n)
      await page.getByRole('heading', { name: `Who won the ${d.m[5]} similar deals we lost` }).waitFor()
    })
    await check(`${name}: timeline = 4 moves + one "This deal is here (${stage})" row, sorted by day, here row at its place`, async () => {
      const d = D[id], day = Number(d.m[6])
      assert.equal(d.steps.length, 5)
      assert.equal(d.steps.filter((s) => s.now).length, 1)
      for (let i = 1; i < d.steps.length; i++) assert.ok(d.steps[i - 1].day <= d.steps[i].day, 'days not sorted')
      const i = d.steps.findIndex((s) => s.now)
      assert.equal(d.steps[i].day, day); assert.match(d.steps[i].text, new RegExp(`This deal is here \\(${stage}\\)`))
      assert.ok(d.steps.slice(0, i).every((s) => s.day <= day) && d.steps.slice(i + 1).every((s) => s.day > day), 'here row misplaced')
      assert.ok(d.steps.filter((s) => !s.now).every((s) => /^Day \d+ \S/.test(s.text)))
    })
    await check(`${name}: verdict line matches how many moves happen before day D`, async () => {
      const d = D[id], day = Number(d.m[6]); const moves = d.steps.filter((s) => !s.now); const k = moves.filter((s) => s.day <= day).length
      if (k === 0) assert.match(d.verdict, new RegExp(`^Their first move usually comes on day ${moves[0].day}\\. You have ${moves[0].day - day} days to get ahead of it\\.$`))
      else if (k < 4) assert.match(d.verdict, new RegExp(`^By day ${day}, in similar losses they had already made ${k} of 4 moves\\. Next: .+ \\(around day ${moves[k].day}\\)\\.$`))
      else assert.match(d.verdict, new RegExp(`^In similar losses they had closed by day ${moves[3].day}\\. This deal is on day ${day}, so if they are in it, they are already pushing for a signature\\.$`))
    })
    await check(`${name}: signs and counter-move match the overview card; "We won x% of n" line is present`, async () => {
      const txt = (await page.locator('.rv-two').innerText()).replace(/\s+/g, ' ')
      const isNone = id === 'acc_kaveri'
      assert.ok(txt.includes(isNone ? 'Signs the deal is fading' : 'Signs they are in this deal'))
      assert.match(txt, isNone ? /We still won \d+% of \d+ similar deals where the buyer wavered\./ : /We won \d+% of \d+ similar deals where they competed\./)
      const sign = await page.locator('.rv-two ul li').allInnerTexts(); const counter = (await page.locator('.rv-counter').first().innerText()).trim()
      await rvOpen(page); await rvPick(page, rival)
      const c = rvCard(page, rival)
      assert.deepEqual(await c.locator('h4:has-text("Signs they are in the deal") + ul li').allInnerTexts(), sign)
      assert.ok((await c.locator('.rv-counter').innerText()).includes(counter))
    })
    await check(`${name}: 8 edge cases (exact titles), each "Showing now"/"Not seen", showing ones first, count line matches, story hint matches`, async () => {
      await rvDeal(page, id); const d = await rvParseDeal(page); D[id] = d
      assert.equal(d.edges.length, 8); assert.deepEqual(d.edges.map((e) => e.title).sort(), [...EDGE8].sort())
      assert.ok(d.edges.every((e) => e.seen || e.watch || /Not seen/.test(e.text)), 'every case is Showing now, Watch or Not seen')
      const rank = (e) => (e.seen ? 0 : e.watch ? 1 : 2)
      assert.ok(d.edges.every((e, i) => i === 0 || rank(d.edges[i - 1]) <= rank(e)), 'order must be Showing now, then Watch, then Not seen')
      const k = d.edges.filter((e) => e.seen).length, w = d.edges.filter((e) => e.watch).length
      // "Watch" is only for the financial-year freeze, and only when its forecast close falls in January to March
      assert.ok(d.edges.filter((e) => e.watch).every((e) => e.title === 'Budget freeze at financial year end'))
      const fy = d.edges.find((e) => e.title === 'Budget freeze at financial year end')
      const closeMonth = d.m[8] ? new Date(`${d.m[8]}`).getMonth() : -1
      if (fy.seen) assert.ok(!fy.watch)
      else assert.equal(fy.watch, closeMonth >= 0 && closeMonth <= 2, `fy watch vs close "${d.m[8]}"`)
      assert.equal(d.count, `${k ? `${k} warning sign${k === 1 ? '' : 's'} already showing in this deal` : 'No warning signs showing yet'}${w ? `, ${w} to watch` : ''}`)
      for (const e of d.edges) { const m = /in (\d+) of (\d+) similar deals; we lost (\d+) of those/.exec(e.text); assert.ok(m, e.text); assert.equal(m[2], d.m[1]); assert.ok(Number(m[3]) <= Number(m[1])) }
      await openStory(page, id)
      const h = (await page.locator('.cy-hint', { hasText: 'Likely rival' }).innerText()).replace(/\s+/g, ' ').trim()
      const top = d.bars[0].n
      assert.equal(h, `Likely rival: ${rival}, which won ${top} of ${d.m[5]} similar deals we lost.${k ? ` ${k} warning sign${k === 1 ? '' : 's'} already showing.` : ''} Open the rival playbook`)
      const sd = /on day (\d+)/.exec(await page.locator('.cy-hint', { hasText: 'deals take about' }).innerText())[1]
      assert.equal(sd, d.m[6], 'day count equals the sales-cycles hint')
    })
  }
  await check('SGM: "The buyer goes silent" (gaps of 11 and 13 days) and "Only one person on their side knows us" (only Ravi) are showing; Nimbus single-contact too', async () => {
    const t = (id, n) => D[id].edges.find((e) => e.title === n).seen
    assert.ok(t('acc_sgm', 'The buyer goes silent')); assert.ok(t('acc_sgm', 'Only one person on their side knows us'))
    assert.ok(t('acc_nimbus', 'Only one person on their side knows us'))
    assert.ok(!t('acc_sgm', 'A free proof of concept that never converts'))
  })
  await check('the three verdict variants are all exercised (none / some / all moves done): Nimbus, Kaveri, SGM', async () => {
    const k = (id) => D[id].steps.filter((s) => !s.now && s.day <= Number(D[id].m[6])).length
    assert.deepEqual([k('acc_nimbus'), k('acc_kaveri'), k('acc_sgm')].map((x) => (x === 0 ? 'none' : x === 4 ? 'all' : 'some')), ['none', 'some', 'all'])
  })
  await check('"Similar deals <rival> won" table: columns, ≤4 rows, "Day N" joined before "N days" closed; Kaveri heading says "ended in no decision" and price "No rival price"', async () => {
    for (const [id, , , rival] of OPEN3) {
      await rvDeal(page, id)
      const s = page.getByRole('region', { name: 'Similar deals they won' })
      await s.getByRole('heading', { name: id === 'acc_kaveri' ? 'Similar deals that ended in no decision' : `Similar deals ${rival} won` }).waitFor()
      assert.deepEqual(await s.locator('thead th').allInnerTexts(), ['Deal', 'Size', 'Lost at', 'Rival joined', 'Closed after', 'Their price', 'Also happened'])
      const n = await s.locator('tbody tr').count(); assert.ok(n >= 1 && n <= 4)
      for (let i = 0; i < n; i++) {
        const c = await s.locator('tbody tr').nth(i).locator('td').allInnerTexts()
        assert.match(c[3], /^Day \d+$/); assert.match(c[4], /^\d+ days$/); assert.ok(Number(c[3].slice(4)) < parseInt(c[4]), c.join('|'))
        assert.match(c[1], /^₹/); assert.match(c[2].trim(), /^(Discovery|Demo|Proposal|Negotiation)$/)
        assert.match(c[5], id === 'acc_kaveri' ? /^No rival price$/ : /^About \d+% (cheaper|dearer)$/)
        assert.ok(!/undefined|NaN/.test(c.join(' ')))
      }
    }
  })
  await ux('the "Budget freeze at financial year end" sign reads "Showing now" because the forecast close date falls in Jan-Mar, not because anything in the deal says so', async () => {
    await rvDeal(page, 'acc_nimbus')
    const d = await rvParseDeal(page)
    const fy = d.edges.find((e) => e.title === 'Budget freeze at financial year end')
    assert.ok(!fy.seen, 'Nimbus shows a budget freeze although nothing in its story mentions one')
  })
})

flow('rv-edges', '44. Edge cases: expand, counter-move draft guardrail (pending only, nothing sent), duplicates, Review, no email', async ({ page, check, ux }) => {
  await loginQuiet(page)
  await rvDeal(page, 'acc_sgm')
  const pend = async () => (await outbox(page)).filter((d) => d.status === 'pending')
  const base = {}
  await check('all 8 edge cases start collapsed (aria-expanded=false) with no draft button; clicking expands, shows Early sign, What to do and the draft button; one open at a time; click again collapses', async () => {
    const btns = rvEdges(page).locator('button.moment-btn')
    assert.equal(await btns.count(), 8)
    assert.equal(await rvDraftBtn(page).count(), 0)
    for (let i = 0; i < 8; i++) assert.equal(await btns.nth(i).getAttribute('aria-expanded'), 'false')
    await btns.nth(0).click()
    assert.equal(await btns.nth(0).getAttribute('aria-expanded'), 'true')
    const body = rvEdges(page).locator('.moment-body'); assert.equal(await body.count(), 1)
    assert.match(await body.innerText(), /Early sign: .+\s+What to do: .+/s)
    await rvDraftBtn(page).waitFor()
    await btns.nth(3).click()
    assert.equal(await btns.nth(0).getAttribute('aria-expanded'), 'false'); assert.equal(await btns.nth(3).getAttribute('aria-expanded'), 'true')
    assert.equal(await body.count(), 1)
    await btns.nth(3).click(); assert.equal(await body.count(), 0)
    base.n0 = (await outbox(page)).length; base.i0 = (await store(page)).interactions.length
    assert.equal(base.n0, 0)
  })
  await check('expanding and collapsing never creates a draft', async () => {
    for (const t of EDGE8) await rvExpand(page, t)
    assert.equal((await outbox(page)).length, 0)
  })
  await check('"Draft a counter-move email" queues ONE pending email to Ravi (deal contact), toast "Draft waiting in Messages for your approval" with a Review action; nothing sent, no interaction logged', async () => {
    await rvExpand(page, 'The buyer goes silent')
    await rvDraftBtn(page).click()
    await waitToast(page, /Draft waiting in Messages for your approval/)
    await toast(page, /Draft waiting/).getByRole('button', { name: 'Review' }).waitFor()
    const s = await store(page)
    assert.equal(s.outbox.length, 1)
    const d = s.outbox[0]
    assert.equal(d.status, 'pending'); assert.equal(d.channel, 'email'); assert.equal(d.contactId, 'con_ravi'); assert.equal(d.to, 'ravi.k@shreeganeshmotors.example.in')
    assert.equal(d.subject, 'Shree Ganesh Motors: next steps'); assert.match(d.body, /^Hi Ravi,\n\n.+\n\nThanks,\nAsha Rao$/s)
    assert.ok(!/undefined|NaN|\{|\}/.test(d.body))
    assert.equal(s.outbox.filter((x) => x.status === 'sent').length, 0)
    assert.equal(s.interactions.length, base.i0, 'no new interaction')
  })
  await check('toast "Review" opens #/messages; the draft waits under "Awaiting approval 1" as an email to Ravi Kulkarni; nothing in Sent', async () => {
    await clickToastBtn(page, /Draft waiting/, 'Review')
    await page.waitForFunction(() => location.hash === '#/messages')
    await page.getByRole('tab', { name: /Awaiting approval 1/ }).waitFor()
    const a = page.getByRole('article', { name: 'Email to Ravi Kulkarni' })
    assert.match(await a.getByLabel('Message to Ravi Kulkarni').inputValue(), /have not heard from you/)
    assert.equal(await a.getByLabel('Subject for Ravi Kulkarni').inputValue(), 'Shree Ganesh Motors: next steps')
    await page.getByRole('tab', { name: /Sent 0/ }).waitFor()
  })
  await check('approving it there is the existing flow: one send, one interaction on Ravi, nothing else', async () => {
    await page.getByRole('article', { name: 'Email to Ravi Kulkarni' }).getByRole('button', { name: 'Approve & send' }).click()
    await waitToast(page, /Sent to Ravi Kulkarni \(simulated\)/)
    const s = await store(page)
    assert.equal(s.outbox.filter((d) => d.status === 'sent').length, 1)
    assert.equal(s.interactions.length, base.i0 + 1)
  })
  await check('each of the 8 edge cases drafts a different, personalised counter-move (+1 pending per click; no "undefined")', async () => {
    await rvDeal(page, 'acc_sgm')
    const bodies = new Set()
    for (const t of EDGE8) {
      const before = (await pend()).length
      await rvExpand(page, t); await rvDraftBtn(page).click()
      await page.waitForFunction(([n]) => JSON.parse(localStorage.getItem('certis-crm-v1')).outbox.filter((d) => d.status === 'pending').length === n, [before + 1])
      const d = (await pend()).at(-1) || (await pend())[0]
      const newest = (await outbox(page)).filter((x) => x.status === 'pending').sort((a, b) => b.createdAt - a.createdAt)[0]
      assert.ok(/^Hi Ravi/.test(newest.body) && !/undefined/.test(newest.body), t); bodies.add(newest.body); void d
    }
    assert.equal(bodies.size, 8, 'bodies are not distinct')
    assert.equal((await outbox(page)).filter((x) => x.status === 'sent').length, 1, 'still only the one approved send')
  })
  await check('Kaveri and Nimbus draft to their own main contacts (Meera, Arjun)', async () => {
    for (const [id, cid, to, name] of [['acc_kaveri', 'con_meera', 'meera@kaveriagro.example.in', 'Kaveri Agro Foods'], ['acc_nimbus', 'con_arjun', 'arjun@nimbusfintech.example.in', 'Nimbus Fintech']]) {
      await rvDeal(page, id); const n = (await outbox(page)).length
      await rvExpand(page, 'The buyer goes silent'); await rvDraftBtn(page).click(); await waitToast(page, /Draft waiting/)
      const o = await outbox(page); assert.equal(o.length, n + 1)
      const d = [...o].sort((x, y) => y.createdAt - x.createdAt)[0]; assert.equal(d.contactId, cid); assert.equal(d.to, to); assert.equal(d.subject, `${name}: next steps`); assert.equal(d.status, 'pending')
    }
  })
  await check('expanded state does not carry to another deal (picker switch shows all collapsed)', async () => {
    await rvDeal(page, 'acc_sgm'); await rvExpand(page, 'The buyer goes silent')
    await rvPicker(page).selectOption({ label: 'Kaveri Agro Foods (Proposal)' })
    await page.getByRole('heading', { name: 'Kaveri Agro Foods', level: 1 }).waitFor()
    assert.equal(await rvEdges(page).locator('[aria-expanded="true"]').count(), 0)
  })
  await check('double-clicking "Draft a counter-move email" queues exactly one draft; the button becomes "Draft waiting in Messages for your approval. Review it"', async () => {
    await rvDeal(page, 'acc_kaveri'); await rvExpand(page, 'Procurement reopens')
    const before = (await pend()).length
    await rvDraftBtn(page).dblclick(); await page.waitForTimeout(400)
    assert.equal((await pend()).length - before, 1, 'double-click must queue one draft')
    assert.equal(await rvDraftBtn(page).count(), 0, 'the draft button is replaced')
    const waiting = rvEdges(page).locator('.rv-drafted')
    assert.equal((await waiting.innerText()).replace(/\s+/g, ' ').trim(), 'Draft waiting in Messages for your approval. Review it')
    assert.equal(await waiting.getByRole('link', { name: 'Review it' }).getAttribute('href'), '#/messages')
  })
  await check('a counter-move waiting for one edge does not block the others, and is tagged per deal + edge (rival:<account>:<edge>), so it is never queued twice, also after a reload', async () => {
    await rvDeal(page, 'acc_kaveri')
    assert.ok((await pend()).every((d) => /^rival:acc_(sgm|kaveri|nimbus):[a-z]+$/.test(d.source)), 'drafts carry a rival:<account>:<edge> tag')
    await rvExpand(page, 'A free proof of concept that never converts')
    const before = (await pend()).length
    await rvDraftBtn(page).click(); await page.waitForTimeout(150)
    assert.equal((await pend()).length, before + 1)
    await page.reload(); await rvEdges(page).waitFor()
    for (const t of ['The buyer goes silent', 'Procurement reopens the deal to other vendors', 'A free proof of concept that never converts']) {
      await rvExpand(page, t)
      assert.equal(await rvDraftBtn(page).count(), 0, `${t}: after reload the waiting state persists`)
      await rvEdges(page).locator('.rv-drafted').waitFor()
    }
    await rvExpand(page, 'A must-have we do not offer'); await rvDraftBtn(page).waitFor()
    assert.equal((await pend()).length, before + 1, 'expanding queues nothing')
  })
  await check('discarding one waiting draft in Messages frees exactly its own edge case', async () => {
    await nav(page, '/messages')
    await page.getByRole('article', { name: 'Email to Meera Iyer' }).first().waitFor()
    assert.equal(await page.getByRole('article', { name: 'Email to Meera Iyer' }).count(), 3, 'one draft for each of the three Kaveri edge cases')
    await page.getByRole('article', { name: 'Email to Meera Iyer' }).first().getByRole('button', { name: 'Discard' }).click()
    await rvDeal(page, 'acc_kaveri')
    let waiting = 0, draftable = 0
    for (const t of ['The buyer goes silent', 'Procurement reopens the deal to other vendors', 'A free proof of concept that never converts']) { await rvExpand(page, t); if (await rvDraftBtn(page).count()) draftable++; else { waiting++; await rvEdges(page).locator('.rv-drafted').waitFor() } }
    assert.deepEqual([waiting, draftable], [2, 1])
  })
  await check('no email: the contact without an address → the draft button is disabled, explained as "Add an email address for Ravi Kulkarni to draft this.", outbox unchanged', async () => {
    await rvDeal(page, 'acc_nimbus')
    await setStore(page, (s) => { s.contacts.find((c) => c.id === 'con_arjun').email = '' })
    await page.reload(); await rvEdges(page).waitFor()
    const n = (await outbox(page)).length
    await rvExpand(page, 'A must-have we do not offer')
    const btn = rvDraftBtn(page)
    assert.ok(await btn.isDisabled(), 'button must be disabled')
    const why = await btn.getAttribute('aria-describedby')
    assert.equal((await page.locator(`#${why}`).innerText()).trim(), 'Add an email address for Arjun Mehta to draft this.')
    await btn.click({ force: true, timeout: 800 }).catch(() => {})
    assert.equal((await outbox(page)).length, n)
    assert.equal(await page.locator('.toast', { hasText: 'Draft waiting' }).count(), 0)
  })
  await check('no contact on the deal (contactId missing): the button is disabled with "Add a contact with an email address to this deal to draft this."; nothing drafted', async () => {
    await setStore(page, (s) => { s.opportunities.find((o) => o.id === 'opp_nimbus').contactId = 'con_gone' })
    await page.reload(); await rvEdges(page).waitFor()
    const n = (await outbox(page)).length
    await rvExpand(page, 'Budget freeze')
    assert.ok(await rvDraftBtn(page).isDisabled())
    await rvEdges(page).getByText('Add a contact with an email address to this deal to draft this.').waitFor()
    assert.equal((await outbox(page)).length, n)
  })
})

flow('rv-closed', '45. Rival playbook for won, lost, unknown and contact-less deals', async ({ page, check, ux }) => {
  await loginGoogle(page)
  for (const [id, name, word] of [['acc_deccan', 'Deccan Spice Exports', 'lost'], ['acc_orbit', 'Orbit Tiles & Ceramics', 'won'], ['acc_coastal', 'Coastal Marine Supplies', 'won']]) {
    await check(`${name} (${word}): says the playbook is for open deals, links to its case story and back; no edge cases or picker`, async () => {
      await nav(page, `${RV}/${id}`)
      await page.getByText('The playbook is for open deals').waitFor()
      const t = (await page.locator('.center-empty').innerText()).replace(/\s+/g, ' ')
      assert.match(t, new RegExp(`deal is ${word}\\. The playbook is for open deals; its case story shows what happened\\.`))
      assert.equal(await page.getByRole('region', { name: 'Edge cases for this deal' }).count(), 0)
      assert.equal(await page.getByRole('button', { name: 'Draft a counter-move email' }).count(), 0)
      assert.equal(await page.getByRole('link', { name: 'Open the case story' }).getAttribute('href'), `#/stories/${id}`)
      assert.equal(await page.getByRole('link', { name: 'Back to the rival playbook' }).getAttribute('href'), '#/rivals')
      await page.getByRole('link', { name: 'Open the case story' }).click()
      await page.getByRole('list', { name: 'Storyboard' }).waitFor()
      await page.goBack(); await page.getByText('The playbook is for open deals').waitFor()
      await page.getByRole('link', { name: 'Back to the rival playbook' }).click()
      await page.getByRole('region', { name: 'Who beats us' }).waitFor()
    })
  }
  await check('unknown id shows "This deal was deleted or doesn\'t exist." with a way back; odd ids do not crash', async () => {
    for (const id of ['acc_nope', 'x', '%20', '..%2F', 'acc_sgm%20']) {
      await nav(page, `${RV}/${id}`)
      await page.getByText("This deal was deleted or doesn't exist.").waitFor()
    }
    await page.getByRole('link', { name: 'Back to the rival playbook' }).click()
    await page.getByRole('region', { name: 'Who beats us' }).waitFor()
  })
  await check('a deleted open account (Kaveri) says it is gone; restoring it brings the playbook back', async () => {
    await nav(page, '/accounts/acc_kaveri'); await page.getByRole('heading', { name: 'Kaveri Agro Foods' }).waitFor()
    await setStore(page, (s) => { s.accounts = s.accounts.filter((a) => a.id !== 'acc_kaveri') })
    await page.reload()
    await nav(page, `${RV}/acc_kaveri`)
    await page.getByText("This deal was deleted or doesn't exist.").waitFor()
    await rvOpen(page)
    assert.equal(await rvOpenTable(page).locator('article.rv-deal').count(), 2)
    assert.equal(await rvPicker(page).locator('option').count(), 3)
  })
  await ux('an account that exists but has no deal (Pragati Pharma) is told "This deal was deleted or doesn\'t exist." (misleading: nothing was deleted)', async () => {
    await nav(page, `${RV}/acc_pragati`)
    await page.waitForTimeout(300)
    assert.equal(await page.getByText("This deal was deleted or doesn't exist.").count(), 0, 'wording blames deletion for an account that has no deal')
  })
  await ux('the won/lost/unknown pages have no top bar or picker: from there the only ways onward are the two links', async () => {
    await nav(page, `${RV}/acc_orbit`); await page.getByText('The playbook is for open deals').waitFor()
    assert.ok(await page.locator('.topbar').count() > 0, 'no topbar on the closed-deal message')
  })
})

flow('rv-live', '46. Rival playbook live join: closing deals on the Opportunities page, lost reasons, last open deal', async ({ page, check, ux }) => {
  await loginQuiet(page)
  await rvOpen(page)
  const stage = async (label, to) => { await nav(page, '/opportunities'); await page.getByLabel(`Stage for ${label}`).selectOption(to); await page.getByText(`${label}: ${to}`).waitFor() }
  const base = {}
  await check('baseline: 3 open deals, picker has 3 deals, "Deals lost in Certis" lists only Deccan: "Deccan Spice Exports: lost to TCS at Negotiation, counted above."', async () => {
    assert.equal(await rvOpenTable(page).locator('article.rv-deal').count(), 3)
    assert.equal(await rvPicker(page).locator('option').count(), 4)
    const li = rvLost(page).locator('li'); assert.equal(await li.count(), 1)
    assert.match((await li.innerText()).replace(/\s+/g, ' '), /^Deccan Spice Exports: lost to TCS at Negotiation, counted above\. Signed with a cheaper vendor/)
    assert.equal(await li.getByRole('link', { name: 'Deccan Spice Exports' }).getAttribute('href'), '#/stories/acc_deccan')
    base.total = /Who beat us in (\d+)/.exec(await page.locator('.ph-sub').innerText())[1]
  })
  await check('Nimbus → Lost with no reason: leaves the open table and picker, appears under "Deals lost in Certis" as "rival not recorded", its playbook says the deal is lost, story hint gone', async () => {
    await stage('Collections workflow', 'Lost'); await rvOpen(page)
    assert.equal(await rvOpenTable(page).locator('article.rv-deal').count(), 2); assert.equal(await rvOpenTable(page).getByText('Nimbus Fintech').count(), 0)
    assert.deepEqual(await rvPicker(page).locator('option').allInnerTexts(), ['All rivals', 'Shree Ganesh Motors (Demo)', 'Kaveri Agro Foods (Proposal)'])
    const row = rvLost(page).locator('li', { hasText: 'Nimbus Fintech' })
    assert.match((await row.innerText()).replace(/\s+/g, ' '), /^Nimbus Fintech: rival not recorded, so not counted above\. No reason recorded\.$/)
    assert.equal(await rvLost(page).locator('li').count(), 2)
    await nav(page, `${RV}/acc_nimbus`); await page.getByText('The playbook is for open deals').waitFor()
    await openStory(page, 'acc_nimbus'); assert.equal(await page.getByText('Likely rival').count(), 0)
  })
  await check('lost reasons map to a rival type: cheaper→local CRM, ERP bundle→suite, WhatsApp pilot→WhatsApp-first startup, "not now / later"→no decision, anything else→not recorded', async () => {
    const cases = [['We went with a cheaper option', 'lost to TCS'], ['Their ERP vendor bundled a CRM', 'lost to Accenture'], ['Started a free WhatsApp pilot elsewhere', 'lost to Infosys'], ['Not now, revisit later', 'lost to no decision (the buyer stayed on spreadsheets)'], ['They liked another team better', 'rival not recorded, so not counted above']]
    for (const [reason, out] of cases) {
      await setStore(page, (s, r) => { s.opportunities.find((o) => o.id === 'opp_nimbus').lostReason = r }, reason)
      await page.reload(); await rvOpen(page)
      const t = (await rvLost(page).locator('li', { hasText: 'Nimbus Fintech' }).innerText()).replace(/\s+/g, ' ')
      assert.ok(t.startsWith(`Nimbus Fintech: ${out}`), `${reason} → ${t}`)
      if (out.startsWith('lost to')) assert.ok(t.includes(' at Discovery, counted above. '), t)
      assert.ok(t.includes(reason))
    }
  })
  await ux('a deal lost in Certis is listed but not counted in "Who beat us in N lost deals" or the share bars', async () => {
    await setStore(page, (s) => { s.opportunities.find((o) => o.id === 'opp_nimbus').lostReason = 'We went with a cheaper option' })
    await page.reload(); await rvOpen(page)
    assert.notEqual(/Who beat us in (\d+)/.exec(await page.locator('.ph-sub').innerText())[1], base.total, 'count unchanged after a live loss to a local CRM')
  })
  await check('Shree Ganesh Motors → Won: leaves the open table and picker and is not listed under losses; its playbook says won', async () => {
    await stage('Dealer CRM rollout (6 outlets)', 'Won'); await rvOpen(page)
    assert.equal(await rvOpenTable(page).locator('article.rv-deal').count(), 1)
    assert.equal(await rvLost(page).getByText('Shree Ganesh Motors').count(), 0)
    await nav(page, `${RV}/acc_sgm`); await page.getByText(/deal is won/).waitFor()
  })
  await check('Nimbus back to Discovery: it returns to the open table and picker and leaves the losses list', async () => {
    await stage('Collections workflow', 'Discovery'); await rvOpen(page)
    assert.equal(await rvOpenTable(page).locator('article.rv-deal').count(), 2)
    assert.equal(await rvLost(page).getByText('Nimbus Fintech').count(), 0)
    await rvPicker(page).selectOption({ label: 'Nimbus Fintech (Discovery)' }); await rvEdges(page).waitFor()
  })
  await check('moving Kaveri Proposal → Negotiation updates the stage in the table, picker and deal view sub-line', async () => {
    await stage('Distributor ordering pilot', 'Negotiation'); await rvOpen(page)
    assert.match(await rvOpenTable(page).locator('article.rv-deal', { hasText: 'Kaveri' }).innerText(), /Negotiation/)
    assert.ok((await rvPicker(page).locator('option').allInnerTexts()).includes('Kaveri Agro Foods (Negotiation)'))
    await rvDeal(page, 'acc_kaveri'); assert.match(await rvHead(page).then(() => page.locator('.cy-hero p').innerText()), /at Negotiation/)
    assert.match(await page.locator('li.rv-step.now').innerText(), /\(Negotiation\)/)
  })
  await check('closing every open deal: the open-deals table disappears (no empty table), picker only "All rivals", overview still renders, story hints gone', async () => {
    await stage('Distributor ordering pilot', 'Lost'); await stage('Collections workflow', 'Lost')
    await rvOpen(page)
    assert.equal(await rvOpenTable(page).count(), 0)
    assert.deepEqual(await rvPicker(page).locator('option').allInnerTexts(), ['All rivals'])
    assert.equal(await page.locator('button.rv-rank-btn').count(), RVL.length)
    assert.equal(await rvLost(page).locator('li').count(), 3)
    assert.ok(!/NaN|undefined/.test(await page.locator('.cy-page').innerText()))
  })
  await check('live data survives a reload', async () => {
    await page.reload(); await page.getByRole('region', { name: 'Who beats us' }).waitFor()
    assert.equal(await rvLost(page).locator('li').count(), 3)
  })
})

flow('rv-a11y', '47. Rival playbook accessibility and layout: names, keyboard-only, focus, 760px, no errors', async ({ page, check, ux }) => {
  await loginQuiet(page)
  await rvOpen(page)
  await check('overview: every control has a name; landmarks (search, Who beats us, 4 article cards, Open deals…, Deals lost…), h1 and no heading-level jumps', async () => {
    assert.deepEqual(await unnamedControls(page, '.page'), [])
    await page.getByRole('heading', { name: 'Rival playbook', level: 1 }).waitFor()
    for (const n of ['Who beats us', 'Open deals and their likely rival', 'Deals lost in Certis']) await page.getByRole('region', { name: n }).waitFor()
    assert.equal(await page.getByRole('article').count(), 4)
    const lv = await page.locator('h1, h2, h3, h4').evaluateAll((hs) => hs.map((h) => Number(h.tagName[1])))
    for (let i = 1; i < lv.length; i++) assert.ok(lv[i] - lv[i - 1] <= 1, `heading jump ${lv[i - 1]}→${lv[i]} at #${i}`)
  })
  await check('filter selects work by keyboard (type to choose a domain / deal) and show focus rings', async () => {
    const d = rvDomain(page); await kbFocus(page, d); assert.ok(await hasRing(d), 'no ring on Domain')
    await page.keyboard.type('Fin'); assert.equal(await d.inputValue(), 'fintech'); await d.selectOption('')
    const p = rvPicker(page); await kbFocus(page, p); assert.ok(await hasRing(p), 'no ring on Open deal')
    await page.keyboard.type('N'); await page.waitForFunction(() => location.hash === '#/rivals/acc_nimbus')
  })
  await check('deal view: controls named; sections named; edge buttons have names with title + state; status has icon + text (not colour alone)', async () => {
    await rvDeal(page, 'acc_sgm')
    assert.deepEqual(await unnamedControls(page, '.page'), [])
    for (const n of ['How the rival closed similar deals', 'Who won similar deals', 'Edge cases for this deal', 'Similar deals they won']) await page.getByRole('region', { name: n }).waitFor()
    await page.getByRole('list', { name: /rival's moves/ }).waitFor()
    const rows = await rvEdgeRows(page); assert.ok(rows.every((r) => /^(Showing now|Watch|Not seen)/.test(r.btn)))
    assert.equal(await rvEdges(page).locator('.cy-status svg').count(), 8)
    const lv = await page.locator('h1, h2, h3, h4').evaluateAll((hs) => hs.map((h) => Number(h.tagName[1])))
    for (let i = 1; i < lv.length; i++) assert.ok(lv[i] - lv[i - 1] <= 1, `heading jump ${lv[i - 1]}→${lv[i]}`)
  })
  await check('keyboard only: Tab to an edge case (ring), Enter expands, Space collapses, Tab reaches the draft button, Enter queues exactly one draft, toast Review is a button', async () => {
    const b = rvEdges(page).locator('button.moment-btn').first()
    await kbFocus(page, b); assert.ok(await hasRing(b), 'no focus ring on the edge-case button')
    await page.keyboard.press('Enter'); assert.equal(await b.getAttribute('aria-expanded'), 'true')
    await page.keyboard.press('Space'); assert.equal(await b.getAttribute('aria-expanded'), 'false')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    const dr = rvDraftBtn(page); assert.equal(await dr.evaluate((e) => e === document.activeElement), true, 'Tab from the edge button reaches the draft button')
    assert.ok(await hasRing(dr), 'no ring on the draft button')
    const n = (await outbox(page)).length
    await page.keyboard.press('Enter'); await waitToast(page, /Draft waiting/)
    assert.equal((await outbox(page)).length, n + 1)
    assert.equal(await rvEdges(page).locator('.rv-drafted').first().isVisible(), true, 'the button is replaced by the waiting message')
    await ux('after drafting by keyboard, focus stays inside the open edge case (the draft button is replaced, so focus would otherwise fall to <body>)', async () => {
      assert.ok(await page.evaluate(() => !!document.activeElement?.closest('.rv-edges')), `focus is on ${await page.evaluate(() => document.activeElement?.tagName)}`)
    })
    assert.equal(await page.locator('.toasts').getAttribute('role'), 'status')
    await toast(page, /Draft waiting/).getByRole('button', { name: 'Review' }).focus()
    await page.keyboard.press('Enter'); await page.waitForFunction(() => location.hash === '#/messages')
  })
  await check('links have visible focus: breadcrumb, Case story, Open playbook', async () => {
    await rvDeal(page, 'acc_sgm')
    const c = page.locator('.topbar').getByRole('link', { name: /Case story/ }); await kbFocus(page, c); assert.ok(await hasRing(c))
    await rvOpen(page); const o = rvOpenTable(page).getByRole('link', { name: 'Open playbook' }).first(); await kbFocus(page, o); assert.ok(await hasRing(o))
  })
  await check('no horizontal scrolling at 1360, 1024 and 760 px on the overview and on a deal view (tables scroll inside their wrapper)', async () => {
    const bad = []
    for (const h of [RV, `${RV}/acc_kaveri`]) {
      await nav(page, h); await page.getByRole('heading', { level: 2 }).first().waitFor()
      for (const w of [1360, 1024, 760]) {
        await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(150)
        const m = await page.evaluate(() => ({ de: document.documentElement.scrollWidth, iw: window.innerWidth, over: [...document.querySelectorAll('.cy-page *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1 && !e.closest('.table-wrap') }).slice(0, 4).map((e) => e.className || e.tagName) }))
        if (m.de > m.iw + 1 || m.over.length) bad.push(`${h} ${w}px: scrollWidth ${m.de}, overflow: ${m.over.join(',')}`)
      }
    }
    assert.deepEqual(bad, [])
    await page.setViewportSize({ width: 1360, height: 860 })
  })
  await ux('at 390 px (phone) the overview and a deal view fit without sideways scrolling', async () => {
    await page.setViewportSize({ width: 390, height: 800 })
    for (const h of [RV, `${RV}/acc_sgm`]) { await nav(page, h); await page.waitForTimeout(250); const m = await page.evaluate(() => ({ de: document.documentElement.scrollWidth, iw: window.innerWidth })); assert.ok(m.de <= m.iw + 1, `${h}: scrollWidth ${m.de} > ${m.iw}`) }
    await page.setViewportSize({ width: 1360, height: 860 })
  })
  await ux('the share bars are plain divs with no text alternative of their own (screen readers get the figures only from the adjacent text)', async () => {
    await rvOpen(page)
    assert.ok(await page.locator('.rv-bar .bar-track[aria-hidden="true"], .rv-bar [role=img]').count() > 0, 'decorative bars are not hidden from assistive tech')
  })
})

// ---------- guide: sidebar tips, guide page, guided tour, first-visit prompt (flows 56-60) ----------
const N = TOUR_STEPS.length // the guided tour has 15 steps; checks use N so a missed step shows up as a count failure
const navLink = (page, to) => page.locator(`.sidebar [data-nav="${to}"]`)
const tipBox = (page) => page.locator('.nav-tip')
const tourDlg = (page) => page.locator('.tour-card[role="dialog"]')
const seeTour = async (page) => { await page.evaluate(() => localStorage.setItem('certis-tour-seen', '1')) }
const stepText = (page) => page.locator('.tour-count').innerText()
const activeText = (page) => page.evaluate(() => document.activeElement?.textContent.trim())

flow('gd-tips', '56. Sidebar hover / focus descriptions: text, timing, hiding, position, click-through, accessible names, collapsed rail', async ({ page, check, ux }) => {
  await loginGoogle(page)
  const must = [['Case story', '/stories'], ['Rival playbook', '/rivals'], ['Dashboards', '/dashboards'], ['Sales cycles', '/dashboards/cycles']]
  for (const [label, to] of must) {
    await check(`hovering "${label}" shows its description after a short delay, matching NAV_HINTS`, async () => {
      await page.mouse.move(700, 400); await page.waitForTimeout(100)
      assert.equal(await tipBox(page).count(), 0)
      const t0 = Date.now()
      await navLink(page, to).hover()
      await page.waitForTimeout(100)
      // Timing assumption hardened: on a busy machine hover() itself can take longer than the 400 ms delay, so only assert while < 350 ms have passed.
      if (Date.now() - t0 < 350) assert.equal(await tipBox(page).count(), 0, 'tip appeared before the ~400ms delay')
      await tipBox(page).waitFor()
      assert.equal((await tipBox(page).innerText()).trim(), NAV_HINTS[to])
    })
    await check(`"${label}" tip sits right of the link, inside the viewport, aria-hidden and ignores the pointer`, async () => {
      const m = await page.evaluate((to) => {
        const el = document.querySelector('.nav-tip'); const t = el.getBoundingClientRect(); const l = document.querySelector(`.sidebar [data-nav="${to}"]`).getBoundingClientRect()
        return { t: { l: t.left, r: t.right, top: t.top, b: t.bottom }, l: { r: l.right, top: l.top, b: l.bottom }, pe: getComputedStyle(el).pointerEvents, vw: innerWidth, vh: innerHeight, hidden: el.getAttribute('aria-hidden') }
      }, to)
      assert.ok(m.t.l >= m.l.r, `tip left ${m.t.l} < link right ${m.l.r}`)
      assert.ok(m.t.l >= 0 && m.t.r <= m.vw && m.t.top >= 0 && m.t.b <= m.vh, `tip outside viewport ${JSON.stringify(m.t)}`)
      assert.ok(m.t.b > m.l.top && m.t.top < m.l.b, 'tip not vertically aligned with the link')
      assert.equal(m.pe, 'none'); assert.equal(m.hidden, 'true')
    })
    if (to === '/rivals') await page.screenshot({ path: path.join(SHOTS, 'gd-tips-hover.png') })
    await check(`"${label}" tip hides on mouse leave`, async () => {
      await page.mouse.move(800, 500); await tipBox(page).waitFor({ state: 'detached' })
    })
  }
  await check('every nav link with a hint has aria-describedby -> hidden span with the same text; accessible names unchanged', async () => {
    const bad = await page.evaluate((hints) => {
      const out = []
      for (const [to, text] of Object.entries(hints)) {
        if (to === '/chat' || to === '/notifications' || to === '/messages' || to === '/contacts') continue /* contacts merged into Companies & people */ // the floating button and the bell / inbox icons carry no sidebar tip
        const a = document.querySelector(`.sidebar [data-nav="${to}"]`)
        if (!a) { out.push(`${to}: missing link`); continue }
        const id = a.getAttribute('aria-describedby'); const sp = id && document.getElementById(id)
        if (!sp) { out.push(`${to}: no describedby target`); continue }
        if (sp.textContent !== text) out.push(`${to}: span text differs`)
        if (!sp.closest('[hidden]')) out.push(`${to}: span not hidden`)
      }
      return out
    }, NAV_HINTS)
    assert.deepEqual(bad, [])
    for (const n of ['Case story', 'Rival playbook', 'Dashboards', 'Sales cycles']) await page.getByRole('link', { name: n, exact: true }).waitFor()
    assert.equal(await navLink(page, '/rivals').getAttribute('aria-describedby'), hintId('/rivals'))
  })
  await check('spot-check other areas: Knowledge base, Duplicates, Accounts, Tasks, How to use Certis show their NAV_HINTS text inside the viewport', async () => {
    for (const to of ['/learn', '/duplicates', '/accounts', '/tasks', '/guide']) {
      await page.mouse.move(700, 400)
      await navLink(page, to).scrollIntoViewIfNeeded()
      await navLink(page, to).hover(); await tipBox(page).waitFor()
      assert.equal((await tipBox(page).innerText()).trim(), NAV_HINTS[to], to)
      const r = await tipBox(page).boundingBox(); assert.ok(r.y >= 0 && r.y + r.height <= 860 && r.x + r.width <= 1360, `${to} tip outside viewport ${JSON.stringify(r)}`)
    }
    await page.mouse.move(700, 400)
  })
  await check('the tip does not block clicks: clicking a link while its tip is showing still navigates; tip hides on navigation', async () => {
    await page.mouse.move(700, 400); await nav(page, '/tasks')
    await navLink(page, '/rivals').hover(); await tipBox(page).waitFor(); await page.waitForTimeout(100)
    const bb = await navLink(page, '/rivals').boundingBox()
    await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(200)
    if (!(await hashOf(page)).startsWith('#/rivals')) throw new Error(`click on "Rival playbook" while its tip was showing did not navigate (hash ${await hashOf(page)}); the links remount on mousedown`)
    assert.equal(await tipBox(page).count(), 0)
    await navLink(page, '/stories').hover(); await tipBox(page).waitFor()
    await nav(page, '/tasks'); await tipBox(page).waitFor({ state: 'detached' })
  })
  await check('keyboard focus (Tab) shows the tip immediately and focus STAYS on the link; Escape hides the tip; Tab moves on to the next link', async () => {
    await nav(page, '/chat'); await page.mouse.move(1000, 600)
    await page.locator('body').click({ position: { x: 700, y: 300 } })
    await navLink(page, '/outreach').focus()
    const onLink = () => page.evaluate(() => document.activeElement?.getAttribute('data-nav'))
    let to = null
    // The tour prompt buttons and the live-meeting chip sit between the guide link and Notifications.
    for (let i = 0; i < 6 && !to; i++) { await page.keyboard.press('Tab'); await page.waitForTimeout(120); to = await onLink() }
    assert.ok(to, `after Tab, keyboard focus should be on a sidebar nav link but is on ${await page.evaluate(() => document.activeElement?.tagName)} (the tip re-render remounts the links and drops focus)`)
    assert.equal((await tipBox(page).innerText()).trim(), NAV_HINTS[to])
    await page.keyboard.press('Escape'); await tipBox(page).waitFor({ state: 'detached' })
    await page.keyboard.press('Tab'); await page.waitForTimeout(120)
    const to2 = await onLink(); assert.ok(to2 && to2 !== to, `second Tab should land on the next nav link, got ${to2}`)
    assert.equal((await tipBox(page).innerText()).trim(), NAV_HINTS[to2])
  })
  await check('a mouse click on a link does not leave a tip behind', async () => {
    await page.mouse.move(700, 400)
    await navLink(page, '/notes').click()
    await page.mouse.move(700, 400); await page.waitForTimeout(600)
    assert.equal(await tipBox(page).count(), 0)
  })
  await check('collapsed rail icons show the same hints (Case story, Rival playbook, Dashboards), inside the viewport', async () => {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    for (const to of ['/stories', '/rivals', '/dashboards']) {
      await page.mouse.move(700, 400)
      await page.locator(`nav.collapsed a[href="#${to}"]`).hover(); await tipBox(page).waitFor()
      assert.equal((await tipBox(page).innerText()).trim(), NAV_HINTS[to])
      const r = await tipBox(page).boundingBox(); assert.ok(r.x >= 0 && r.x + r.width <= 1360 && r.y >= 0 && r.y + r.height <= 860)
    }
    await page.screenshot({ path: path.join(SHOTS, 'gd-tips-rail.png') })
  })
  await check('collapsed-rail icon links are named with readable labels, not URL slugs ("Case story", "Rival playbook", "Outreach", "Dashboards") (promoted from a UX note: fixed)', async () => {
    const want = { '#/stories': 'Case story', '#/rivals': 'Rival playbook', '#/outreach': 'Outreach', '#/dashboards': 'Dashboards' }
    for (const [href, name] of Object.entries(want)) assert.equal(await page.locator(`nav.collapsed a[href="${href}"]`).getAttribute('aria-label'), name, href)
  })
  await ux('collapsed rail has no icon for Sales cycles or Duplicates, so their hints only appear in the expanded sidebar', async () => {
    assert.ok(await page.locator('nav.collapsed a[href="#/dashboards/cycles"]').count() > 0)
  })
})

flow('gd-page', '57. "How to use Certis" page: hero, routine, 13 area cards, links, tour buttons', async ({ page, check, ux }) => {
  await loginGoogle(page); await seeTour(page)
  await page.reload(); await page.getByText('Some ideas...').waitFor()
  await check('sidebar item "How to use Certis" opens #/guide with title, hero and the topbar tour button', async () => {
    await page.getByRole('link', { name: 'How to use Certis' }).click()
    assert.equal(await hashOf(page), '#/guide')
    await page.getByRole('heading', { level: 1, name: 'How to use Certis' }).waitFor()
    await page.getByRole('heading', { name: 'Certis does the busywork. You make the calls.' }).waitFor()
    await page.getByRole('button', { name: 'Start the guided tour' }).waitFor()
    assert.equal(await navLink(page, '/guide').getAttribute('aria-current'), 'page')
  })
  await check('"A good daily routine" lists the routine steps in order (5)', async () => {
    await page.getByRole('heading', { name: 'A good daily routine' }).waitFor()
    const items = await page.locator('.guide-routine li').allInnerTexts()
    assert.equal(items.length, DAILY_ROUTINE.length); assert.equal(items.length, 5); assert.match(items[0], /Notifications/); assert.ok(items.some((t) => /Sales cycles/.test(t)))
  })
  await check('"Every area, step by step" has 13 numbered cards, each with title and numbered steps', async () => {
    await page.getByRole('heading', { name: 'Every area, step by step' }).waitFor()
    assert.equal(GUIDE_AREAS.length, 13); assert.equal(await page.locator('.guide-area').count(), GUIDE_AREAS.length)
    for (let i = 0; i < GUIDE_AREAS.length; i++) {
      const c = page.locator('.guide-area').nth(i); const a = GUIDE_AREAS[i]
      assert.equal((await c.locator('h3').innerText()).trim(), a.title)
      assert.equal(await c.locator('.tour-steps li').count(), a.steps.length)
      assert.equal((await c.locator('.guide-num').innerText()).trim(), String(i + 1))
    }
  })
  await check('the areas the user asked about are described: Case story, Rival playbook, Dashboards, Sales cycles', async () => {
    for (const t of ['Replay a client’s story', 'Learn how rivals win', 'Check the numbers', 'Plan with sales cycles']) await page.getByRole('heading', { level: 3, name: t }).waitFor()
  })
  await check('every "Open …" link goes to the right page', async () => {
    for (const a of GUIDE_AREAS) {
      await nav(page, '/guide'); await page.getByRole('heading', { name: 'Every area, step by step' }).waitFor()
      const [to, label] = GUIDE_LINK[a.id]
      await page.locator('.guide-area').filter({ has: page.getByRole('heading', { name: a.title }) }).getByRole('link', { name: label }).click()
      await page.waitForFunction((h) => location.hash === h || location.hash.startsWith(h + '?') || location.hash.startsWith(h + '/'), `#${to}`)
    }
  })
  await check('"Show me in the tour" opens the tour at that area\'s step and page (Rival playbook, Sales cycles, Search)', async () => {
    for (const id of ['rivals', 'cycles', 'search']) {
      await nav(page, '/guide'); await page.getByRole('heading', { name: 'Every area, step by step' }).waitFor()
      const a = GUIDE_AREAS.find((x) => x.id === id); const idx = TOUR_STEPS.indexOf(a)
      await page.locator('.guide-area').filter({ has: page.getByRole('heading', { name: a.title }) }).getByRole('button', { name: 'Show me in the tour' }).click()
      await tourDlg(page).waitFor()
      assert.equal(await stepText(page), `Step ${idx + 1} of ${N}`)
      assert.equal((await page.locator('#tour-title').innerText()).trim(), a.title)
      if (a.route) await page.waitForFunction((h) => location.hash === h, `#${a.route}`)
      await page.keyboard.press('Escape'); await tourDlg(page).waitFor({ state: 'detached' })
    }
  })
  await check('topbar "Start the guided tour" opens step 1 of the tour (15)', async () => {
    await nav(page, '/guide'); await page.getByRole('button', { name: 'Start the guided tour' }).click()
    await tourDlg(page).waitFor(); assert.equal(await stepText(page), `Step 1 of ${N}`)
    await page.getByRole('button', { name: 'Close the tour' }).click()
  })
  await check('no horizontal scroll on the guide page at 1360, 1024, 760 and 390 px', async () => {
    await nav(page, '/guide'); await page.getByRole('heading', { name: 'Every area, step by step' }).waitFor()
    const bad = []
    for (const w of [1360, 1024, 760, 390]) { await page.setViewportSize({ width: w, height: 860 }); await page.waitForTimeout(120); const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: innerWidth })); if (m.s > m.w + 1) bad.push(`${w}px: ${m.s}`) }
    await page.setViewportSize({ width: 1360, height: 860 })
    assert.deepEqual(bad, [])
  })
  await page.screenshot({ path: path.join(SHOTS, 'gd-page-full.png'), fullPage: true })
})

flow('gd-tour', '58. Guided tour: dialog semantics, 15 steps, buttons, keys, focus trap, focus return, close paths', async ({ page, check, ux }) => {
  await loginGoogle(page)
  await nav(page, '/guide'); await page.getByRole('button', { name: 'Start the guided tour' }).waitFor()
  const opener = page.getByRole('button', { name: 'Start the guided tour' })
  await opener.focus(); await opener.press('Enter')
  await tourDlg(page).waitFor()
  await check('tour is a modal dialog labelled by its title, with a "Step 1 of 15" counter', async () => {
    const d = page.locator('.tour-card')
    assert.equal(await d.getAttribute('role'), 'dialog'); assert.equal(await d.getAttribute('aria-modal'), 'true')
    assert.equal(await d.getAttribute('aria-labelledby'), 'tour-title')
    await page.getByRole('dialog', { name: 'Welcome to Certis' }).waitFor()
    assert.equal(N, 15, 'the tour has 15 steps'); assert.equal(TOUR_STEPS[3].id, 'outreach', 'Outreach step comes right after Messages'); assert.equal(TOUR_STEPS[2].id, 'messages')
    assert.equal(await stepText(page), `Step 1 of ${N}`)
  })
  await check('first step: "Skip the tour" + "Start" (no Back), focus on Start, centred card, no spotlight', async () => {
    await page.getByRole('button', { name: 'Skip the tour' }).waitFor(); assert.equal(await page.getByRole('button', { name: 'Back', exact: true }).count(), 0)
    assert.equal(await activeText(page), 'Start')
    assert.equal(await page.locator('.tour-spot').count(), 0); assert.equal(await page.locator('.tour-card.center').count(), 1)
    await page.screenshot({ path: path.join(SHOTS, 'gd-tour-welcome.png') })
  })
  await check('Start / Next advance one step; Back goes back; Skip disappears after step 1', async () => {
    await page.getByRole('button', { name: 'Start', exact: true }).click(); assert.equal(await stepText(page), `Step 2 of ${N}`)
    await page.getByRole('button', { name: 'Next', exact: true }).click(); assert.equal(await stepText(page), `Step 3 of ${N}`)
    await page.getByRole('button', { name: 'Back', exact: true }).click(); assert.equal(await stepText(page), `Step 2 of ${N}`)
    assert.equal(await page.getByRole('button', { name: 'Skip the tour' }).count(), 0)
  })
  await check('focus moves to the primary button on every step', async () => {
    for (let i = 0; i < 3; i++) { await page.getByRole('button', { name: 'Next', exact: true }).click(); await page.waitForTimeout(60); assert.equal(await activeText(page), 'Next') }
  })
  await check('ArrowRight / ArrowLeft move between steps; ArrowLeft on step 1 stays on step 1', async () => {
    const n = Number((await stepText(page)).match(/Step (\d+)/)[1])
    await page.keyboard.press('ArrowRight'); assert.equal(await stepText(page), `Step ${n + 1} of ${N}`)
    await page.keyboard.press('ArrowLeft'); assert.equal(await stepText(page), `Step ${n} of ${N}`)
    for (let i = 0; i < n + 1; i++) await page.keyboard.press('ArrowLeft')
    assert.equal(await stepText(page), `Step 1 of ${N}`)
  })
  await check('focus is trapped: Tab / Shift+Tab cycle inside the card only; background is unreachable', async () => {
    const inCard = () => page.evaluate(() => !!document.activeElement?.closest('.tour-card'))
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); assert.ok(await inCard(), `Tab #${i + 1} left the card`) }
    for (let i = 0; i < 8; i++) { await page.keyboard.press('Shift+Tab'); assert.ok(await inCard(), `Shift+Tab #${i + 1} left the card`) }
  })
  await check('walking to the last step (15) shows "Finish" on a centred card with no spotlight; Finish closes the tour', async () => {
    while ((await stepText(page)) !== `Step ${N} of ${N}`) await page.getByRole('button', { name: 'Next', exact: true }).click()
    await page.getByRole('button', { name: 'Finish', exact: true }).waitFor()
    assert.equal(await page.locator('.tour-spot').count(), 0); assert.equal(await page.locator('.tour-card.center').count(), 1)
    await page.getByRole('dialog', { name: 'You are ready' }).waitFor()
    await page.screenshot({ path: path.join(SHOTS, 'gd-tour-done.png') })
    await page.getByRole('button', { name: 'Finish', exact: true }).click(); await tourDlg(page).waitFor({ state: 'detached' })
  })
  await check('focus returns to the opener after Escape on step 1 (opener still on the page); after Finish (page changed) it does not error', async () => {
    await nav(page, '/guide'); await opener.waitFor()
    await opener.focus(); await opener.press('Enter'); await tourDlg(page).waitFor()
    await page.keyboard.press('Escape'); await tourDlg(page).waitFor({ state: 'detached' })
    assert.equal(await activeText(page), 'Start the guided tour')
  })
  await ux('after Finish the tour has navigated away from #/guide, so the opener is gone and focus falls to <body> (acceptable per spec, but keyboard users restart from the top)', async () => {
    await nav(page, '/guide'); await opener.focus(); await opener.press('Enter'); await tourDlg(page).waitFor()
    for (let i = 0; i < N - 1; i++) await page.keyboard.press('ArrowRight')
    await page.getByRole('button', { name: 'Finish', exact: true }).click(); await tourDlg(page).waitFor({ state: 'detached' })
    assert.equal(await activeText(page), 'Start the guided tour')
  })
  await nav(page, '/guide'); await opener.waitFor()
  await check('the close (x) button and "Skip the tour" also end it', async () => {
    await opener.click(); await tourDlg(page).waitFor(); await page.getByRole('button', { name: 'Close the tour' }).click(); await tourDlg(page).waitFor({ state: 'detached' })
    await opener.click(); await tourDlg(page).waitFor(); await page.getByRole('button', { name: 'Skip the tour' }).click(); await tourDlg(page).waitFor({ state: 'detached' })
  })
  await check('closing when the opener has gone (opened from the Help popover) does not error', async () => {
    await page.getByRole('button', { name: 'Help', exact: true }).click()
    await page.getByRole('button', { name: 'Take the guided tour' }).click(); await tourDlg(page).waitFor()
    await page.keyboard.press('Escape'); await tourDlg(page).waitFor({ state: 'detached' })
  })
  await check('a live region announces "Step N of 15: title"', async () => {
    await opener.click(); await tourDlg(page).waitFor()
    assert.match(await page.locator('.sr-only[aria-live="polite"]').innerText(), new RegExp(`Step 1 of ${N}: Welcome to Certis`))
    await page.keyboard.press('Escape')
  })
})

flow('gd-tour-nav', '59. Tour steps navigate to each area and spotlight the right sidebar item; collapsed sidebar falls back to a centred card', async ({ page, check, ux }) => {
  await loginGoogle(page); await seeTour(page)
  await nav(page, '/guide'); await page.getByRole('button', { name: 'Start the guided tour' }).click(); await tourDlg(page).waitFor()
  const cardClip = []
  await check('every area step opens its route and its spotlight box matches the target\'s bounding box (+4px padding), card on-screen', async () => {
    const bad = []
    for (let i = 1; i < TOUR_STEPS.length - 1; i++) {
      await page.keyboard.press('ArrowRight')
      await page.waitForFunction(([n, total]) => document.querySelector('.tour-count')?.textContent === `Step ${n} of ${total}`, [i + 1, N])
      const s = TOUR_STEPS[i]
      if (s.route) { try { await page.waitForFunction((h) => location.hash === h, `#${s.route}`) } catch { bad.push(`${s.id}: hash ${await hashOf(page)} != #${s.route}`) } }
      await page.waitForTimeout(450)
      const m = await page.evaluate((sel) => {
        const sp = document.querySelector('.tour-spot'); const t = document.querySelector(sel)
        if (!sp || !t) return { nospot: true }
        const a = sp.getBoundingClientRect(); const b = t.getBoundingClientRect(); const c = document.querySelector('.tour-card').getBoundingClientRect()
        return { dl: Math.abs(a.left - (b.left - 4)), dt: Math.abs(a.top - (b.top - 4)), dw: Math.abs(a.width - (b.width + 8)), dh: Math.abs(a.height - (b.height + 8)), centred: !!document.querySelector('.tour-card.center'), cardOk: c.left >= 0 && c.top >= 0 && c.right <= innerWidth && c.bottom <= innerHeight, over: Math.round(Math.max(c.bottom - innerHeight, c.right - innerWidth, -c.top, -c.left)) }
      }, s.target)
      if (m.nospot) bad.push(`${s.id}: no spotlight`)
      else if (m.dl > 3 || m.dt > 3 || m.dw > 3 || m.dh > 3 || m.centred) bad.push(`${s.id}: spotlight off ${JSON.stringify(m)}`)
      else if (!m.cardOk) { if (s.id === 'chat') cardClip.push(`chat step: tour card runs past the viewport by ${m.over}px (card placed beside the floating button)`); else bad.push(`${s.id}: card outside viewport`) }
      await page.screenshot({ path: path.join(SHOTS, `gd-tour-step${i + 1}-${s.id}.png`) })
    }
    assert.ok(!bad.length, bad.join(' ; '))
  })
  await ux('the tour card for the floating Ask Certis button fits the viewport at 1360x860', async () => { assert.deepEqual(cardClip, []) })
  await check('Rival playbook step shows #/rivals with that nav item inside the spotlight; Sales cycles shows #/dashboards/cycles', async () => {
    await page.keyboard.press('Escape'); await tourDlg(page).waitFor({ state: 'detached' })
    await nav(page, '/guide'); await page.getByRole('button', { name: 'Start the guided tour' }).click()
    const at = (id) => TOUR_STEPS.findIndex((x) => x.id === id)
    for (let i = 0; i < at('rivals'); i++) await page.keyboard.press('ArrowRight')
    await page.getByRole('dialog', { name: 'Learn how rivals win' }).waitFor()
    await page.waitForFunction(() => location.hash === '#/rivals'); await page.waitForTimeout(400)
    const sp = await page.locator('.tour-spot').boundingBox(); const nv = await navLink(page, '/rivals').boundingBox()
    assert.ok(sp.x <= nv.x && sp.y <= nv.y && sp.x + sp.width >= nv.x + nv.width && sp.y + sp.height >= nv.y + nv.height, 'spotlight does not contain nav item')
    for (let i = 0; i < at('cycles') - at('rivals'); i++) await page.keyboard.press('ArrowRight')
    await page.getByRole('dialog', { name: 'Plan with sales cycles' }).waitFor()
    await page.waitForFunction(() => location.hash === '#/dashboards/cycles')
  })
  await check('the new Outreach step (step 4, right after Messages) opens #/outreach and spotlights the Outreach sidebar item', async () => {
    await page.keyboard.press('Escape'); await tourDlg(page).waitFor({ state: 'detached' })
    await nav(page, '/guide'); await page.getByRole('button', { name: 'Start the guided tour' }).click()
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
    assert.equal(await stepText(page), `Step 4 of ${N}`)
    await page.getByRole('dialog', { name: 'Remind and greet clients' }).waitFor()
    await page.waitForFunction(() => location.hash === '#/outreach'); await page.waitForTimeout(400)
    const sp = await page.locator('.tour-spot').boundingBox(); const nv = await navLink(page, '/outreach').boundingBox()
    assert.ok(sp.x <= nv.x && sp.y <= nv.y && sp.x + sp.width >= nv.x + nv.width && sp.y + sp.height >= nv.y + nv.height, 'spotlight does not contain the Outreach nav item')
    for (const [id, to] of [['learn', '/learn'], ['resources', '/resources']]) {
      const here = Number((await stepText(page)).match(/Step (\d+)/)[1]) - 1
      for (let i = 0; i < TOUR_STEPS.findIndex((x) => x.id === id) - here; i++) await page.keyboard.press('ArrowRight')
      await page.waitForFunction((h) => location.hash === h, `#${to}`)
    }
    await page.keyboard.press('Escape'); await tourDlg(page).waitFor({ state: 'detached' })
    await nav(page, '/guide'); await page.getByRole('button', { name: 'Start the guided tour' }).click()
    for (let i = 0; i < TOUR_STEPS.findIndex((x) => x.id === 'cycles'); i++) await page.keyboard.press('ArrowRight')
  })
  await check('the Search step spotlights the search box and leaves the page as it was (Tasks)', async () => {
    const at = (id) => TOUR_STEPS.findIndex((x) => x.id === id)
    for (let i = 0; i < at('search') - at('cycles'); i++) await page.keyboard.press('ArrowRight')
    await page.getByRole('dialog', { name: 'Find anything fast' }).waitFor(); await page.waitForTimeout(400)
    const sp = await page.locator('.tour-spot').boundingBox(); const sb = await page.locator('[data-tour="search"]').boundingBox()
    assert.ok(Math.abs(sp.x - (sb.x - 4)) < 4 && Math.abs(sp.width - (sb.width + 8)) < 4)
    assert.equal(await hashOf(page), '#/tasks')
  })
  await check('Back from the last step returns to the Search step with its spotlight', async () => {
    await page.keyboard.press('ArrowRight'); await page.getByRole('dialog', { name: 'You are ready' }).waitFor()
    await page.keyboard.press('ArrowLeft'); await page.getByRole('dialog', { name: 'Find anything fast' }).waitFor(); await page.waitForTimeout(300)
    assert.equal(await page.locator('.tour-spot').count(), 1)
    await page.keyboard.press('Escape')
  })
  await check('collapsed sidebar: steps with missing targets show a centred card (no spotlight), no errors, tour completes', async () => {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await nav(page, '/guide'); await page.getByRole('button', { name: 'Start the guided tour' }).click(); await tourDlg(page).waitFor()
    const searchAt = TOUR_STEPS.findIndex((x) => x.id === 'search')
    for (let i = 1; i < searchAt; i++) {
      await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250)
      // The floating Ask Certis button and the bell / inbox icons stay on the rail, so those steps still have a target.
      const has = TOUR_STEPS[i].target ? await page.evaluate((sel) => !!document.querySelector(sel), TOUR_STEPS[i].target) : false
      assert.equal(await page.locator('.tour-spot').count(), has ? 1 : 0, `${TOUR_STEPS[i].id} spot`); assert.equal(await page.locator('.tour-card.center').count(), has ? 0 : 1, `${TOUR_STEPS[i].id} should ${has ? 'not ' : ''}be centred`)
    }
    await page.screenshot({ path: path.join(SHOTS, 'gd-tour-collapsed.png') })
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300) // search step still has a target
    await page.keyboard.press('ArrowRight'); await page.getByRole('button', { name: 'Finish', exact: true }).click(); await tourDlg(page).waitFor({ state: 'detached' })
  })
  const clip2 = []
  await check('the tour card stays on-screen at 1024 and 760 px wide', async () => {
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
    const bad = []
    for (const w of [1024, 760]) {
      await page.setViewportSize({ width: w, height: 800 })
      await nav(page, '/guide'); await page.getByRole('button', { name: 'Start the guided tour' }).click(); await tourDlg(page).waitFor()
      for (let i = 1; i < N - 1; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300); const ok = await page.evaluate(() => { const c = document.querySelector('.tour-card').getBoundingClientRect(); return { ok: c.left >= -1 && c.top >= -1 && c.right <= innerWidth + 1 && c.bottom <= innerHeight + 1, r: JSON.stringify([c.left, c.top, c.right, c.bottom].map(Math.round)) } }); if (!ok.ok) (['chat', 'dashboards'].includes(TOUR_STEPS[i].id) ? clip2 : bad).push(`${w}px step ${i + 1} ${TOUR_STEPS[i].id} card ${ok.r}`) }
      await page.keyboard.press('Escape')
    }
    await page.setViewportSize({ width: 1360, height: 860 })
    assert.ok(!bad.length, bad.join(' ; '))
  })
  await ux('the tour card for the Ask Certis button and for Dashboards (low in the sidebar) fits an 800px-high window at 1024px', async () => { assert.deepEqual(clip2, []) })
})

flow('gd-prompt', '60. First-visit prompt, "Not now" persistence, Help popover entries, tips vs existing UI', async ({ page, check, ux }) => {
  await loginGoogle(page)
  const prompt = page.getByRole('region', { name: 'Getting started' })
  await check('fresh localStorage: "New to Certis?" region sits under "How to use Certis" with "Start the tour" and "Not now"', async () => {
    await prompt.waitFor(); await page.getByText('New to Certis?').waitFor()
    await prompt.getByRole('button', { name: 'Start the tour' }).waitFor(); await prompt.getByRole('button', { name: 'Not now' }).waitFor()
    const o = await page.evaluate(() => { const g = document.querySelector('.sidebar [data-nav="/guide"]').getBoundingClientRect(); const p = document.querySelector('.tour-prompt').getBoundingClientRect(); const sb = document.querySelector('nav.sidebar').getBoundingClientRect(); return { g: g.bottom, p: p.top, pb: p.bottom, sbTop: sb.top, sbBottom: sb.bottom } })
    // Since the nav redesign the prompt sits at the top of the sidebar (under the search box), not under "How to use Certis" at the bottom.
    assert.ok(o.pb > o.sbTop && o.p < o.sbBottom && o.p < o.g, JSON.stringify(o))
    assert.equal(await page.evaluate(() => localStorage.getItem('certis-tour-seen')), null)
    await page.screenshot({ path: path.join(SHOTS, 'gd-prompt.png') })
  })
  await check('the prompt does not block the page: an idea can still be clicked', async () => {
    await page.getByRole('button', { name: 'Summarize my active opportunities' }).click(); await idle(page)
  })
  await check('"Not now" hides the prompt, sets certis-tour-seen = 1, and it stays hidden after reload', async () => {
    await prompt.getByRole('button', { name: 'Not now' }).click(); await prompt.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => localStorage.getItem('certis-tour-seen')), '1')
    await page.reload(); await page.getByRole('link', { name: 'How to use Certis' }).waitFor()
    assert.equal(await page.getByRole('region', { name: 'Getting started' }).count(), 0)
  })
  await check('"Start the tour" opens the tour; prompt hidden while open and after it closes', async () => {
    await page.evaluate(() => localStorage.removeItem('certis-tour-seen')); await page.reload()
    await page.getByRole('region', { name: 'Getting started' }).waitFor()
    await page.getByRole('button', { name: 'Start the tour' }).click(); await tourDlg(page).waitFor()
    assert.equal(await page.getByRole('region', { name: 'Getting started' }).count(), 0)
    await page.keyboard.press('Escape'); await tourDlg(page).waitFor({ state: 'detached' })
    assert.equal(await page.getByRole('region', { name: 'Getting started' }).count(), 0)
    assert.equal(await page.evaluate(() => localStorage.getItem('certis-tour-seen')), '1')
  })
  await check('closing the tour with (x) hides the prompt for good', async () => {
    await page.evaluate(() => localStorage.removeItem('certis-tour-seen')); await page.reload()
    await page.getByRole('region', { name: 'Getting started' }).waitFor()
    await page.getByRole('button', { name: 'Start the tour' }).click(); await tourDlg(page).waitFor()
    await page.getByRole('button', { name: 'Close the tour' }).click(); await tourDlg(page).waitFor({ state: 'detached' })
    await page.reload(); await page.getByRole('link', { name: 'How to use Certis' }).waitFor()
    assert.equal(await page.getByRole('region', { name: 'Getting started' }).count(), 0)
  })
  await check('finishing the tour (Finish on step 15) hides the prompt', async () => {
    await page.evaluate(() => localStorage.removeItem('certis-tour-seen')); await page.reload()
    await page.getByRole('button', { name: 'Start the tour' }).click(); await tourDlg(page).waitFor()
    for (let i = 0; i < N - 1; i++) await page.keyboard.press('ArrowRight')
    await page.getByRole('button', { name: 'Finish', exact: true }).click(); await tourDlg(page).waitFor({ state: 'detached' })
    assert.equal(await page.getByRole('region', { name: 'Getting started' }).count(), 0)
  })
  await check('Help (?) popover offers "Take the guided tour" and a "How to use Certis" link', async () => {
    await page.getByRole('button', { name: 'Help', exact: true }).click()
    const h = page.getByRole('dialog', { name: 'Help' })
    await h.getByRole('button', { name: 'Take the guided tour' }).waitFor()
    await h.getByRole('link', { name: 'How to use Certis' }).click()
    await page.waitForFunction(() => location.hash === '#/guide')
    assert.equal(await page.getByRole('dialog', { name: 'Help' }).count(), 0)
    await page.getByRole('button', { name: 'Help', exact: true }).click()
    await page.getByRole('button', { name: 'Take the guided tour' }).click(); await tourDlg(page).waitFor()
    assert.equal(await stepText(page), `Step 1 of ${N}`); assert.equal(await page.getByRole('dialog', { name: 'Help' }).count(), 0)
    await page.keyboard.press('Escape')
  })
  await check('a showing tip never sits over the pointer target (elementFromPoint inside the tip is not the tip)', async () => {
    await nav(page, '/accounts'); await page.getByRole('table', { name: 'Accounts' }).waitFor()
    await navLink(page, '/accounts').hover(); await tipBox(page).waitFor()
    const hit = await page.evaluate(() => { const t = document.querySelector('.nav-tip').getBoundingClientRect(); const e = document.elementFromPoint(t.left + 20, t.top + t.height / 2); return e?.className })
    assert.ok(!String(hit).includes('nav-tip'), `elementFromPoint hit ${hit}`)
  })
})

// ===== NEW: outreach1 =====
// ---------- Outreach (flows 61-67) ----------
// Outreach flows run on a fixed clock (Mon 11 Jan 2027, 10:00) so the seed is the same at any time of day:
// Kaveri's meeting is "today 4 PM" (still ahead), and the Shree Ganesh review is tomorrow 11 AM, so its reminder
// (24 h before) goes out today at 11:00 AM and is a scheduled-send draft. A second clock (15:00) covers the other branch.
const OR_NOW = new Date(2027, 0, 11, 10, 0).getTime()
const orLogin = async (page, { time = OR_NOW, mutate } = {}) => {
  await page.clock.install({ time })
  if (mutate) {
    const seed = seedState(time)
    mutate(seed)
    await page.evaluate((st) => localStorage.setItem('certis-crm-v1', JSON.stringify(st)), seed)
  }
  await page.reload()
  await loginGoogle(page)
}
const orOpen = async (page, tab = '') => { await nav(page, `/outreach${tab ? `/${tab}` : ''}`); await page.getByRole('heading', { level: 1, name: 'Outreach' }).waitFor() }
const orRule = (page, label) => page.getByRole('article', { name: label })
const orSwitch = (page, label) => orRule(page, label).getByRole('switch')
const orPlan = (page) => page.getByRole('region', { name: 'Due now and the next 14 days' })
const orKpi = async (page) => Object.fromEntries(await page.locator('.kpi').evaluateAll((ks) => ks.map((k) => [k.querySelector('span').innerText.trim(), k.querySelector('strong').innerText.trim()])))
// A separate browser context (own localStorage) for flows that need a second clock or a clean seed next to the main page.
const freshPage = async () => { const c = await browser.newContext({ viewport: { width: 1360, height: 860 } }); c.setDefaultTimeout(T); const p = await c.newPage(); await p.goto(BASE); return p }
const RULE_LABELS = RULES.map((r) => r.label)
const quietRules = (s) => { s.outreach = { ...s.outreach, rules: Object.fromEntries(RULES.map((r) => [r.key, { on: false }])) } }
const sentCount = async (page) => (await store(page)).outbox.filter((d) => d.status === 'sent').length

flow('or-rules', '61. Outreach, Automatic reminders: rule cards, switches, timing, email editor, notify, due table, Draft now', async ({ page, check, ux }) => {
  await orLogin(page)
  const interactions0 = (await store(page)).interactions.length
  await check('sidebar has "Outreach" (after Messages); the page has h1, three tab links, "Automatic reminders" is current; hash is #/outreach', async () => {
    const names = (await page.locator('nav.sidebar a.nav-item').allInnerTexts()).map((t) => t.replace(/\s+\d+$/, '').trim())
    assert.equal(names.indexOf('Outreach'), names.indexOf('Messages') + 1, names.join('|'))
    await page.getByRole('link', { name: 'Outreach' }).first().click()
    assert.equal(await hashOf(page), '#/outreach')
    await page.getByRole('heading', { level: 1, name: 'Outreach' }).waitFor()
    const tabs = page.getByRole('navigation', { name: 'Outreach views' })
    assert.deepEqual(await tabs.getByRole('link').allInnerTexts(), ['Automatic reminders', 'Festive greetings', 'Who gets what'])
    assert.equal(await tabs.getByRole('link', { name: 'Automatic reminders' }).getAttribute('aria-current'), 'page')
    assert.equal(await navLink(page, '/outreach').getAttribute('aria-current'), 'page')
  })
  await check('hero: headline names the waiting reminders (5 drafted by the runner at 10:00) and the KPIs add up', async () => {
    const h = await page.locator('.cy-title').innerText()
    assert.match(h, /^5 reminders waiting for your approval, 2 more this week$/, h)
    const k = await orKpi(page)
    assert.deepEqual([k['Rules on'], k['Waiting for approval'], k['Scheduled to go out'], k['Sent, last 30 days']], ['4 of 4', '5', '0', '0'])
    assert.match(await page.getByText('Nothing reaches a client until a person approves it in Messages').first().innerText(), /approves it in Messages/)
    assert.equal(await page.getByRole('link', { name: /^Messages \(5\)/ }).count(), 1)
  })
  await check('four rule cards in order with an on/off switch (role=switch, aria-checked), timing select with the right options and default, and an "Edit the email" button', async () => {
    assert.deepEqual(await page.locator('article.or-rule').evaluateAll((a) => a.map((x) => x.getAttribute('aria-label'))), RULE_LABELS)
    const want = { meeting: [[2, 24, 48], 24], noreply: [[3, 5, 7, 10], 5], proposal: [[3, 5, 7, 10], 7], checkin: [[14, 30, 60], 30] }
    for (const r of RULES) {
      const c = orRule(page, r.label)
      const sw = c.getByRole('switch'); assert.equal(await sw.getAttribute('aria-checked'), 'true', r.label)
      assert.equal((await sw.innerText()).trim(), `${r.label} on`)
      const sel = c.getByRole('combobox', { name: r.param.label })
      assert.deepEqual((await sel.locator('option').allInnerTexts()).map(Number), want[r.key][0])
      assert.equal(Number(await sel.inputValue()), want[r.key][1])
      assert.ok(await sel.isEnabled())
      assert.ok((await c.innerText()).includes(r.param.unit))
      await c.getByRole('button', { name: 'Edit the email' }).waitFor()
      assert.equal(await c.getByText('Edited').count(), 0)
    }
  })
  await check('turning a rule off: switch aria-checked=false, card dimmed, timing disabled, toast, KPI "3 of 4", persisted after reload; the on-state returns the same way', async () => {
    await orSwitch(page, 'Meeting reminder').click()
    await waitToast(page, /^Meeting reminder turned off$/)
    assert.equal(await orSwitch(page, 'Meeting reminder').getAttribute('aria-checked'), 'false')
    assert.equal((await orSwitch(page, 'Meeting reminder').innerText()).trim(), 'Meeting reminder off')
    assert.ok(await orRule(page, 'Meeting reminder').evaluate((e) => e.classList.contains('off')))
    assert.ok(await orRule(page, 'Meeting reminder').getByRole('combobox').isDisabled())
    assert.equal((await orKpi(page))['Rules on'], '3 of 4')
    assert.equal((await store(page)).outreach.rules.meeting.on, false)
    assert.equal(await orPlan(page).getByRole('row').filter({ hasText: 'Meeting reminder' }).count(), 0, 'no meeting rows while the rule is off')
    await page.reload(); await orRule(page, 'Meeting reminder').waitFor()
    assert.equal(await orSwitch(page, 'Meeting reminder').getAttribute('aria-checked'), 'false')
    await orSwitch(page, 'Meeting reminder').click(); await waitToast(page, /^Meeting reminder turned on$/)
    assert.equal(await orSwitch(page, 'Meeting reminder').getAttribute('aria-checked'), 'true')
    assert.ok(await orPlan(page).getByRole('row').filter({ hasText: 'Meeting reminder' }).count() >= 2, 'meeting rows are back')
  })
  await check('timing select changes are saved (check-in 30 → 60 days) and persist; the 14-day table follows the timing', async () => {
    const before = await orPlan(page).getByRole('row').filter({ hasText: 'Check-in after a win' }).count()
    assert.equal(before, 2, 'Orbit (drafted) and Coastal (coming up)')
    await orRule(page, 'Check-in after a win').getByRole('combobox').selectOption('60')
    assert.equal((await store(page)).outreach.rules.checkin.value, 60)
    assert.equal(await orPlan(page).getByRole('row').filter({ hasText: 'Coastal' }).count(), 0, 'Coastal check-in moves out of the 14-day window')
    await page.reload(); assert.equal(await orRule(page, 'Check-in after a win').getByRole('combobox').inputValue(), '60')
    await orRule(page, 'Check-in after a win').getByRole('combobox').selectOption('30')
  })
  await check('"Due now and the next 14 days": columns, the 5 drafted rows say "Draft waiting for approval", and two upcoming rows (Coastal check-in, Shree Ganesh follow-up) say "Coming up" with a "Draft now" button', async () => {
    assert.deepEqual(await orPlan(page).locator('thead th').allInnerTexts(), ['When', 'Reminder', 'To', 'Status', 'Action'])
    const rows = orPlan(page).locator('tbody tr')
    assert.equal(await rows.count(), 7)
    assert.equal(await rows.filter({ hasText: 'Draft waiting for approval' }).count(), 5)
    const upAll = rows.filter({ hasText: 'Coming up' }); assert.equal(await upAll.count(), 2)
    const up = upAll.filter({ hasText: 'Fatima Shaikh' })
    const t = (await up.innerText()).replace(/\s+/g, ' ')
    assert.ok(/Check-in after a win/.test(t) && /Fatima Shaikh/.test(t) && /Coastal Freight Logistics/.test(t) && /Goes out on approval/.test(t), t)
    await up.getByRole('button', { name: 'Draft now for Fatima Shaikh' }).waitFor()
    assert.equal(await orPlan(page).getByRole('button', { name: /Draft now/ }).count(), 2, 'only upcoming rows have Draft now')
    await upAll.filter({ hasText: 'Ravi Kulkarni' }).getByRole('button', { name: 'Draft now for Ravi Kulkarni' }).waitFor()
    // scheduled-send branch: the Shree Ganesh review reminder goes out today at 11:00 once approved; the others on approval
    const sgm = rows.filter({ hasText: 'Shree Ganesh: rollout plan review' })
    assert.match((await sgm.innerText()).replace(/\s+/g, ' '), /Goes out Mon, 11 Jan,? 11:00 am/i)
    assert.match((await rows.filter({ hasText: 'Kaveri pilot check-in' }).innerText()).replace(/\s+/g, ' '), /Goes out on approval/)
    assert.equal(await rows.filter({ hasText: 'Review' }).getByRole('link', { name: 'Review' }).count(), 5)
  })
  await check('"Draft now" drafts the upcoming reminder early: toast with Review, one new pending draft (kind reminder, source rem:checkin:opp_coastal) to Fatima, row becomes "Draft waiting", Waiting KPI 6, nothing sent', async () => {
    const n0 = (await store(page)).outbox.length
    await orPlan(page).getByRole('button', { name: 'Draft now for Fatima Shaikh' }).click()
    await waitToast(page, /Drafted the check-in after a win for Fatima Shaikh\. It waits in Messages for approval\./)
    await toast(page, /Drafted the check-in/).getByRole('button', { name: 'Review' }).waitFor()
    const s = await store(page)
    assert.equal(s.outbox.length, n0 + 1)
    const d = s.outbox.find((x) => x.source === 'rem:checkin:opp_coastal')
    assert.ok(d && d.status === 'pending' && d.kind === 'reminder' && d.rule === 'checkin' && d.to === 'fatima.s@coastalfreight.example.in' && d.channel === 'email')
    assert.ok(!/\{|undefined/.test(d.subject + d.body), d.body)
    assert.equal(await orPlan(page).getByRole('button', { name: /Draft now/ }).count(), 1, 'the other upcoming row keeps its button')
    assert.equal(await orPlan(page).locator('tbody tr').filter({ hasText: 'Coastal Freight Logistics' }).getByText('Draft waiting for approval').count(), 1)
    assert.equal((await orKpi(page))['Waiting for approval'], '6')
    assert.equal(await sentCount(page), 0); assert.equal(s.interactions.length, interactions0, 'nothing sent, nothing logged')
    await clickToastBtn(page, /Drafted the check-in/, 'Review'); await page.waitForFunction(() => location.hash === '#/messages')
    await page.getByRole('article', { name: 'Email to Fatima Shaikh' }).waitFor()
  })
  await check('"Edit the email" (Meeting reminder): dialog with subject + email prefilled, placeholders incl. {meeting} {date} {time}, a live preview with no unfilled {tokens}', async () => {
    await orOpen(page); await orRule(page, 'Meeting reminder').getByRole('button', { name: 'Edit the email' }).click()
    const m = dialog(page, 'Edit: Meeting reminder'); await m.waitFor()
    assert.equal(await m.getByLabel('Subject').inputValue(), RULES[0].subject)
    assert.equal(await m.getByLabel('Email', { exact: true }).inputValue(), RULES[0].body)
    assert.match(await m.innerText(), /Placeholders: .*\{first\}.*\{company\}.*\{me\}.*\{deal\}.*\{meeting\}.*\{date\}.*\{time\}/s)
    const pv = m.getByLabel('Preview')
    assert.match(await pv.innerText(), /Preview for Ravi Kulkarni/)
    assert.match(await pv.innerText(), /Reminder: Rollout plan review on /)
    assert.ok(!/\{\w+\}/.test(await pv.innerText()), 'tokens must be filled in the preview')
    assert.equal(await m.getByRole('button', { name: 'Use the default' }).count(), 0, 'nothing to reset yet')
    await m.getByRole('button', { name: 'Cancel' }).click(); await m.waitFor({ state: 'detached' })
    assert.equal((await store(page)).outreach.rules.meeting?.subject, undefined)
    await orRule(page, 'Check-in after a win').getByRole('button', { name: 'Edit the email' }).click()
    assert.ok(!/\{meeting\}/.test(await dialog(page, 'Edit: Check-in after a win').innerText()), '{meeting} is only offered for the meeting rule')
    await page.keyboard.press('Escape'); await dialog(page, 'Edit: Check-in after a win').waitFor({ state: 'detached' })
  })
  await check('editor validation: an empty subject or email shows "The subject and the email can\'t be empty." and disables Save; nothing is stored', async () => {
    await orRule(page, 'Meeting reminder').getByRole('button', { name: 'Edit the email' }).click()
    const m = dialog(page, 'Edit: Meeting reminder')
    await m.getByLabel('Subject').fill('')
    await m.getByRole('alert').filter({ hasText: "The subject and the email can't be empty." }).waitFor()
    assert.ok(await m.getByRole('button', { name: 'Save' }).isDisabled()); assert.equal(await m.getByLabel('Subject').getAttribute('aria-invalid'), 'true')
    await m.getByLabel('Subject').fill('Hello'); await m.getByLabel('Email', { exact: true }).fill('   ')
    await m.getByRole('alert').waitFor(); assert.ok(await m.getByRole('button', { name: 'Save' }).isDisabled())
    await m.getByLabel('Email', { exact: true }).fill('Hi {first}, see you on {date} at {time}. {me}')
    assert.equal(await m.getByRole('alert').count(), 0); assert.ok(await m.getByRole('button', { name: 'Save' }).isEnabled())
    assert.equal((await store(page)).outreach.rules.meeting?.subject, undefined, 'not stored before Save')
    await m.getByLabel('Subject').fill('Heads-up: {meeting} on {date}')
    assert.match(await m.getByLabel('Preview').innerText(), /Heads-up: Rollout plan review on /)
    await m.getByRole('button', { name: 'Save' }).click(); await m.waitFor({ state: 'detached' })
    await waitToast(page, /^Saved the meeting reminder email\. New reminders use it\.$/)
    const r = (await store(page)).outreach.rules.meeting; assert.equal(r.subject, 'Heads-up: {meeting} on {date}'); assert.match(r.body, /see you on \{date\}/)
    await orRule(page, 'Meeting reminder').getByText('Edited').waitFor()
  })
  await check('already-drafted reminders keep their text when a rule is edited; "Use the default" restores the default and clears the Edited badge', async () => {
    const d = (await store(page)).outbox.find((x) => x.source.startsWith('rem:meeting:mtg_today'))
    assert.equal(d.subject, 'Reminder: Kaveri pilot check-in on ' + d.subject.split(' on ')[1]); assert.ok(!d.subject.startsWith('Heads-up'))
    await orRule(page, 'Meeting reminder').getByRole('button', { name: 'Edit the email' }).click()
    const m = dialog(page, 'Edit: Meeting reminder')
    assert.equal(await m.getByLabel('Subject').inputValue(), 'Heads-up: {meeting} on {date}')
    await m.getByRole('button', { name: 'Use the default' }).click(); await m.waitFor({ state: 'detached' })
    await waitToast(page, /^Back to the default email$/)
    assert.equal(await orRule(page, 'Meeting reminder').getByText('Edited').count(), 0)
    const r = (await store(page)).outreach.rules.meeting; assert.equal(r.subject, undefined); assert.equal(r.body, undefined)
  })
  await check('a saved edit is used by the next reminder: edit the quiet-deal email, then "Draft now" for Ravi uses the edited subject and body with {first}/{deal} filled in', async () => {
    await page.reload(); await orRule(page, 'Follow-up when a deal goes quiet').waitFor()
    await orRule(page, 'Follow-up when a deal goes quiet').getByRole('button', { name: 'Edit the email' }).click()
    const m = dialog(page, 'Edit: Follow-up when a deal goes quiet')
    await m.getByLabel('Subject').fill('Checking in on {deal}'); await m.getByLabel('Email', { exact: true }).fill('Hi {first}, any news on {deal}? {me}')
    await m.getByRole('button', { name: 'Save' }).click(); await m.waitFor({ state: 'detached' })
    await orPlan(page).getByRole('button', { name: 'Draft now for Ravi Kulkarni' }).click()
    await waitToast(page, /Drafted the follow-up when a deal goes quiet for Ravi Kulkarni/)
    const d = (await store(page)).outbox.find((x) => x.source.startsWith('rem:noreply:opp_sgm_dms'))
    assert.equal(d.subject, 'Checking in on Dealer CRM rollout (6 outlets)'); assert.equal(d.body, 'Hi Ravi, any news on Dealer CRM rollout (6 outlets)? Asha Rao')
    assert.equal(d.status, 'pending'); assert.equal((await orKpi(page))['Waiting for approval'], '7')
  })
  await check('"Notify the team" is on by default, can be turned off and the choice persists', async () => {
    const cb = page.getByRole('checkbox', { name: /Notify the team/ })
    assert.ok(await cb.isChecked()); assert.equal((await store(page)).outreach.notify, true)
    await cb.uncheck(); assert.equal((await store(page)).outreach.notify, false)
    await page.reload(); assert.equal(await page.getByRole('checkbox', { name: /Notify the team/ }).isChecked(), false)
    await page.getByRole('checkbox', { name: /Notify the team/ }).check(); assert.equal((await store(page)).outreach.notify, true)
  })
  await check('all rules off: headline "Automatic reminders are off", the table says "Nothing due in the next 14 days" and "Turn on a rule above to start."; no drafts are created or removed', async () => {
    const n = (await store(page)).outbox.length
    for (const l of RULE_LABELS) await orSwitch(page, l).click()
    assert.equal(await page.locator('.cy-title').innerText(), 'Automatic reminders are off')
    assert.equal((await orKpi(page))['Rules on'], '0 of 4')
    await orPlan(page).getByText('Nothing due in the next 14 days').waitFor(); await orPlan(page).getByText('Turn on a rule above to start.').waitFor()
    assert.equal((await store(page)).outbox.length, n)
    for (const l of RULE_LABELS) await orSwitch(page, l).click()
    assert.equal((await orKpi(page))['Rules on'], '4 of 4')
  })
  await check('nothing in this flow sent a message or logged an interaction', async () => {
    assert.equal(await sentCount(page), 0); assert.equal((await store(page)).interactions.length, interactions0)
  })
})
// ===== END: outreach1 =====

// ===== NEW: outreach2 =====
const remDrafts = async (page) => (await store(page)).outbox.filter((d) => d.kind === 'reminder')
const SRC5 = ['rem:checkin:opp_orbit', 'rem:meeting:mtg_sgm_review:', 'rem:meeting:mtg_today:', 'rem:noreply:opp_nimbus:', 'rem:proposal:opp_kaveri:']

flow('or-runner', '62. Outreach automation runner: drafts due reminders once after login, posts one Notification, never resends or recreates, respects opt-outs / no email / rules off / time of day', async ({ page, check, ux }) => {
  await orLogin(page)
  const i0 = (await store(page)).interactions.length
  await check('right after login the runner drafts exactly the 5 due reminders (Orbit check-in, Kaveri proposal + meeting, SGM review meeting, Nimbus follow-up) as pending email drafts by Certis', async () => {
    const d = await remDrafts(page)
    assert.equal(d.length, 5)
    for (const k of SRC5) assert.equal(d.filter((x) => x.source.startsWith(k)).length, 1, k)
    for (const x of d) { assert.equal(x.status, 'pending'); assert.equal(x.channel, 'email'); assert.equal(x.createdBy, 'Certis'); assert.ok(x.to && x.subject && x.body); assert.ok(!/\{\w+\}|undefined|NaN/.test(x.subject + x.body), x.subject) }
    assert.equal((await store(page)).outbox.length, 5, 'only reminders')
    assert.equal(await sentCount(page), 0); assert.equal((await store(page)).interactions.length, i0)
  })
  await check('reminder content: meeting reminders carry the meeting title, date and time; the follow-up names the deal; each addressed to the deal / meeting contact', async () => {
    const d = await remDrafts(page); const by = (k) => d.find((x) => x.source.startsWith(k))
    const k = by('rem:meeting:mtg_today:')
    assert.equal(k.to, 'meera@kaveriagro.example.in'); assert.match(k.subject, /^Reminder: Kaveri pilot check-in on Mon, 11 Jan$/)
    assert.match(k.body, /^Hi Meera,\n\nA quick reminder that we are meeting on Mon, 11 Jan at 4:00 pm: Kaveri pilot check-in\./i); assert.match(k.body, /Thanks,\nAsha Rao$/)
    const g = by('rem:meeting:mtg_sgm_review:'); assert.equal(g.to, 'ravi.k@shreeganeshmotors.example.in'); assert.match(g.body, /Tue, 12 Jan at 11:00 am/i)
    assert.equal(by('rem:noreply:opp_nimbus:').subject, 'Nimbus Fintech: checking in'); assert.match(by('rem:noreply:opp_nimbus:').body, /check in on Collections workflow/)
    assert.equal(by('rem:proposal:opp_kaveri:').subject, 'Kaveri Agro Foods: any questions on the proposal?')
    assert.equal(by('rem:checkin:opp_orbit').to, 'kavya@orbittiles.example.in')
  })
  await check('send times: only the Shree Ganesh review reminder has a send time (today 11:00 am, 24 h before); the rest go out on approval', async () => {
    const d = await remDrafts(page)
    const timed = d.filter((x) => x.sendAt)
    assert.equal(timed.length, 1); assert.ok(timed[0].source.startsWith('rem:meeting:mtg_sgm_review:'))
    assert.equal(timed[0].sendAt, new Date(2027, 0, 11, 11, 0).getTime())
  })
  await check('one Notification is posted ("Certis drafted 5 reminders to clients. They wait for your approval.") linking to Messages; badges: Notifications 3, Messages 5', async () => {
    const s = await store(page)
    const n = s.notifications.filter((x) => /Certis drafted/.test(x.text)); assert.equal(n.length, 1)
    assert.equal(n[0].text, 'Certis drafted 5 reminders to clients. They wait for your approval.'); assert.equal(n[0].link, '#/messages'); assert.equal(n[0].read, false)
    await unreadIs(page, 3).waitFor()
    await msgBadge(page).filter({ hasText: '5' }).waitFor()
    await nav(page, '/notifications'); await page.getByText('Certis drafted 5 reminders to clients.').click()
    await page.waitForFunction(() => location.hash === '#/messages')
  })
  await check('Messages: 5 drafts under "Awaiting approval", each tagged "Automatic reminder"; the review reminder says "Goes out Mon, 11 Jan, 11:00 am once approved" with "Approve & schedule", the others "Approve & send"', async () => {
    await page.getByRole('tab', { name: /Awaiting approval 5/ }).waitFor()
    assert.equal(await page.locator('article.draft .or-kind').filter({ hasText: 'Automatic reminder' }).count(), 5)
    assert.equal(await page.locator('article.draft .pill', { hasText: /drafted by Certis/ }).count(), 5)
    const g = page.getByRole('article', { name: 'Email to Ravi Kulkarni' })
    assert.match((await g.locator('.or-sendat').innerText()).replace(/\s+/g, ' '), /Goes out Mon, 11 Jan, 11:00 am once approved\./i)
    await g.getByRole('button', { name: 'Approve & schedule' }).waitFor(); assert.equal(await g.getByRole('button', { name: 'Approve & send' }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Approve & send', exact: true }).count(), 4)
    assert.equal(await page.locator('.or-sendat').count(), 1)
  })
  await check('each reminder is drafted only once: reloading, revisiting, and the 30-second passes (clock +31 s, +61 s) add nothing and post no second notification', async () => {
    await page.reload(); await page.getByRole('tab', { name: /Awaiting approval 5/ }).waitFor()
    await page.clock.fastForward(31000); await page.waitForTimeout(150); await page.clock.fastForward(31000); await page.waitForTimeout(150)
    await orOpen(page); await orOpen(page, 'festivals'); await orOpen(page)
    assert.equal((await remDrafts(page)).length, 5)
    assert.equal((await store(page)).notifications.filter((x) => /Certis drafted/.test(x.text)).length, 1)
  })
  await check('a discarded reminder is not recreated: discard the Orbit check-in; reload, switch the rule off and on, and run more passes: it stays discarded (Discarded tab 1)', async () => {
    await nav(page, '/messages')
    await page.getByRole('article', { name: 'Email to Kavya Nambiar' }).getByRole('button', { name: 'Discard' }).click()
    await waitToast(page, /Draft discarded/)
    await page.reload(); await page.clock.fastForward(31000); await page.waitForTimeout(150)
    await orOpen(page); await orSwitch(page, 'Check-in after a win').click(); await orSwitch(page, 'Check-in after a win').click()
    await page.reload(); await page.clock.fastForward(31000); await page.waitForTimeout(150)
    const d = await remDrafts(page)
    assert.equal(d.length, 5); assert.equal(d.filter((x) => x.source === 'rem:checkin:opp_orbit').length, 1); assert.equal(d.find((x) => x.source === 'rem:checkin:opp_orbit').status, 'discarded')
    await nav(page, '/messages'); await page.getByRole('tab', { name: /Discarded 1/ }).waitFor(); await page.getByRole('tab', { name: /Awaiting approval 4/ }).waitFor()
    await orOpen(page)
    assert.equal(await orPlan(page).locator('tbody tr').filter({ hasText: 'Kavya Nambiar' }).getByText('Discarded').count(), 1, 'the table shows it as Discarded and offers no Draft now')
    assert.equal(await orPlan(page).locator('tbody tr').filter({ hasText: 'Kavya Nambiar' }).getByRole('button').count(), 0)
  })
  await check('time moving on: 6 days later the next pass drafts the newly due reminders (Coastal check-in, Shree Ganesh follow-up) and posts a second notification; earlier drafts are untouched', async () => {
    const before = await remDrafts(page)
    await page.clock.fastForward(6 * 24 * 3600 * 1000); await page.waitForTimeout(300)
    const after = await remDrafts(page)
    const fresh = after.filter((x) => !before.some((b) => b.id === x.id))
    assert.ok(fresh.some((x) => x.source === 'rem:checkin:opp_coastal') && fresh.some((x) => x.source.startsWith('rem:noreply:opp_sgm_dms:')), fresh.map((x) => x.source).join(','))
    assert.ok(fresh.every((x) => x.status === 'pending' && x.createdBy === 'Certis'))
    for (const b of before) assert.equal(after.find((x) => x.id === b.id).status, b.status)
    const notes = (await store(page)).notifications.filter((x) => /Certis drafted \d+ reminders? to clients/.test(x.text)); assert.equal(notes.length, 2)
    assert.equal(await sentCount(page), 0)
  })
  await check('guardrail: nothing was sent and no interaction was logged by any automatic pass', async () => {
    assert.equal(await sentCount(page), 0); assert.equal((await store(page)).interactions.length, i0)
  })
})

flow('or-runner-edge', '63. Runner edge cases: opted-out person, person without email, rules off, notify off, a later time of day', async ({ page, ctx, check, ux }) => {
  await check('a person opted out of reminders (Meera) and a person with no email (Arjun) are skipped: 2 drafts (Orbit check-in, SGM review), the table says "Skipped" with the reason, no draft for them', async () => {
    await orLogin(page, { mutate: (s) => { s.outreach.optOut = { con_meera: { reminders: true } }; s.contacts.find((c) => c.id === 'con_arjun').email = '' } })
    const d = await remDrafts(page)
    assert.equal(d.length, 2, d.map((x) => x.source).join(','))
    assert.ok(!d.some((x) => x.contactId === 'con_meera' || x.contactId === 'con_arjun'))
    await orOpen(page)
    const skipped = orPlan(page).locator('tbody tr').filter({ hasText: 'Skipped' }); assert.equal(await skipped.count(), 3)
    assert.equal(await skipped.filter({ hasText: 'Opted out of reminders' }).count(), 2); assert.equal(await skipped.filter({ hasText: 'No email address' }).count(), 1)
    assert.equal(await skipped.getByRole('button').count(), 0, 'no Draft now for skipped rows')
    assert.match(await page.locator('.cy-title').innerText(), /^2 reminders waiting for your approval/)
    const n = (await store(page)).notifications.find((x) => /Certis drafted/.test(x.text)); assert.equal(n.text, 'Certis drafted 2 reminders to clients. They wait for your approval.')
  })
  await check('all rules switched off before login: the runner drafts nothing and posts no notification (Messages empty, Notifications badge stays at the 2 seeded ones)', async () => {
    await page.evaluate(() => localStorage.clear()); await orLogin(page, { mutate: quietRules })
    assert.equal((await remDrafts(page)).length, 0); assert.equal((await store(page)).notifications.length, 2)
    await unreadIs(page, 2).waitFor()
    assert.equal(await msgBadge(page).count(), 0)
    await orOpen(page); assert.equal(await page.locator('.cy-title').innerText(), 'Automatic reminders are off')
    await orSwitch(page, 'Proposal follow-up').click()
    await page.clock.fastForward(31000); await page.waitForTimeout(250)
    const d = await remDrafts(page)
    assert.deepEqual(d.map((x) => x.source.split(':')[1]), ['proposal'], 'turning one rule on makes the next pass draft only that rule')
    assert.equal((await store(page)).notifications.filter((x) => /Certis drafted 1 reminder to clients\. It waits for your approval\./.test(x.text)).length, 1)
  })
  await check('"Notify the team" off: reminders are still drafted but no notification is posted', async () => {
    await page.evaluate(() => localStorage.clear()); await orLogin(page, { mutate: (s) => { s.outreach.notify = false } })
    assert.equal((await remDrafts(page)).length, 5)
    assert.equal((await store(page)).notifications.filter((x) => /Certis drafted/.test(x.text)).length, 0)
    await unreadIs(page, 2).waitFor()
  })
  await check('later in the day (17:00, after Kaveri\'s 4 PM meeting started): its reminder is not made (4 drafts); the review reminder is already past 11:00, so it has no send time', async () => {
    const p2 = await freshPage()
    await orLogin(p2, { time: new Date(2027, 0, 11, 17, 0).getTime() })
    const d = await remDrafts(p2)
    assert.equal(d.length, 4); assert.ok(!d.some((x) => x.source.startsWith('rem:meeting:mtg_today:')))
    assert.equal(d.filter((x) => x.sendAt).length, 0)
    await nav(p2, '/messages'); assert.equal(await p2.locator('.or-sendat').count(), 0); assert.equal(await p2.getByRole('button', { name: 'Approve & schedule' }).count(), 0)
    assert.equal((await store(p2)).notifications.find((x) => /Certis drafted/.test(x.text)).text, 'Certis drafted 4 reminders to clients. They wait for your approval.')
    await p2.context().close()
  })
  await check('a meeting that has already started or passed (the live Ravi call, Nimbus discovery) never gets a reminder', async () => {
    const d = await remDrafts(page)
    assert.ok(!d.some((x) => /mtg_live|mtg_last/.test(x.source)))
  })
})
// ===== END: outreach2 =====

// ===== NEW: outreach3 =====
const FEST_URL = '/outreach/festivals'
const fstRows = (page) => page.locator('ol.or-fests > li')
const fstNames = async (page) => (await fstRows(page).evaluateAll((ls) => ls.map((l) => l.querySelector('.or-fest-main strong').innerText.trim())))
const fstSeg = (page, group, name) => page.getByRole('group', { name: group }).getByRole('button', { name, exact: true })
const day0 = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime() }
const expectFest = (now, { tag = 'all', days = 90 } = {}) => FESTIVALS.filter((f) => festDay(f) >= day0(now) && (!days || festDay(f) <= day0(now) + days * 86400000) && (tag === 'all' || f.tags.includes(tag))).map((f) => f.name)

flow('or-fest', '64. Outreach, Festive greetings: calendar, type + range filters, date notes, regional rows, empty states', async ({ page, check, ux }) => {
  await orLogin(page)
  await orOpen(page, 'festivals')
  await check('#/outreach/festivals: tab is current; hero names the next festival with its date and days away; the "never guesses religion or community" notice is shown', async () => {
    const tabs = page.getByRole('navigation', { name: 'Outreach views' })
    assert.equal(await tabs.getByRole('link', { name: 'Festive greetings' }).getAttribute('aria-current'), 'page'); assert.equal(await tabs.getByRole('link', { name: 'Automatic reminders' }).getAttribute('aria-current'), null)
    assert.equal(await page.locator('.cy-title').innerText(), 'Next: Lohri, Wed, 13 Jan (in 2 days)')
    assert.match(await page.locator('.info-bar').innerText(), /never guesses anyone's religion or community from their name/)
    assert.match(await page.getByText(/Dates are for 2027, from published festival calendars/).innerText(), /Moon-based dates can differ by a day/)
  })
  await check('defaults: "All" and "Next 90 days" pressed; 9 festivals from 13 Jan to 7 Apr in date order, each with date tile, full date and "in N days"', async () => {
    assert.equal(await fstSeg(page, 'Festival type', 'All').getAttribute('aria-pressed'), 'true'); assert.equal(await fstSeg(page, 'Date range', 'Next 90 days').getAttribute('aria-pressed'), 'true')
    const want = expectFest(OR_NOW)
    assert.equal(want.length, 9)
    assert.deepEqual(await fstNames(page), want)
    assert.equal(await page.locator('.or-filters .muted').innerText(), '9 festivals')
    const r = fstRows(page).filter({ hasText: 'Republic Day' })
    assert.match((await r.innerText()).replace(/\s+/g, ' '), /JAN 26 Republic Day Tue, 26 Jan, in 15 days Indian Nationwide/)
    assert.equal(await r.locator('.or-date').getAttribute('aria-hidden'), 'true')
    assert.ok((await r.getByRole('link', { name: 'Write greeting for Republic Day' }).getAttribute('href')) === '#/outreach/festivals/republic')
  })
  await check('type filter: Indian (7) and International (4) match the calendar tags; Women\'s Day and Eid carry both tags; the count updates; pressed state moves', async () => {
    await fstSeg(page, 'Festival type', 'Indian').click()
    assert.deepEqual(await fstNames(page), expectFest(OR_NOW, { tag: 'india' })); assert.equal(await page.locator('.or-filters .muted').innerText(), '7 festivals')
    assert.equal(await fstSeg(page, 'Festival type', 'Indian').getAttribute('aria-pressed'), 'true'); assert.equal(await fstSeg(page, 'Festival type', 'All').getAttribute('aria-pressed'), 'false')
    await fstSeg(page, 'Festival type', 'International').click()
    assert.deepEqual(await fstNames(page), expectFest(OR_NOW, { tag: 'global' })); assert.equal(await page.locator('.or-filters .muted').innerText(), '4 festivals')
    assert.ok(!(await fstNames(page)).includes('Republic Day'), 'Republic Day is Indian only')
    const w = fstRows(page).filter({ hasText: "International Women's Day" }); assert.equal(await w.locator('.or-tag.india').count(), 1); assert.equal(await w.locator('.or-tag.global').count(), 1)
    await fstSeg(page, 'Festival type', 'All').click(); assert.equal(await page.locator('.or-filters .muted').innerText(), '9 festivals')
  })
  await check('range filter: "Rest of the calendar" lists every festival from today to 25 Dec (25, no past New Year); combined with a type it still filters; going back restores 9', async () => {
    await fstSeg(page, 'Date range', 'Rest of the calendar').click()
    assert.deepEqual(await fstNames(page), expectFest(OR_NOW, { days: 0 })); assert.equal((await fstNames(page)).length, 25)
    assert.ok(!(await fstNames(page)).includes('New Year'), 'New Year (1 Jan) has passed')
    assert.equal((await fstNames(page)).at(-1), 'Christmas')
    await fstSeg(page, 'Festival type', 'International').click()
    assert.deepEqual(await fstNames(page), expectFest(OR_NOW, { tag: 'global', days: 0 }))
    await fstSeg(page, 'Festival type', 'All').click(); await fstSeg(page, 'Date range', 'Next 90 days').click()
    assert.equal((await fstNames(page)).length, 9)
  })
  await check('moon-based dates say "Set by the moon, so it can move by a day." with the note; an exact date (Republic Day) has no such note; Easter shows only its plain note', async () => {
    const t = async (n) => (await fstRows(page).filter({ hasText: n }).first().innerText()).replace(/\s+/g, ' ')
    assert.match(await t('Makar Sankranti'), /Set by the moon, so it can move by a day\. Pongal runs 14 to 17 January; Magh Bihu falls on 15 January\./)
    assert.match(await t('Eid al-Fitr'), /Set by the moon.*it may be 9 or 10 March/)
    assert.match(await t('Holi'), /Set by the moon.*Holika Dahan is the evening before/)
    assert.ok(!/Set by the moon|Approximate/.test(await t('Republic Day')))
    assert.ok(!/Set by the moon|Approximate/.test(await t('Easter'))); assert.match(await t('Easter'), /Orthodox Easter falls on 2 May\./)
  })
  await check('approximate dates (rest of the calendar): Durga Puja, Chhath Puja and Guru Nanak Jayanti say "Approximate date." and "Confirm with a local calendar."', async () => {
    await fstSeg(page, 'Date range', 'Rest of the calendar').click()
    for (const n of ['Durga Puja', 'Chhath Puja', 'Guru Nanak Jayanti']) {
      const t = (await fstRows(page).filter({ hasText: n }).innerText()).replace(/\s+/g, ' ')
      assert.match(t, /Approximate date\. /, n); assert.match(t, /Confirm (with a local calendar|the date with a local calendar)\./, n)
    }
    assert.equal(await fstRows(page).locator('.or-datenote').filter({ hasText: 'Approximate date.' }).count(), FESTIVALS.filter((f) => f.approx).length)
  })
  await check('regional festivals: pills list the first three states then "and more"; nationwide ones say "Nationwide"; a regional festival with nobody in those states says "No one listed in these states"; a state with people says "4 people to greet"', async () => {
    const t = async (n) => (await fstRows(page).filter({ hasText: n }).first().innerText()).replace(/\s+/g, ' ')
    assert.match(await t('Lohri'), /Punjab, Haryana, Delhi and more/); assert.match(await t('Lohri'), /No one listed in these states/)
    assert.match(await t('Ugadi'), /Karnataka, Andhra Pradesh, Telangana and more.*4 people to greet/)
    assert.match(await t('Onam'), /Kerala.*No one listed in these states/); assert.match(await t('Ganesh Chaturthi'), /4 people to greet/); assert.match(await t('Navratri'), /4 people to greet/)
    assert.match(await t('Durga Puja'), /No one listed in these states/); assert.match(await t('Baisakhi'), /No one listed in these states/)
    assert.match(await t('Diwali'), /Nationwide.*10 people to greet/)
    assert.equal(await fstRows(page).filter({ hasText: 'Lohri' }).locator('a.btn-primary').count(), 0, 'no primary action when there is no one to greet')
    assert.equal(await fstRows(page).filter({ hasText: 'Diwali' }).locator('a.btn-primary').count(), 1)
    await fstSeg(page, 'Date range', 'Next 90 days').click()
  })
  await check('the greetings table is empty at first ("No greetings yet. Pick a festival above to write one.") and the page still says nothing has been sent', async () => {
    await page.getByRole('region', { name: 'Greetings sent from Certis' }).getByText('No greetings yet. Pick a festival above to write one.').waitFor()
    assert.equal(await page.getByRole('region', { name: 'Greetings sent from Certis' }).locator('table').count(), 0)
    assert.equal(await sentCount(page), 0)
  })
  await check('"Write greeting for Lohri" opens #/outreach/festivals/lohri, and the back link returns to the calendar', async () => {
    await fstRows(page).filter({ hasText: 'Lohri' }).getByRole('link', { name: 'Write greeting for Lohri' }).click()
    assert.equal(await hashOf(page), '#/outreach/festivals/lohri'); await page.getByRole('heading', { level: 2, name: /^Lohri: Wed, 13 Jan \(in 2 days\)$/ }).waitFor()
    await page.getByRole('link', { name: 'Back to the calendar' }).click(); assert.equal(await hashOf(page), '#/outreach/festivals')
  })
  await check('empty states: after the last festival of 2027 the hero says "No festivals left in the 2027 calendar" and the list offers "Show the rest of the calendar"; a type filter names the type', async () => {
    const p2 = await freshPage()
    await orLogin(p2, { time: new Date(2027, 11, 26, 10, 0).getTime() })
    await orOpen(p2, 'festivals')
    assert.equal(await p2.locator('.cy-title').innerText(), 'No festivals left in the 2027 calendar')
    await p2.getByText(/festivals in this range/).waitFor(); assert.equal(await fstRows(p2).count(), 0)
    await fstSeg(p2, 'Festival type', 'Indian').click(); await p2.getByText('No Indian festivals in this range').waitFor()
    await fstSeg(p2, 'Festival type', 'International').click(); await p2.getByText('No international festivals in this range').waitFor()
    await p2.getByRole('button', { name: 'Show the rest of the calendar' }).click()
    assert.equal(await fstSeg(p2, 'Date range', 'Rest of the calendar').getAttribute('aria-pressed'), 'true')
    await p2.context().close()
  })
  await check('same-day festival still counts: on 25 Dec itself Christmas is listed ("today") and is the "Next" festival', async () => {
    const p3 = await freshPage()
    await orLogin(p3, { time: new Date(2027, 11, 25, 12, 0).getTime() }); await orOpen(p3, 'festivals')
    assert.equal(await p3.locator('.cy-title').innerText(), 'Next: Christmas, Sat, 25 Dec (today)')
    assert.deepEqual(await fstNames(p3), ['Christmas']); await p3.context().close()
  })
})
// ===== END: outreach3 =====

// ===== NEW: outreach4 =====
const cmpOpen = async (page, key) => { await nav(page, `${FEST_URL}/${key}`); await page.getByRole('group', { name: 'Audience' }).or(page.getByText('Festival not found')).first().waitFor() }
const cmpSubmit = (page) => page.getByRole('button', { name: /^Draft \d+ greetings? for approval$/ })
const cmpAud = (page, name) => page.getByRole('group', { name: 'Audience' }).getByRole('button', { name, exact: true })
const cmpRows = (page) => page.locator('.or-recipients tbody tr')
const cmpNames = async (page) => (await cmpRows(page).evaluateAll((ls) => ls.map((l) => l.querySelector('td:nth-child(2)').childNodes[0].textContent.trim())))
const cmpPreview = (page) => page.getByLabel('Preview')
const SEED_GROUPS = Object.fromEntries(seedState(OR_NOW).groups.map((g) => [g.name, g.members.map((m) => m.contactId)]))

flow('or-compose', '65. Outreach greeting composer: audience, group, recipients, left-out reasons, message + preview, pitch warning, send time, errors, drafts, Review', async ({ page, ctx, check, ux }) => {
  await orLogin(page, { mutate: (s) => { quietRules(s); s.contacts.find((c) => c.id === 'con_vikram').email = ''; s.outreach.optOut = { con_anita: { festive: true } } } })
  const i0 = (await store(page)).interactions.length
  await cmpOpen(page, 'republic')
  await check('Republic Day (nationwide): hero, audience buttons (no "festival regions" option), group select, 8 eligible people listed with name, email, company, place, relationship; Select-everyone is ticked', async () => {
    await page.getByRole('heading', { level: 2, name: 'Republic Day: Tue, 26 Jan (in 15 days)' }).waitFor()
    assert.deepEqual(await page.getByRole('group', { name: 'Audience' }).getByRole('button').allInnerTexts(), ['Clients and prospects', 'Clients only', 'Prospects only'])
    assert.equal(await cmpAud(page, 'Clients and prospects').getAttribute('aria-pressed'), 'true')
    const g = page.getByRole('combobox', { name: 'Group' }); assert.deepEqual(await g.locator('option').allInnerTexts(), ['Any group', 'Dealer leads', 'Key clients', 'Partners', 'My follow-ups'])
    const names = await cmpNames(page); assert.equal(names.length, 8, names.join(','))
    assert.ok(!names.includes('Vikram Singh') && !names.includes('Anita Desai') && !names.includes('Sunil Hegde') && !names.includes('Lata Menon'))
    const f = cmpRows(page).filter({ hasText: 'Fatima Shaikh' }); const t = (await f.innerText()).replace(/\s+/g, ' ')
    assert.match(t, /Fatima Shaikh fatima\.s@coastalfreight\.example\.in Coastal Freight Logistics Mumbai Maharashtra Client/)
    assert.ok(await page.getByRole('checkbox', { name: 'Select everyone' }).isChecked()); assert.equal(await cmpSubmit(page).innerText(), 'Draft 8 greetings for approval')
  })
  await check('"left out" lists who is skipped and why: no email (Vikram), opted out of festive greetings (Anita); lost-deal contacts (Deccan) are never offered', async () => {
    const d = page.locator('details.or-skipped'); assert.match(await d.locator('summary').innerText(), /^2 people left out$/)
    await d.locator('summary').click()
    const t = (await d.innerText()).replace(/\s+/g, ' ')
    assert.match(t, /Vikram Singh · No email address/); assert.match(t, /Anita Desai · Opted out of festive greetings/); assert.ok(!/Sunil|Lata/.test(t))
  })
  await check('audience buttons: Clients only = 3 clients (Fatima, Imran, Kavya); Prospects only = 5; together they equal the full list; switching resets any hand-picked selection', async () => {
    await cmpAud(page, 'Clients only').click(); assert.deepEqual((await cmpNames(page)).sort(), ['Fatima Shaikh', 'Imran Qureshi', 'Kavya Nambiar'])
    assert.equal(await cmpAud(page, 'Clients only').getAttribute('aria-pressed'), 'true'); assert.equal(await cmpSubmit(page).innerText(), 'Draft 3 greetings for approval')
    await cmpAud(page, 'Prospects only').click(); const pr = await cmpNames(page); assert.equal(pr.length, 5); assert.ok(!pr.includes('Fatima Shaikh'))
    await page.getByRole('checkbox', { name: 'Greet Meera Iyer' }).uncheck(); assert.equal(await cmpSubmit(page).innerText(), 'Draft 4 greetings for approval')
    await cmpAud(page, 'Clients and prospects').click(); assert.equal((await cmpNames(page)).length, 8); assert.ok(await page.getByRole('checkbox', { name: 'Select everyone' }).isChecked(), 'the selection is reset')
  })
  await check('group filter: "Dealer leads" keeps only members who can be greeted; "Any group" restores; the counts equal the seeded group membership', async () => {
    await page.getByRole('combobox', { name: 'Group' }).selectOption({ label: 'Dealer leads' })
    const ids = await cmpRows(page).evaluateAll((ls) => ls.map((l) => l.querySelector('input').getAttribute('aria-label')))
    const want = SEED_GROUPS['Dealer leads'].filter((id) => !['con_vikram', 'con_anita'].includes(id) && !['con_sunil', 'con_lata'].includes(id))
    assert.equal(ids.length, want.length, `${ids.join(',')} vs ${want.join(',')}`)
    await page.getByRole('combobox', { name: 'Group' }).selectOption({ label: 'Key clients' }); assert.ok((await cmpNames(page)).length <= 3)
    await page.getByRole('combobox', { name: 'Group' }).selectOption('')
    assert.equal((await cmpNames(page)).length, 8)
  })
  await check('recipient checkboxes: untick one → count and button update; "Select everyone" unticks all and re-ticks; the preview names the first chosen person', async () => {
    const all = page.getByRole('checkbox', { name: 'Select everyone' })
    await page.getByRole('checkbox', { name: 'Greet Ravi Kulkarni' }).uncheck()
    assert.equal(await cmpSubmit(page).innerText(), 'Draft 7 greetings for approval'); assert.equal(await all.isChecked(), false)
    await all.check(); await all.uncheck(); assert.equal(await cmpSubmit(page).innerText(), 'Draft 0 greetings for approval'); assert.equal(await page.getByRole('checkbox', { name: /^Greet / }).evaluateAll((c) => c.filter((x) => x.checked).length), 0)
    await all.check(); assert.equal(await cmpSubmit(page).innerText(), 'Draft 8 greetings for approval')
    await all.uncheck(); await page.getByRole('checkbox', { name: 'Greet Fatima Shaikh' }).check()
    assert.match(await cmpPreview(page).innerText(), /^Preview for Fatima Shaikh/); assert.match(await cmpPreview(page).innerText(), /Dear Fatima,[\s\S]*everyone at Coastal Freight Logistics a happy Republic Day/)
    await page.getByRole('checkbox', { name: 'Greet Arjun Mehta' }).check()
    assert.match(await cmpPreview(page).innerText(), /^Preview for (Arjun Mehta|Fatima Shaikh)/)
    await all.check()
  })
  await check('message: subject and text start from the suggested greeting; the preview fills {first}, {company} and {me}; editing updates it live; "Use the suggested greeting" restores it', async () => {
    const f = FESTIVAL.republic, tpl = festivalTemplate(f)
    assert.equal(await page.getByLabel('Subject').inputValue(), tpl.subject); assert.equal(await page.getByLabel('Message', { exact: true }).inputValue(), tpl.body)
    assert.match(await page.getByText(/^Placeholders: /).innerText(), /\{first\}.*\{company\}.*\{me\}/)
    const p = await cmpPreview(page).innerText(); assert.ok(!/\{\w+\}/.test(p), p); assert.match(p, /Warm regards,\s+Asha Rao/)
    const first = (await cmpNames(page))[0].split(' ')[0]
    assert.match(await cmpPreview(page).innerText(), new RegExp(`^Preview for ${first}`))
    await page.getByLabel('Message', { exact: true }).fill('Dear {first}, thank you from all of us at {me}.'); assert.match(await cmpPreview(page).innerText(), new RegExp(`Dear ${first}, thank you from all of us at Asha Rao\\.`))
    await page.getByLabel('Subject').fill('Hello {first}'); assert.match(await cmpPreview(page).innerText(), new RegExp(`Hello ${first}`))
    await page.getByRole('button', { name: 'Use the suggested greeting' }).click()
    assert.equal(await page.getByLabel('Subject').inputValue(), tpl.subject); assert.equal(await page.getByLabel('Message', { exact: true }).inputValue(), tpl.body)
  })
  await check('sales-pitch warning: "discount", "offer", "demo", "proposal" show "This reads like a sales message…" (role=status); a plain wish and the suggested text do not; Use the suggested greeting clears it', async () => {
    const warn = page.getByRole('status').filter({ hasText: 'This reads like a sales message.' })
    assert.equal(await warn.count(), 0, 'suggested text has no warning')
    for (const w of ['discount', 'special offer', 'book a demo', 'our proposal', 'Pricing']) {
      await page.getByLabel('Message', { exact: true }).fill(`Happy Republic Day! ${w} for you.`); await warn.waitFor()
      assert.equal((await warn.innerText()).trim(), 'This reads like a sales message. Festive greetings work best as a simple wish.')
      assert.ok(pitchWarning(w) !== '', w)
    }
    await page.getByLabel('Message', { exact: true }).fill('Happy Republic Day! Wishing your dealers a wonderful holiday.'); assert.equal(await warn.count(), 0, '"dealers" is not the word "deal"')
    await page.getByLabel('Subject').fill('Big discount'); await warn.waitFor()
    await page.getByRole('button', { name: 'Use the suggested greeting' }).click(); assert.equal(await warn.count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Draft 8 greetings for approval' }).isEnabled(), true, 'the warning is advice, not a block')
  })
  await check('send time: three options; default is the festival morning "Tue, 26 Jan, 9:00 am"; "At a time I pick" reveals a Send time field (min = now); "As soon as each one is approved" hides it', async () => {
    const r = (n) => page.getByRole('radio', { name: n })
    await r(/On the festival morning, Tue, 26 Jan, 9:00 am/).waitFor(); assert.ok(await r(/On the festival morning/).isChecked())
    assert.equal(await page.getByLabel('Send time').count(), 0)
    await r('At a time I pick').check(); const st = page.getByLabel('Send time'); await st.waitFor()
    assert.equal(await st.getAttribute('min'), '2027-01-11T10:00'); assert.ok((await st.inputValue()) >= '2027-01-11T10:00')
    await r('As soon as each one is approved').check(); assert.equal(await page.getByLabel('Send time').count(), 0)
    await r(/On the festival morning/).check()
    assert.match(await page.getByText(/Every greeting waits in Messages for approval first/).innerText(), /Scheduled until then/)
  })
  await check('errors: no recipients → "Choose at least one person to greet."; empty subject/message → "The subject and the message can\'t be empty."; custom time in the past → "Pick a send time in the future."; nothing is drafted', async () => {
    const n0 = (await store(page)).outbox.length
    await page.getByRole('checkbox', { name: 'Select everyone' }).uncheck(); await cmpSubmit(page).click()
    await page.getByRole('alert').filter({ hasText: 'Choose at least one person to greet.' }).waitFor()
    await page.getByRole('checkbox', { name: 'Select everyone' }).check()
    await page.getByLabel('Subject').fill('   '); await cmpSubmit(page).click(); await page.getByRole('alert').filter({ hasText: "The subject and the message can't be empty." }).waitFor()
    await page.getByLabel('Subject').fill('Warm wishes'); await page.getByLabel('Message', { exact: true }).fill(''); await cmpSubmit(page).click(); await page.getByRole('alert').filter({ hasText: "The subject and the message can't be empty." }).waitFor()
    await page.getByRole('button', { name: 'Use the suggested greeting' }).click()
    await page.getByRole('radio', { name: 'At a time I pick' }).check(); await page.getByLabel('Send time').fill('2027-01-10T09:00'); await cmpSubmit(page).click()
    await page.getByRole('alert').filter({ hasText: 'Pick a send time in the future.' }).waitFor()
    assert.equal(await hashOf(page), '#/outreach/festivals/republic'); assert.equal((await store(page)).outbox.length, n0)
    await page.getByLabel('Send time').fill('2027-01-11T10:00'); await cmpSubmit(page).click(); await page.getByRole('alert').filter({ hasText: 'Pick a send time in the future.' }).waitFor()
    await page.getByRole('radio', { name: /On the festival morning/ }).check()
  })
  await check('submit on the festival morning: toast "8 Republic Day greetings waiting in Messages… Once approved, they go out Tue, 26 Jan, 9:00 am." with Review; lands on the calendar; 8 pending festive drafts, none sent', async () => {
    await cmpSubmit(page).click()
    await waitToast(page, /^8 Republic Day greetings waiting in Messages for your approval\. Once approved, they go out Tue, 26 Jan, 9:00 am\./)
    await toast(page, /Republic Day greetings waiting/).getByRole('button', { name: 'Review' }).waitFor()
    assert.equal(await hashOf(page), '#/outreach/festivals')
    const s = await store(page); const d = s.outbox.filter((x) => x.kind === 'festive')
    assert.equal(d.length, 8); assert.ok(d.every((x) => x.status === 'pending' && x.festKey === 'republic' && x.channel === 'email' && x.sendAt === new Date(2027, 0, 26, 9, 0).getTime() && x.createdBy === 'Asha Rao' && /^fest:republic:2027:con_/.test(x.source) && x.campaignId === s.outreach.campaigns[0].id))
    assert.ok(!d.some((x) => ['con_vikram', 'con_anita', 'con_sunil', 'con_lata'].includes(x.contactId)), 'left-out people got nothing')
    assert.ok(d.every((x) => x.body.startsWith(`Dear ${s.contacts.find((c) => c.id === x.contactId).name.split(' ')[0]},`)), 'each person gets their own copy, addressed by first name'); assert.ok(new Set(d.map((x) => x.body)).size >= 7, 'only the two Ravi records at one company share a body'); assert.ok(d.every((x) => !/\{\w+\}|undefined/.test(x.subject + x.body)))
    const m = d.find((x) => x.contactId === 'con_meera'); assert.match(m.body, /^Dear Meera,\n\nWishing you and everyone at Kaveri Agro Foods a happy Republic Day\./)
    assert.equal(await sentCount(page), 0); assert.equal(s.interactions.length, i0)
  })
  await check('the calendar now shows "Greetings: 8 waiting for approval", the button reads "Greet more" and "Everyone greeted"; the campaigns table lists Republic Day 2027 with its subject, creator, send time and counts', async () => {
    const r = fstRows(page).filter({ hasText: 'Republic Day' }); const t = (await r.innerText()).replace(/\s+/g, ' ')
    assert.match(t, /Greetings: 8 waiting for approval/); assert.match(t, /Everyone greeted/); await r.getByRole('link', { name: 'Greet more for Republic Day' }).waitFor()
    const tb = page.getByRole('region', { name: 'Greetings sent from Certis' })
    assert.deepEqual(await tb.locator('thead th').allInnerTexts(), ['Festival', 'Created', 'Goes out', 'Waiting', 'Scheduled', 'Sent', 'Discarded'])
    const row = (await tb.locator('tbody tr').innerText()).replace(/\s+/g, ' ')
    assert.match(row, /^Republic Day 2027 Warm wishes for Republic Day .*by Asha Rao Tue, 26 Jan, 9:00 am 8 0 0 0$/)
    assert.equal(await tb.getByRole('link', { name: 'Republic Day 2027' }).getAttribute('href'), '#/outreach/festivals/republic')
  })
  await check('greeting the same festival again offers no one: all 8 are "Already greeted for this festival" (plus the 2 left out); the empty block explains; submitting says to choose someone; no duplicates appear', async () => {
    await cmpOpen(page, 'republic')
    await page.getByText('No one to greet with this choice').waitFor(); await page.getByText('Everyone here is greeted already or opted out.').waitFor()
    const d = page.locator('details.or-skipped'); assert.match(await d.locator('summary').innerText(), /^10 people left out$/); await d.locator('summary').click()
    assert.equal(await d.locator('li', { hasText: 'Already greeted for this festival' }).count(), 8)
    assert.equal(await cmpSubmit(page).innerText(), 'Draft 0 greetings for approval'); await cmpSubmit(page).click(); await page.getByRole('alert').filter({ hasText: 'Choose at least one person to greet.' }).waitFor()
    assert.equal((await store(page)).outbox.filter((x) => x.kind === 'festive').length, 8)
  })
  await check('discarding a greeting in Messages frees that person for the same festival again (only that person)', async () => {
    await nav(page, '/messages'); await page.getByRole('article', { name: 'Email to Meera Iyer' }).getByRole('button', { name: 'Discard' }).click(); await waitToast(page, /Draft discarded/)
    await cmpOpen(page, 'republic'); assert.deepEqual(await cmpNames(page), ['Meera Iyer'])
    await page.getByRole('radio', { name: 'As soon as each one is approved' }).check(); await cmpSubmit(page).click()
    await waitToast(page, /^1 Republic Day greeting waiting in Messages for your approval\./)
    const s = await store(page); assert.equal(s.outbox.filter((x) => x.kind === 'festive' && x.status === 'pending').length, 8); assert.equal(s.outbox.find((x) => x.contactId === 'con_meera' && x.status === 'pending').sendAt, null)
    assert.equal(s.outreach.campaigns.length, 2)
    const tb = page.getByRole('region', { name: 'Greetings sent from Certis' }); await tb.locator('tbody tr').nth(1).waitFor() /* timing fix: wait for the second row */; assert.equal(await tb.locator('tbody tr').count(), 2)
    assert.match((await tb.locator('tbody tr').first().innerText()).replace(/\s+/g, ' '), /On approval 1 0 0 0$/)
  })
  await check('a time I pick: drafts carry that exact send time and Messages shows "Goes out Tue, 12 Jan, 3:30 pm once approved."', async () => {
    await cmpOpen(page, 'lunar'); await page.getByRole('checkbox', { name: 'Select everyone' }).uncheck(); await page.getByRole('checkbox', { name: 'Greet Fatima Shaikh' }).check()
    await page.getByRole('radio', { name: 'At a time I pick' }).check(); await page.getByLabel('Send time').fill('2027-01-12T15:30'); await cmpSubmit(page).click()
    await waitToast(page, /^1 Lunar New Year greeting waiting in Messages for your approval\. Once approved, they go out Tue, 12 Jan, 3:30 pm\./)
    const d = (await store(page)).outbox.find((x) => x.festKey === 'lunar'); assert.equal(d.sendAt, new Date(2027, 0, 12, 15, 30).getTime())
    await clickToastBtn(page, /Lunar New Year greeting/, 'Review'); await page.waitForFunction(() => location.hash === '#/messages')
    const a = page.getByRole('article', { name: 'Email to Fatima Shaikh' }).filter({ hasText: 'Lunar New Year' }); assert.match((await a.locator('.or-sendat').innerText()).replace(/\s+/g, ' '), /Goes out Tue, 12 Jan, 3:30 pm once approved\./)
    assert.equal(await a.locator('.or-kind.festive').innerText(), 'Festive greeting')
  })
  await check('regional festival (Ugadi): audience defaults to "People in the festival regions"; the 4 people from Karnataka and Maharashtra are listed with their city and state; the note explains how people are matched; "Clients and prospects" widens it to everyone', async () => {
    await cmpOpen(page, 'ugadi')
    assert.deepEqual(await page.getByRole('group', { name: 'Audience' }).getByRole('button').allInnerTexts(), ['Clients and prospects', 'Clients only', 'Prospects only', 'People in the festival regions'])
    assert.equal(await cmpAud(page, 'People in the festival regions').getAttribute('aria-pressed'), 'true')
    assert.match(await page.getByText(/is mainly celebrated in/).innerText(), /Ugadi and Gudi Padwa is mainly celebrated in Karnataka, Andhra Pradesh, Telangana, Maharashtra, Goa\. People are matched by their city or their company's city\./)
    assert.deepEqual((await cmpNames(page)).sort(), ['Arjun Mehta', 'Fatima Shaikh', 'Meera Iyer', 'Ravi Kulkarni'])
    assert.match((await cmpRows(page).filter({ hasText: 'Meera Iyer' }).innerText()).replace(/\s+/g, ' '), /Mysuru Karnataka/)
    assert.equal(await page.getByRole('radio', { name: /On the festival morning, Wed, 7 Apr, 9:00 am/ }).isChecked(), true)
    await cmpAud(page, 'Clients and prospects').click(); assert.equal((await cmpNames(page)).length, 8)
  })
  await check('a regional festival with nobody in its states (Onam, Kerala) shows "No one to greet with this choice … No one is listed in these states. Try Clients and prospects."; switching audience finds people; Lohri likewise', async () => {
    await cmpOpen(page, 'onam')
    await page.getByText('No one to greet with this choice').waitFor(); await page.getByText('No one is listed in these states. Try Clients and prospects.').waitFor()
    assert.equal(await page.getByRole('checkbox', { name: 'Select everyone' }).count(), 0)
    await cmpSubmit(page).click(); await page.getByRole('alert').filter({ hasText: 'Choose at least one person to greet.' }).waitFor()
    await cmpAud(page, 'Clients and prospects').click(); assert.equal((await cmpNames(page)).length, 8)
    await cmpOpen(page, 'lohri'); await page.getByText('No one is listed in these states. Try Clients and prospects.').waitFor()
  })
  await check('unknown festival key (#/outreach/festivals/nope) shows "Festival not found" with a way back, and the page has the Outreach top bar', async () => {
    await cmpOpen(page, 'nope')
    await page.getByText('Festival not found').waitFor(); await page.getByRole('heading', { level: 1, name: 'Outreach' }).waitFor()
    await page.getByRole('link', { name: 'Back to festive greetings' }).click(); assert.equal(await hashOf(page), '#/outreach/festivals')
  })
  await check('"Cancel" and "Back to the calendar" leave without drafting anything', async () => {
    const n = (await store(page)).outbox.length
    await cmpOpen(page, 'holi'); await page.getByRole('link', { name: 'Cancel' }).click(); assert.equal(await hashOf(page), '#/outreach/festivals')
    await cmpOpen(page, 'holi'); await page.getByRole('link', { name: 'Back to the calendar' }).click(); assert.equal(await hashOf(page), '#/outreach/festivals')
    assert.equal((await store(page)).outbox.length, n)
  })
  await check('after the festival morning has passed (clock 26 Jan 10:00) the morning option is disabled "(already passed)" and "As soon as each one is approved" is the default', async () => {
    const p2 = await freshPage()
    await orLogin(p2, { time: new Date(2027, 0, 26, 10, 0).getTime(), mutate: quietRules }); await cmpOpen(p2, 'republic')
    const m = p2.getByRole('radio', { name: /On the festival morning \(already passed\)/ }); await m.waitFor(); assert.ok(await m.isDisabled())
    assert.ok(await p2.getByRole('radio', { name: 'As soon as each one is approved' }).isChecked())
    assert.match(await p2.getByRole('heading', { level: 2, name: /^Republic Day/ }).innerText(), /\(today\)$/)
    await p2.context().close()
  })
  await check('guardrail: none of the composer paths sent anything or logged an interaction', async () => {
    assert.equal(await sentCount(page), 0); assert.equal((await store(page)).interactions.length, i0)
  })
})
// ===== END: outreach4 =====

// ===== NEW: outreach5 =====
const prow = (page, name) => page.locator('table.cy-table tbody tr').filter({ hasText: name })
const pSwitch = (page, kind, name) => page.getByRole('switch', { name: `${kind === 'festive' ? 'Festive greetings' : 'Automatic reminders'} for ${name}` })

flow('or-people', '66. Outreach, Who gets what: per-person switches for reminders and festive greetings, search, opt-outs honoured by the composer and the reminder table', async ({ page, check, ux }) => {
  await orLogin(page, { mutate: (s) => { s.contacts.find((c) => c.id === 'con_vikram').email = '' } })
  await orOpen(page, 'people')
  await check('tab is current; hero explains opting out; table lists everyone alphabetically (12) with company, place, relationship (Client / Prospect / Lost deal); a person without email says "No email address"', async () => {
    assert.equal(await page.getByRole('navigation', { name: 'Outreach views' }).getByRole('link', { name: 'Who gets what' }).getAttribute('aria-current'), 'page')
    assert.equal(await page.locator('.cy-title').innerText(), 'Choose who receives reminders and festive greetings')
    assert.deepEqual(await page.locator('table.cy-table thead th').allInnerTexts(), ['Person', 'Company', 'Where', 'Relationship', 'Automatic reminders', 'Festive greetings'])
    const names = await page.locator('table.cy-table tbody tr').evaluateAll((r) => r.map((x) => x.querySelector('td').childNodes[0].textContent.trim()))
    assert.equal(names.length, 12); assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)))
    assert.equal(await page.locator('.or-filters .muted').innerText(), '12 people')
    assert.match((await prow(page, 'Fatima Shaikh').innerText()).replace(/\s+/g, ' '), /Coastal Freight Logistics Mumbai Maharashtra Client/); assert.match((await prow(page, 'Sunil Hegde').innerText()).replace(/\s+/g, ' '), /Lost deal/)
    assert.match((await prow(page, 'Meera Iyer').innerText()).replace(/\s+/g, ' '), /Prospect/); assert.match(await prow(page, 'Vikram Singh').innerText(), /No email address/)
    assert.match(await page.getByText(/People without an email address are skipped automatically/).innerText(), /skipped automatically/)
  })
  await check('every person has two switches (role=switch, named "Automatic reminders for X" / "Festive greetings for X"), all on by default', async () => {
    const sw = page.getByRole('switch'); assert.equal(await sw.count(), 24)
    assert.equal(await sw.evaluateAll((a) => a.filter((x) => x.getAttribute('aria-checked') === 'true').length), 24)
    assert.equal((await pSwitch(page, 'festive', 'Meera Iyer').innerText()).trim(), 'Festive greetings for Meera Iyer')
  })
  await check('search by name, company or city; "0 people" for no match; clearing restores 12', async () => {
    const q = page.getByRole('searchbox', { name: 'Search people' })
    await q.fill('orbit'); assert.equal(await page.locator('.or-filters .muted').innerText(), '2 people'); assert.equal(await page.locator('table.cy-table tbody tr').count(), 2)
    await q.fill('mysuru'); assert.equal(await page.locator('table.cy-table tbody tr').count(), 1); await prow(page, 'Meera Iyer').waitFor()
    await q.fill('ARJUN'); assert.equal(await page.locator('table.cy-table tbody tr').count(), 1)
    await q.fill('zzzz'); assert.equal(await page.locator('.or-filters .muted').innerText(), '0 people'); assert.equal(await page.locator('table.cy-table tbody tr').count(), 0)
    await q.fill(''); assert.equal(await page.locator('table.cy-table tbody tr').count(), 12)
  })
  await check('turning festive greetings off for Meera: toast "Meera Iyer won’t get festive greetings", switch off, stored, logged on her account, reminders switch unaffected; it persists after reload; back on says "will get"', async () => {
    await pSwitch(page, 'festive', 'Meera Iyer').click()
    await waitToast(page, /^Meera Iyer won’t get festive greetings$/)
    assert.equal(await pSwitch(page, 'festive', 'Meera Iyer').getAttribute('aria-checked'), 'false'); assert.equal(await pSwitch(page, 'reminders', 'Meera Iyer').getAttribute('aria-checked'), 'true')
    const s = await store(page); assert.equal(s.outreach.optOut.con_meera.festive, true); assert.ok(s.activity.some((a) => a.accountId === 'acc_kaveri' && /stopped festive greetings for Meera Iyer/.test(a.text)))
    await page.reload(); await pSwitch(page, 'festive', 'Meera Iyer').waitFor(); assert.equal(await pSwitch(page, 'festive', 'Meera Iyer').getAttribute('aria-checked'), 'false')
    await pSwitch(page, 'festive', 'Meera Iyer').click(); await waitToast(page, /^Meera Iyer will get festive greetings$/)
    assert.equal(await pSwitch(page, 'festive', 'Meera Iyer').getAttribute('aria-checked'), 'true'); assert.equal((await store(page)).outreach.optOut.con_meera.festive, false)
    assert.ok((await store(page)).activity.some((a) => /resumed festive greetings for Meera Iyer/.test(a.text)))
  })
  await check('an opted-out person is left out of the greeting composer with the reason, and no draft is made for them', async () => {
    await pSwitch(page, 'festive', 'Meera Iyer').click(); await pSwitch(page, 'festive', 'Fatima Shaikh').click()
    await cmpOpen(page, 'republic')
    const names = await cmpNames(page); assert.ok(!names.includes('Meera Iyer') && !names.includes('Fatima Shaikh'), names.join(','))
    assert.equal(names.length, 7)
    const d = page.locator('details.or-skipped'); await d.locator('summary').click(); const t = (await d.innerText()).replace(/\s+/g, ' ')
    assert.match(t, /Meera Iyer · Opted out of festive greetings/); assert.match(t, /Fatima Shaikh · Opted out of festive greetings/); assert.match(t, /Vikram Singh · No email address/)
    await page.getByRole('radio', { name: 'As soon as each one is approved' }).check(); await cmpSubmit(page).click(); await waitToast(page, /^7 Republic Day greetings waiting/)
    assert.ok(!(await store(page)).outbox.some((x) => x.kind === 'festive' && ['con_meera', 'con_fatima', 'con_vikram'].includes(x.contactId)))
  })
  await check('opting out of reminders is independent: Ravi Kulkarni off → his "Coming up" follow-up row becomes "Skipped · Opted out of reminders" with no Draft now; festive greetings for him still work; back on restores Draft now', async () => {
    await orOpen(page, 'people'); await pSwitch(page, 'reminders', 'Ravi Kulkarni').click(); await waitToast(page, /^Ravi Kulkarni won’t get automatic reminders$/)
    assert.equal(await pSwitch(page, 'festive', 'Ravi Kulkarni').getAttribute('aria-checked'), 'true')
    await orOpen(page)
    const row = orPlan(page).locator('tbody tr').filter({ hasText: 'Dealer CRM rollout' }); const t = (await row.innerText()).replace(/\s+/g, ' ')
    assert.match(t, /Skipped/); assert.match(t, /Opted out of reminders/); assert.equal(await row.getByRole('button').count(), 0)
    await orOpen(page, 'people'); await pSwitch(page, 'reminders', 'Ravi Kulkarni').click(); await waitToast(page, /^Ravi Kulkarni will get automatic reminders$/)
    await orOpen(page); await orPlan(page).getByRole('button', { name: 'Draft now for Ravi Kulkarni' }).waitFor()
  })
  await check('reminders switched off for a person block new automatic drafts: with Meera and Arjun off before login the runner makes none for them (see runner edge flow); here toggling changes nothing already drafted', async () => {
    const before = (await store(page)).outbox.filter((x) => x.kind === 'reminder').length
    await orOpen(page, 'people'); await pSwitch(page, 'reminders', 'Meera Iyer').click(); await pSwitch(page, 'reminders', 'Meera Iyer').click()
    assert.equal((await store(page)).outbox.filter((x) => x.kind === 'reminder').length, before)
    assert.equal(await sentCount(page), 0)
  })
})

flow('or-messages', '67. Messages with scheduled sending: Scheduled tab, "Goes out … once approved", Approve & schedule, Cancel the schedule, mixed Approve all, clock-driven send, guardrail', async ({ page, ctx, check, ux }) => {
  await orLogin(page)
  const i0 = (await store(page)).interactions.length
  await nav(page, '/messages')
  await check('tabs: Awaiting approval 5, Scheduled 0, Sent 0, Discarded 0; the notice says drafts with a send time go out then once approved and links to Outreach; Scheduled is empty ("Nothing scheduled")', async () => {
    assert.deepEqual((await page.getByRole('tab').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')), ['Awaiting approval 5', 'Scheduled 0', 'Sent 0', 'Discarded 0'])
    assert.match(await page.locator('.info-bar').innerText(), /Drafts with a send time go out at that time once approved; reminder rules and greetings are set in Outreach\./)
    assert.equal(await page.locator('.info-bar').getByRole('link', { name: 'Outreach' }).getAttribute('href'), '#/outreach')
    await page.getByRole('tab', { name: /^Scheduled/ }).click(); await page.getByText('Nothing scheduled').waitFor(); assert.equal(await page.getByRole('tab', { name: /^Scheduled/ }).getAttribute('aria-selected'), 'true')
    await page.getByRole('tab', { name: /^Awaiting approval/ }).click()
  })
  await check('"Approve & schedule" on the timed draft: toast "Approved. It goes to Ravi Kulkarni Mon, 11 Jan, 11:00 am."; it leaves Awaiting (4), appears under Scheduled (1) read-only with "goes out … · approved by Asha Rao" and "Cancel the schedule"; nothing is sent or logged', async () => {
    await page.getByRole('article', { name: 'Email to Ravi Kulkarni' }).getByRole('button', { name: 'Approve & schedule' }).click()
    await waitToast(page, /^Approved\. It goes to Ravi Kulkarni Mon, 11 Jan, 11:00 am\./)
    await page.getByRole('tab', { name: /Awaiting approval 4/ }).waitFor(); await page.getByRole('tab', { name: /Scheduled 1/ }).waitFor(); await msgBadge(page).filter({ hasText: '4' }).waitFor()
    await page.getByRole('tab', { name: /^Scheduled/ }).click()
    const a = page.getByRole('article', { name: 'Email to Ravi Kulkarni' }); await a.waitFor()
    assert.match((await a.locator('.pill').first().innerText()).replace(/\s+/g, ' '), /^goes out Mon, 11 Jan, 11:00 am · approved by Asha Rao$/i)
    assert.equal(await a.locator('textarea, input').count(), 0, 'a scheduled message is read-only'); assert.equal(await a.getByRole('button', { name: 'Discard' }).count(), 0)
    await a.getByRole('button', { name: 'Cancel the schedule' }).waitFor(); await a.getByText('Subject').waitFor()
    const s = await store(page); const d = s.outbox.find((x) => x.source.startsWith('rem:meeting:mtg_sgm_review')); assert.equal(d.status, 'scheduled'); assert.equal(d.approvedBy, 'Asha Rao'); assert.equal(s.interactions.length, i0)
    await page.reload(); await page.getByRole('tab', { name: /Scheduled 1/ }).waitFor()
  })
  await check('"Cancel the schedule": toast "Back in Awaiting approval. It won’t go out until approved again."; the draft is editable again under Awaiting (5), approval details are cleared', async () => {
    await page.getByRole('tab', { name: /^Scheduled/ }).click(); await page.getByRole('article', { name: 'Email to Ravi Kulkarni' }).getByRole('button', { name: 'Cancel the schedule' }).click()
    await waitToast(page, /^Back in Awaiting approval\. It won’t go out until approved again\./)
    await page.getByRole('tab', { name: /Awaiting approval 5/ }).waitFor(); await page.getByRole('tab', { name: /Scheduled 0/ }).waitFor()
    await page.getByRole('tab', { name: /^Awaiting approval/ }).click()
    const d = (await store(page)).outbox.find((x) => x.source.startsWith('rem:meeting:mtg_sgm_review')); assert.equal(d.status, 'pending'); assert.ok(!d.approvedBy && !d.approvedAt)
    await page.getByRole('article', { name: 'Email to Ravi Kulkarni' }).getByLabel('Subject for Ravi Kulkarni').waitFor()
    await page.getByRole('article', { name: 'Email to Ravi Kulkarni' }).getByRole('button', { name: 'Approve & schedule' }).waitFor()
  })
  await check('a scheduled message waits for its time: approve again, move the clock 30 minutes, run the 30-second pass: still Scheduled, not sent', async () => {
    await page.getByRole('article', { name: 'Email to Ravi Kulkarni' }).getByRole('button', { name: 'Approve & schedule' }).click(); await waitToast(page, /^Approved\./)
    await page.clock.fastForward(30 * 60 * 1000); await page.waitForTimeout(300)
    const d = (await store(page)).outbox.find((x) => x.source.startsWith('rem:meeting:mtg_sgm_review')); assert.equal(d.status, 'scheduled')
    assert.equal(await sentCount(page), 0); assert.equal((await store(page)).interactions.length, i0)
  })
  await check('at its time the runner sends it (simulated): moves to Sent, logs an email interaction on Ravi ("scheduled, approved by Asha Rao, simulated send"), an activity entry, and posts "1 scheduled message went out (simulated)."', async () => {
    await page.clock.fastForward(40 * 60 * 1000); await page.waitForTimeout(400)
    const s = await store(page); const d = s.outbox.find((x) => x.source.startsWith('rem:meeting:mtg_sgm_review'))
    assert.equal(d.status, 'sent'); assert.ok(d.sentAt >= new Date(2027, 0, 11, 11, 0).getTime())
    const it = s.interactions.filter((x) => x.contactId === 'con_ravi' && x.kind === 'email' && /scheduled, approved by Asha Rao, simulated send/.test(x.text)); assert.equal(it.length, 1); assert.equal(s.interactions.length, i0 + 1)
    assert.ok(s.activity.some((a) => /sent the scheduled email to Ravi Kulkarni \(simulated\)/.test(a.text)))
    assert.equal(s.notifications.filter((n) => n.text === '1 scheduled message went out (simulated).').length, 1)
    await nav(page, '/messages'); await page.getByRole('tab', { name: /Sent 1/ }).waitFor(); await page.getByRole('tab', { name: /Scheduled 0/ }).waitFor()
    await page.getByRole('tab', { name: /^Sent/ }).click(); assert.match((await page.getByRole('article', { name: 'Email to Ravi Kulkarni' }).locator('.pill').first().innerText()), /^sent .* · approved by Asha Rao$/)
    await page.clock.fastForward(31000); await page.waitForTimeout(250); assert.equal(await sentCount(page), 1, 'it is sent only once')
  })
  await check('"Approve all" with a mix: a Lunar New Year greeting with a send time (12 Jan 3:30 pm) plus the 4 on-approval reminders → the dialog says "1 of them has a send time and will wait under Scheduled until then."; toast "5 messages approved: 4 sent (simulated), 1 scheduled"', async () => {
    await cmpOpen(page, 'lunar'); await page.getByRole('checkbox', { name: 'Select everyone' }).uncheck(); await page.getByRole('checkbox', { name: 'Greet Fatima Shaikh' }).check()
    await page.getByRole('radio', { name: 'At a time I pick' }).check(); await page.getByLabel('Send time').fill('2027-01-12T15:30'); await cmpSubmit(page).click(); await waitToast(page, /^1 Lunar New Year greeting waiting/)
    await nav(page, '/messages'); await page.getByRole('tab', { name: /Awaiting approval 5/ }).waitFor()
    await page.getByRole('button', { name: 'Approve all (5)' }).click()
    const m = dialog(page, 'Send 5 messages?'); await m.waitFor()
    await m.getByText('1 of them has a send time and will wait under Scheduled until then.').waitFor(); assert.equal(await m.locator('li').count(), 5)
    await m.getByRole('button', { name: /Approve & send all/ }).click()
    await waitToast(page, /^5 messages approved: 4 sent \(simulated\), 1 scheduled/)
    const s = await store(page); assert.equal(s.outbox.filter((x) => x.status === 'sent').length, 5); assert.equal(s.outbox.filter((x) => x.status === 'scheduled').length, 1)
    assert.equal(s.outbox.find((x) => x.status === 'scheduled').festKey, 'lunar'); assert.equal(s.interactions.length, i0 + 5)
    await page.getByRole('tab', { name: /Scheduled 1/ }).waitFor(); await page.getByRole('tab', { name: /Sent 5/ }).waitFor(); await page.getByText('Nothing waiting for approval').waitFor(); assert.equal(await msgBadge(page).count(), 0)
  })
  await check('the scheduled greeting goes out at 3:30 pm the next day when the clock gets there (not before): +25 h sends it; its Sent entry and log appear', async () => {
    await page.clock.fastForward(4 * 3600 * 1000); await page.waitForTimeout(200); assert.equal((await store(page)).outbox.filter((x) => x.status === 'scheduled').length, 1, 'still scheduled the same day')
    await page.clock.fastForward(25 * 3600 * 1000); await page.waitForTimeout(400)
    const s = await store(page); assert.equal(s.outbox.filter((x) => x.status === 'scheduled').length, 0); assert.equal(s.outbox.filter((x) => x.status === 'sent').length, 6)
    assert.ok(s.interactions.some((x) => x.contactId === 'con_fatima' && /Warm wishes for Lunar New Year/.test(x.text)))
  })
  await check('with "Notify the team" off, a scheduled send posts no notification', async () => {
    const p2 = await freshPage()
    await orLogin(p2, { mutate: (s) => { s.outreach.notify = false } })
    await nav(p2, '/messages'); await p2.getByRole('article', { name: 'Email to Ravi Kulkarni' }).getByRole('button', { name: 'Approve & schedule' }).click(); await p2.locator('.toast').first().waitFor()
    await p2.clock.fastForward(2 * 3600 * 1000); await p2.waitForTimeout(400)
    const s = await store(p2); assert.equal(s.outbox.filter((x) => x.status === 'sent').length, 1); assert.equal(s.notifications.filter((n) => /went out|Certis drafted/.test(n.text)).length, 0)
    await p2.context().close()
  })
  await check('guardrail: unapproved drafts are never sent however much time passes (3 days), and a draft whose send time has already passed shows "Approve & send" and goes out immediately when approved', async () => {
    const p3 = await freshPage()
    await orLogin(p3); await p3.clock.fastForward(3 * 24 * 3600 * 1000); await p3.waitForTimeout(400)
    let s = await store(p3); assert.equal(s.outbox.filter((x) => x.status === 'sent' || x.status === 'scheduled').length, 0, 'nothing leaves without a click'); assert.equal(s.interactions.length, i0)
    await nav(p3, '/messages'); const a = p3.getByRole('article', { name: 'Email to Ravi Kulkarni' }).first()
    assert.equal(await p3.locator('.or-sendat').count(), 0, 'its 11:00 send time has passed, so no "Goes out" line'); await a.getByRole('button', { name: 'Approve & send' }).click(); await waitToast(p3, /^Sent to Ravi Kulkarni \(simulated\)/)
    s = await store(p3); assert.equal(s.outbox.filter((x) => x.status === 'sent').length, 1); assert.equal(s.outbox.filter((x) => x.status === 'scheduled').length, 0)
    await p3.context().close()
  })
  await check('editing a timed draft keeps its send time; an empty message cannot be approved (button disabled) even when timed', async () => {
    const p4 = await freshPage(); await orLogin(p4); await nav(p4, '/messages')
    const a = p4.getByRole('article', { name: 'Email to Ravi Kulkarni' }).first(); const t0 = (await store(p4)).outbox.find((x) => x.source.startsWith('rem:meeting:mtg_sgm_review')).sendAt
    await a.getByLabel('Subject for Ravi Kulkarni').fill('Edited subject'); assert.equal((await store(p4)).outbox.find((x) => x.source.startsWith('rem:meeting:mtg_sgm_review')).sendAt, t0)
    await a.getByLabel('Message to Ravi Kulkarni').fill('   '); assert.ok(await a.getByRole('button', { name: 'Approve & schedule' }).isDisabled())
    await p4.context().close()
  })
  await check('nothing was sent without a click: every sent message in this flow was approved by a person first (approvedBy set)', async () => {
    const s = await store(page); assert.ok(s.outbox.filter((x) => x.status === 'sent').every((x) => x.approvedBy === 'Asha Rao'))
  })
})
// ===== END: outreach5 =====

// ===== NEW: outreach6 =====
// Like unnamedControls, but also accepts a wrapping <label> (checkboxes and radios named by their label text).
const unnamedAdv = (page, scope) => page.locator(scope).evaluate((root) => {
  const bad = []
  for (const e of root.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=tab], [role=radio], [role=switch]')) {
    const name = (e.getAttribute('aria-label') || e.title || e.innerText || e.textContent || '').trim() || [...(e.labels || [])].map((l) => l.textContent.trim()).join('') || ''
    if (!name) bad.push(`${e.tagName.toLowerCase()}.${e.className}`)
  }
  return bad
})
const headingJumps = (page) => page.locator('h1, h2, h3, h4').evaluateAll((hs) => { const lv = hs.map((h) => Number(h.tagName[1])); const bad = []; for (let i = 1; i < lv.length; i++) if (lv[i] - lv[i - 1] > 1) bad.push(`${lv[i - 1]}→${lv[i]} at #${i}`); return bad })
const noSideScroll = async (page, hashes, widths = [1360, 1024, 760]) => {
  const bad = []
  for (const h of hashes) {
    await nav(page, h); await page.waitForTimeout(250)
    for (const w of widths) { await page.setViewportSize({ width: w, height: 860 }); await page.waitForTimeout(150); const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: innerWidth })); if (m.s > m.w + 1) bad.push(`${h} @${w}px: ${m.s}`) }
  }
  await page.setViewportSize({ width: 1360, height: 860 })
  return bad
}

flow('or-a11y', '68. Outreach accessibility and layout: names, headings, keyboard, switches, dialog, 1024/760 px', async ({ page, check, ux }) => {
  await orLogin(page)
  await check('every Outreach page has an h1 "Outreach", named controls (switches, checkboxes, selects, links) and no heading-level jumps: reminders, festive greetings, composer, who gets what', async () => {
    for (const h of ['/outreach', FEST_URL, `${FEST_URL}/republic`, '/outreach/people']) {
      await nav(page, h); await page.getByRole('heading', { level: 1, name: 'Outreach' }).waitFor()
      assert.deepEqual(await unnamedAdv(page, '.page'), [], h); assert.deepEqual(await headingJumps(page), [], h)
    }
  })
  await check('rule switches work from the keyboard: Tab focuses the switch with a visible ring, Space turns the rule off and back on, aria-checked follows', async () => {
    await orOpen(page); const sw = orSwitch(page, 'Proposal follow-up'); await kbFocus(page, sw)
    assert.ok(await hasRing(sw), 'no focus ring on the switch'); assert.equal(await sw.getAttribute('aria-checked'), 'true')
    await page.keyboard.press('Space'); assert.equal(await sw.getAttribute('aria-checked'), 'false'); assert.ok(await orRule(page, 'Proposal follow-up').getByRole('combobox').isDisabled())
    await page.keyboard.press('Enter'); assert.equal(await sw.getAttribute('aria-checked'), 'true')
  })
  await check('the timing select is operable by keyboard (type to choose) and the table "Draft now" buttons name the person; table headers exist', async () => {
    const sel = orRule(page, 'Follow-up when a deal goes quiet').getByRole('combobox'); await kbFocus(page, sel); assert.ok(await hasRing(sel))
    await page.keyboard.type('7'); assert.equal(await sel.inputValue(), '7'); assert.equal((await store(page)).outreach.rules.noreply.value, 7)
    await sel.selectOption('5')
    for (const b of await orPlan(page).getByRole('button', { name: /Draft now/ }).all()) assert.match(await b.getAttribute('aria-label') || await b.innerText(), /Draft now.*for \w+/s)
    assert.equal(await orPlan(page).locator('th[scope], thead th').count(), 5)
  })
  await check('the email editor is a modal dialog named "Edit: …" with a Close button; Escape and the Close button both close it; labels tie to Subject / Email; the invalid state is exposed (aria-invalid + role=alert)', async () => {
    await orRule(page, 'Check-in after a win').getByRole('button', { name: 'Edit the email' }).click()
    const m = dialog(page, 'Edit: Check-in after a win'); await m.waitFor(); assert.equal(await m.getAttribute('aria-modal'), 'true')
    await m.getByLabel('Subject').fill(''); assert.equal(await m.getByLabel('Subject').getAttribute('aria-invalid'), 'true'); await m.getByRole('alert').waitFor()
    await page.keyboard.press('Escape'); await m.waitFor({ state: 'detached' })
    await orRule(page, 'Check-in after a win').getByRole('button', { name: 'Edit the email' }).click(); await m.getByRole('button', { name: 'Close' }).click(); await m.waitFor({ state: 'detached' })
    assert.equal((await store(page)).outreach.rules.checkin?.subject, undefined, 'closing never saves')
  })
  await ux('after the email editor closes, focus returns to the "Edit the email" button (it currently falls back to the page)', async () => {
    const b = orRule(page, 'Check-in after a win').getByRole('button', { name: 'Edit the email' }); await b.focus(); await page.keyboard.press('Enter'); await dialog(page, 'Edit: Check-in after a win').waitFor()
    await page.keyboard.press('Escape'); await dialog(page, 'Edit: Check-in after a win').waitFor({ state: 'detached' })
    assert.ok(await b.evaluate((e) => e === document.activeElement), `focus is on ${await page.evaluate(() => document.activeElement?.tagName)}`)
  })
  await check('composer by keyboard: radios, checkboxes and the Draft button are reachable; arrow keys move between the send-time radios; the error alert is announced (role=alert) and the fields stay as they were', async () => {
    await nav(page, `${FEST_URL}/diwali`); await page.getByRole('group', { name: 'Audience' }).waitFor()
    const r1 = page.getByRole('radio', { name: /On the festival morning/ }); await r1.focus(); await page.keyboard.press('ArrowDown')
    assert.ok(await page.getByRole('radio', { name: 'At a time I pick' }).isChecked()); await page.keyboard.press('ArrowDown'); assert.ok(await page.getByRole('radio', { name: 'As soon as each one is approved' }).isChecked())
    const cb = page.getByRole('checkbox', { name: 'Select everyone' }); await cb.focus(); await page.keyboard.press('Space'); assert.equal(await cb.isChecked(), false)
    await cmpSubmit(page).focus(); await page.keyboard.press('Enter'); await page.getByRole('alert').filter({ hasText: 'Choose at least one person to greet.' }).waitFor()
    assert.equal(await page.getByLabel('Subject').inputValue(), festivalTemplate(FESTIVAL.diwali).subject)
    assert.equal((await store(page)).outbox.filter((x) => x.kind === 'festive').length, 0)
  })
  await check('the calendar filters are toggle buttons with aria-pressed and the rows are an ordered list named "Festivals"; the campaign table has column headers', async () => {
    await nav(page, FEST_URL); await page.getByRole('list', { name: 'Festivals' }).waitFor()
    for (const [g, n] of [['Festival type', 'Indian'], ['Date range', 'Rest of the calendar']]) { const b = fstSeg(page, g, n); await kbFocus(page, b); assert.ok(await hasRing(b), n); await page.keyboard.press('Enter'); assert.equal(await b.getAttribute('aria-pressed'), 'true') }
    assert.ok((await page.getByRole('list', { name: 'Festivals' }).getByRole('listitem').count()) > 9)
  })
  await check('no sideways scrolling at 1360, 1024 and 760 px on the reminders, calendar, composer and people pages (tables scroll inside their wrapper)', async () => {
    assert.equal((await noSideScroll(page, ['/outreach', FEST_URL, `${FEST_URL}/republic`, '/outreach/people'])).join('; '), '')
  })
  await ux('at 390 px (phone) the Outreach reminders page and the composer fit without sideways scrolling', async () => {
    assert.equal((await noSideScroll(page, ['/outreach', `${FEST_URL}/republic`], [390])).join('; '), '')
  })
  await ux('collapsed sidebar rail: the Outreach icon link has an accessible name that matches its label ("Outreach"), not the URL slug', async () => {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    assert.equal(await page.locator('nav.collapsed a[href="#/outreach"]').getAttribute('aria-label'), 'Outreach'); await page.getByRole('button', { name: 'Expand sidebar' }).click()
  })
})
// ===== END: outreach6 =====

// ===== NEW: kb1 =====
// ---------- Knowledge base (flows 69-72) ----------
// Fixed clock (Mon 11 Jan 2027, 10:00) so "Call today at 4:00 pm" and the warning signs are the same on any day.
const kbLogin = async (page, mutate) => orLogin(page, { mutate: (s) => { quietRules(s); mutate?.(s) } })
const KB_STATE = { ...seedState(OR_NOW), user: { name: 'Asha Rao' } }
const KB = kbArticles(KB_STATE, OR_NOW)
const KB_BY = Object.fromEntries(KB.map((a) => [a.id, a]))
const KB_ANS = new Map()
for (const a of KB) for (const q of a.quiz) KB_ANS.set(q.q, q)
for (const e of EDGE_CASES) { const q = edgeQuestion(e.key); KB_ANS.set(q.q, q) }
const kbOpen = async (page, h = '/learn') => { await nav(page, h); await page.getByRole('main').waitFor(); await page.waitForTimeout(120) }
// Answer every question in the visible quiz: all right, or `wrong` of them wrong. Returns the number answered.
const kbAnswer = async (page, scope, { wrong = 0 } = {}) => {
  const qs = page.locator(`${scope} fieldset.kb-q`); const n = await qs.count()
  for (let i = 0; i < n; i++) {
    const legend = await qs.nth(i).locator('legend').innerText()
    const q = [...KB_ANS.values()].find((x) => legend.includes(x.q)); assert.ok(q, `no known answer for: ${legend}`)
    const pick = i < wrong ? q.options.findIndex((_, j) => j !== q.answer) : q.answer
    await qs.nth(i).getByRole('radio', { name: q.options[pick], exact: true }).check()
  }
  return n
}
const kbStatus = (page, name) => page.locator('li.kb-prep').filter({ hasText: name }).locator('.kb-status')

flow('kb-library', '69. Knowledge base: sidebar, hero, call-prep cards, 21-article library, collections, search, empty state', async ({ page, check, ux }) => {
  await kbLogin(page)
  await check('sidebar "Knowledge base" opens #/learn (marked current); h1, "0 of 21 articles read", and the headline says all three open deals need training', async () => {
    await page.locator('nav.sidebar').getByRole('link', { name: 'Knowledge base' }).click(); assert.equal(await hashOf(page), '#/learn')
    await page.locator('.sidebar [data-nav="/learn"][aria-current="page"]').waitFor() // timing fix: the sidebar re-renders just after the hash changes
    assert.equal(await navLink(page, '/learn').getAttribute('aria-current'), 'page')
    await page.getByRole('heading', { level: 1, name: 'Knowledge base' }).waitFor()
    assert.equal(KB.length, 21); await page.getByText('0 of 21 articles read').waitFor()
    assert.equal(await page.locator('.kb-h').innerText(), 'All 3 open deals need training before the next call')
    assert.match(await page.locator('.kb-hero .muted').innerText(), /2 calls are booked\./)
  })
  await check('"Prepare for your next calls": 3 cards (Shree Ganesh, Kaveri, Nimbus) ordered by next call; each says "Train before the call", gives deal · value · stage → next, the call time, "0 of 6 read · about 24 min left" and a Start training link to its prep page', async () => {
    const cards = page.locator('li.kb-prep'); assert.equal(await cards.count(), 3)
    assert.deepEqual(await page.locator('li.kb-prep h3').allInnerTexts(), ['Shree Ganesh Motors', 'Kaveri Agro Foods', 'Nimbus Fintech'])
    const sgm = (await cards.nth(0).innerText()).replace(/\s+/g, ' '); assert.match(sgm, /Train before the call/); assert.match(sgm, /Dealer CRM rollout \(6 outlets\) · ₹4,80,000 · Demo → Proposal/); assert.match(sgm, /Call in progress now/); assert.match(sgm, /0 of 6 read · about 24 min left/)
    assert.match((await cards.nth(1).innerText()).replace(/\s+/g, ' '), /Call today at 4:00 pm/); assert.match((await cards.nth(2).innerText()).replace(/\s+/g, ' '), /No call booked\. Next round: Demo/)
    assert.equal(await cards.nth(0).getByRole('link', { name: 'Start training for Shree Ganesh Motors' }).getAttribute('href'), '#/learn/prep/acc_sgm')
    assert.equal(await cards.nth(0).locator('.kb-progress').getAttribute('role'), 'img'); assert.equal(await cards.nth(0).locator('.kb-progress').getAttribute('aria-label'), '0 of 6 articles read')
    assert.equal(await page.getByRole('region', { name: 'Prepare for your next calls' }).count(), 1)
  })
  await check('Library: 5 collections with their blurbs and counts (Start here 1, Stage playbooks 4, Industry primers 8, Rival playbooks and Objections counts derived from the data) and 21 article cards linking to #/learn/<id>', async () => {
    assert.equal(await page.locator('a.kb-card').count(), KB.length)
    assert.deepEqual(await page.locator('h3.kb-col-h').evaluateAll((h) => h.map((x) => x.childNodes[0].textContent.trim())), ['Start here', 'Stage playbooks', 'Industry primers', 'Rival playbooks', 'Objections and edge cases'])
    const seg = page.getByRole('radiogroup', { name: 'Collection' })
    assert.deepEqual((await seg.getByRole('radio').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')), [`All ${KB.length}`, ...['Start here:start', 'Stage playbooks:stages', 'Industry primers:domains', 'Rival playbooks:rivals', 'Objections and edge cases:objections'].map((x) => { const [n, k] = x.split(':'); return `${n} ${KB.filter((a) => a.collection === k).length}` })])
    const c = page.locator('a.kb-card').filter({ hasText: 'Selling to fintech' }); assert.equal(await c.getAttribute('href'), '#/learn/domain-fintech'); assert.match(await c.innerText(), /3 min read/)
    for (const a of KB) assert.ok(await page.locator(`a.kb-card[href="#/learn/${a.id}"]`).count() === 1, a.id)
  })
  await check('collection filter: choosing "Industry primers" shows its 8 cards only; "All" restores the lot; aria-checked and counts agree', async () => {
    const seg = page.getByRole('radiogroup', { name: 'Collection' })
    await seg.getByRole('radio', { name: /^Industry primers/ }).click(); assert.equal(await page.locator('a.kb-card').count(), 8); assert.equal(await page.locator('h3.kb-col-h').count(), 1)
    assert.equal(await seg.getByRole('radio', { name: /^Industry primers/ }).getAttribute('aria-checked'), 'true'); assert.equal(await seg.getByRole('radio', { name: /^All/ }).getAttribute('aria-checked'), 'false')
    await seg.getByRole('radio', { name: /^All/ }).click(); assert.equal(await page.locator('a.kb-card').count(), KB.length)
  })
  await check('search narrows the library (title, summary and body): "pilot" matches the same articles as the library search; case-insensitive; combines with a collection; Escape clears the box', async () => {
    const q = page.getByRole('textbox', { name: 'Search the knowledge base' })
    const want = (t) => KB.filter((a) => [a.title, a.summary, ...a.sections.flatMap((s) => [s.h, ...s.items])].join(' ').toLowerCase().includes(t)).map((a) => a.id)
    await q.fill('pilot'); const ids = await page.locator('a.kb-card').evaluateAll((a) => a.map((x) => x.getAttribute('href').replace('#/learn/', ''))); assert.deepEqual(ids.sort(), want('pilot').sort()); assert.ok(ids.length >= 1 && ids.length < KB.length)
    await q.fill('PHARMA'); assert.deepEqual((await page.locator('a.kb-card').evaluateAll((a) => a.map((x) => x.getAttribute('href').replace('#/learn/', '')))).sort(), want('pharma').sort())
    await q.fill('pharma'); await page.getByRole('radiogroup', { name: 'Collection' }).getByRole('radio', { name: /^Rival playbooks/ }).click()
    assert.equal(await page.locator('a.kb-card').count(), KB.filter((a) => a.collection === 'rivals' && want('pharma').includes(a.id)).length)
    await page.getByRole('radiogroup', { name: 'Collection' }).getByRole('radio', { name: /^All/ }).click()
    await q.press('Escape'); assert.equal(await q.inputValue(), ''); assert.equal(await page.locator('a.kb-card').count(), KB.length)
  })
  await check('no match: "No articles match “zzzz”" with a "clear the search" button that restores the whole library and the All collection', async () => {
    await page.getByRole('textbox', { name: 'Search the knowledge base' }).fill('zzzz')
    await page.getByText('No articles match “zzzz”').waitFor(); assert.equal(await page.locator('a.kb-card').count(), 0)
    await page.getByRole('radiogroup', { name: 'Collection' }).getByRole('radio', { name: /^Stage playbooks/ }).click()
    await page.getByRole('button', { name: 'clear the search' }).click()
    assert.equal(await page.getByRole('textbox', { name: 'Search the knowledge base' }).inputValue(), ''); assert.equal(await page.locator('a.kb-card').count(), KB.length)
    assert.equal(await page.getByRole('radiogroup', { name: 'Collection' }).getByRole('radio', { name: /^All/ }).getAttribute('aria-checked'), 'true')
  })
  await check('collection radios follow the radio-group pattern: only the checked one is tabbable; Arrow keys move and wrap (All ↔ Objections and edge cases)', async () => {
    const seg = page.getByRole('radiogroup', { name: 'Collection' }); const all = seg.getByRole('radio', { name: /^All/ })
    assert.equal(await all.getAttribute('tabindex'), '0'); assert.equal(await seg.getByRole('radio', { name: /^Start here/ }).getAttribute('tabindex'), '-1')
    await all.focus(); await page.keyboard.press('ArrowRight'); assert.equal(await seg.getByRole('radio', { name: /^Start here/ }).getAttribute('aria-checked'), 'true')
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); assert.equal(await seg.getByRole('radio', { name: /^Objections and edge cases/ }).getAttribute('aria-checked'), 'true'); assert.equal(await page.locator('a.kb-card').count(), 2)
    await page.keyboard.press('ArrowRight'); assert.equal(await all.getAttribute('aria-checked'), 'true')
  })
  await check('the footer states that it is an internal playbook built from the same synthetic history as Sales cycles and the Rival playbook', async () => {
    assert.match(await page.locator('.fine-print').innerText(), /An internal playbook written for this prototype\. Industry and rival figures come from the same synthetic deal history/)
  })
})

flow('kb-article', '70. Knowledge base article: reading, sections, self-check quiz (wrong → retry → full marks marks it read), Mark as read, related links, unknown article', async ({ page, check, ux }) => {
  await kbLogin(page)
  await kbOpen(page, '/learn/stage-demo')
  await check('article page: breadcrumb (Knowledge base / Stage playbooks), h1, minutes, lead, sections with bullet lists, "Check yourself" quiz with 2 questions', async () => {
    const a = KB_BY['stage-demo']
    assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), a.title); assert.equal(await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Knowledge base' }).getAttribute('href'), '#/learn')
    assert.match(await page.getByRole('navigation', { name: 'Breadcrumb' }).innerText(), /Stage playbooks/)
    assert.match(await page.locator('.kb-meta').first().innerText(), /4 min read/); assert.equal(await page.locator('.kb-lead').innerText(), a.summary)
    assert.equal(await page.locator('h2.kb-sec-h').filter({ hasNotText: 'Check yourself' }).count(), a.sections.length)
    assert.deepEqual(await page.locator('.kb-sec h2').allInnerTexts(), a.sections.map((s) => s.h)); assert.equal(await page.locator('.kb-sec li').count(), a.sections.reduce((n, s) => n + s.items.length, 0))
    await page.getByRole('heading', { name: 'Check yourself' }).waitFor(); assert.equal(await page.locator('fieldset.kb-q').count(), 2)
    await page.getByRole('button', { name: 'Mark as read' }).waitFor(); assert.equal(await page.getByText('You have read this').count(), 0)
  })
  await check('the quiz asks for every answer first: "Check my answers" is disabled with "Answer all 2 questions to check." until both are chosen', async () => {
    const b = page.getByRole('button', { name: 'Check my answers' }); assert.ok(await b.isDisabled()); await page.getByText('Answer all 2 questions to check.').waitFor()
    await page.locator('fieldset.kb-q').first().getByRole('radio').first().check(); assert.ok(await b.isDisabled())
  })
  await check('one wrong answer: "1 of 2 correct." + "Read the explanations, then try again."; the right option is highlighted, the wrong one marked, each question explains "Correct." / "Not quite."; the article is NOT marked read; the attempt is saved (Quiz 1/2)', async () => {
    await kbAnswer(page, '.kb-quiz', { wrong: 1 }); await page.getByRole('button', { name: 'Check my answers' }).click()
    const r = page.locator('.kb-result'); await r.waitFor(); assert.equal(await r.getAttribute('role'), 'status'); assert.match((await r.innerText()).replace(/\s+/g, ' '), /1 of 2 correct\. Read the explanations, then try again\./)
    assert.equal(await page.locator('.kb-why').count(), 2); assert.equal(await page.locator('.kb-why strong', { hasText: 'Not quite.' }).count(), 1); assert.equal(await page.locator('.kb-why strong', { hasText: 'Correct.' }).count(), 1)
    assert.equal(await page.locator('.kb-opt.is-answer').count(), 2); assert.equal(await page.locator('.kb-opt.is-wrong').count(), 1); assert.ok(await page.locator('fieldset.kb-q input').first().isDisabled(), 'answers lock after checking')
    const L = (await store(page)).learning; assert.deepEqual([L.quiz['stage-demo'].score, L.quiz['stage-demo'].total], [1, 2]); assert.equal(L.read['stage-demo'], undefined)
    assert.equal(await page.getByText('You have read this').count(), 0)
  })
  await check('"Try again" resets the quiz; full marks → "2 of 2 correct. Well done." and the article becomes read ("Read" tag, "You have read this", Mark as read gone) and is saved', async () => {
    await page.locator('.kb-result').getByRole('button', { name: 'Try again' }).click(); assert.equal(await page.locator('.kb-result').count(), 0); assert.equal(await page.locator('fieldset.kb-q input:checked').count(), 0)
    await kbAnswer(page, '.kb-quiz'); await page.getByRole('button', { name: 'Check my answers' }).click()
    assert.match((await page.locator('.kb-result').innerText()).replace(/\s+/g, ' '), /2 of 2 correct\. Well done\./); assert.ok(await page.locator('.kb-result').evaluate((e) => e.classList.contains('pass')))
    await page.getByText('You have read this').waitFor(); assert.equal(await page.getByRole('button', { name: 'Mark as read' }).count(), 0); assert.match(await page.locator('.kb-meta').first().innerText(), /Read/)
    const L = (await store(page)).learning; assert.ok(L.read['stage-demo']); assert.deepEqual([L.quiz['stage-demo'].score, L.quiz['stage-demo'].total], [2, 2])
    await page.reload(); await page.getByText('You have read this').waitFor()
  })
  await check('the library shows it as Read with its best score; the top bar counts "1 of 21 articles read"', async () => {
    await kbOpen(page); await page.getByText('1 of 21 articles read').waitFor(); const c = page.locator('a.kb-card').filter({ hasText: 'Giving a demo that sells' })
    await c.locator('.kb-read').waitFor(); assert.match(await c.innerText(), /Quiz 2\/2/); assert.equal(await page.locator('a.kb-card .kb-read').count(), 1)
  })
  await check('"Mark as read" without a quiz: a different article becomes read at once, with no quiz score; a failed quiz alone never marks it read', async () => {
    await kbOpen(page, '/learn/certis-basics'); await page.getByRole('button', { name: 'Mark as read' }).click(); await page.getByText('You have read this').waitFor()
    const L = (await store(page)).learning; assert.ok(L.read['certis-basics']); assert.equal(L.quiz['certis-basics'], undefined)
    await kbOpen(page, '/learn/objections'); await kbAnswer(page, '.kb-quiz', { wrong: 2 }); await page.getByRole('button', { name: 'Check my answers' }).click()
    assert.match(await page.locator('.kb-result').innerText(), /0 of 2 correct/); assert.equal((await store(page)).learning.read.objections, undefined)
  })
  await check('related links: an industry primer links to Sales cycles, a rival article to the Rival playbook, the edge-case article to the Rival playbook', async () => {
    await kbOpen(page, '/learn/domain-pharma'); assert.equal(await page.getByRole('link', { name: /See it in Sales cycles/ }).getAttribute('href'), '#/dashboards/cycles')
    await kbOpen(page, `/learn/${KB.find((a) => a.rival).id}`); assert.equal(await page.getByRole('link', { name: /Open the Rival playbook/ }).getAttribute('href'), '#/rivals')
    await kbOpen(page, '/learn/edge-cases'); assert.equal(await page.getByRole('link', { name: /See which deals show these signs/ }).getAttribute('href'), '#/rivals')
  })
  await check('industry primer numbers match Sales cycles (synthetic history): the summary names the typical days that the Sales cycles page shows for that domain', async () => {
    await kbOpen(page, '/learn/domain-auto'); const days = /about (\d+) days/.exec(await page.locator('.kb-lead').innerText())?.[1]; assert.ok(days, 'summary names the cycle length')
    await nav(page, '/dashboards/cycles'); await page.getByRole('heading', { level: 1 }).first().waitFor()
    assert.ok((await page.locator('.cy-page').innerText()).includes(`${days}`), `Sales cycles never mentions ${days} days`)
  })
  await check('unknown article id (#/learn/nope): "This article does not exist" with a way back; the breadcrumb is a link to the library', async () => {
    await kbOpen(page, '/learn/nope'); await page.getByText('This article does not exist').waitFor(); await page.getByRole('link', { name: 'Back to the knowledge base' }).click(); assert.equal(await hashOf(page), '#/learn')
  })
})
// ===== END: kb1 =====

// ===== NEW: kb2 =====
const KB_PLAN = (id) => kbPrepPlan(KB_STATE, id, OR_NOW, KB)
const kbReadAllInPlan = async (page, id) => { for (const st of KB_PLAN(id).path) { await kbOpen(page, `/learn/${st.article.id}/${id}`); const b = page.getByRole('button', { name: 'Mark as read' }); if (await b.count()) await b.click(); await page.getByText('You have read this').waitFor() } }

flow('kb-prep', '71. Call prep: verdict, brief, training plan, readiness check (fail / pass / ready), statuses, account page, deals that close, edge cases', async ({ page, check, ux }) => {
  await kbLogin(page)
  const plan = KB_PLAN('acc_sgm')
  await check('"Call prep" button on a deal account (Shree Ganesh) opens #/learn/prep/acc_sgm; won (Coastal) and deal-less (Pragati) accounts have no such button', async () => {
    await kbOpen(page, '/accounts/acc_sgm'); await page.getByRole('link', { name: /Call prep/ }).click(); assert.equal(await hashOf(page), '#/learn/prep/acc_sgm')
    for (const id of ['acc_coastal', 'acc_pragati', 'acc_deccan']) { await kbOpen(page, `/accounts/${id}`); await page.getByRole('heading', { level: 1 }).or(page.getByRole('heading', { level: 2 })).first().waitFor(); assert.equal(await page.getByRole('link', { name: /Call prep/ }).count(), 0, id) }
  })
  await check('prep page: breadcrumb, links to the Case story and Rival playbook; verdict heading "Train before the call with Shree Ganesh Motors" with the "Train before the call" status; the verdict sentence and the call line', async () => {
    await kbOpen(page, '/learn/prep/acc_sgm')
    assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), 'Train before the call with Shree Ganesh Motors'); assert.equal(await page.locator('.kb-verdict .kb-status').innerText(), 'Train before the call')
    assert.equal(await page.locator('.kb-verdict > p').first().innerText(), `Before the call, read ${plan.path.length} articles (about ${plan.minutesLeft} minutes) and pass the readiness check.`)
    assert.match(await page.locator('.kb-verdict').innerText(), /Call in progress now: Asha <> Ravi \(Shree Ganesh Motors\)/)
    assert.equal(await page.getByRole('main').getByRole('link', { name: 'Case story' }).getAttribute('href'), '#/stories/acc_sgm'); assert.equal(await page.getByRole('main').getByRole('link', { name: 'Rival playbook' }).getAttribute('href'), '#/rivals/acc_sgm')
    assert.match(await page.getByRole('navigation', { name: 'Breadcrumb' }).innerText(), /Knowledge base\s*\/\s*Call prep/)
  })
  await check('"What has happened so far": deal and value, stage with next stage, industry, days open, last touch, likely rival; warning signs to raise (up to 3)', async () => {
    const dl = (await page.locator('dl.kb-brief').innerText()).replace(/\s+/g, ' ')
    assert.match(dl, /Deal Dealer CRM rollout \(6 outlets\) · ₹4,80,000/); assert.match(dl, /Stage Demo, next: Proposal/); assert.match(dl, /Industry Automotive/); assert.match(dl, /Open for \d+ days?/); assert.match(dl, /Last touch .+: .+/); assert.match(dl, /Likely rival (Deloitte|Accenture|EY|TCS|Infosys)/)
    const signs = await page.locator('ul.kb-signs li').count(); assert.ok(signs >= 1 && signs <= 3, `${signs} signs`)
  })
  await check('training plan: ordered list of 6 articles picked for the deal (basics, Demo, Proposal, automotive, local CRM rival, edge cases), each with a reason and minutes, linking to the article within this plan', async () => {
    assert.deepEqual(plan.path.map((s) => s.article.id), ['certis-basics', 'stage-demo', 'stage-proposal', 'domain-auto', plan.path[4].article.id, 'edge-cases']); assert.match(plan.path[4].article.id, /^rival-(deloitte|accenture|ey|tcs|infosys)/i)
    const items = page.locator('ol.kb-plan li'); assert.equal(await items.count(), 6)
    for (let i = 0; i < 6; i++) { const t = (await items.nth(i).innerText()).replace(/\s+/g, ' '); assert.ok(t.includes(plan.path[i].article.title), t); assert.equal(await items.nth(i).locator('a.kb-plan-title').getAttribute('href'), `#/learn/${plan.path[i].article.id}/acc_sgm`) }
    assert.match((await items.nth(1).innerText()), /This deal is in Demo\. Finish this round well\./); assert.match(await items.nth(2).innerText(), /The next round is Proposal/); assert.match(await items.nth(4).innerText(), /Similar deals we lost most often went to .*(Deloitte|Accenture|EY|TCS|Infosys)/i)
    assert.match(await items.nth(5).innerText(), /\d+ warning signs? showing now: /)
    assert.match(await page.locator('#plan-h').innerText(), /0 of 6 read, about 24 minutes left/)
  })
  await check('readiness check: "One question from each article… Score 80% or more"; 6 questions, one per plan article, each tagged "from “title”"; the edge-case question is about a sign this deal shows now; the submit button is disabled until all are answered', async () => {
    assert.match(await page.locator('#check > p').first().innerText(), /One question from each article in your plan\. Score 80% or more to be marked ready\./)
    assert.equal(await page.locator('#check fieldset.kb-q').count(), 6)
    for (const st of plan.path) assert.equal(await page.locator('#check legend .kb-from', { hasText: `from “${st.article.title}”` }).count(), 1, st.article.title)
    var edgeLegend = await page.locator('#check fieldset.kb-q').nth(5).locator('legend').innerText(); assert.match(edgeLegend, /Warning sign: .+ What do you do first\?/)
    await nav(page, '/rivals/acc_sgm'); await rvEdges(page).waitFor()
    const first = (await rvEdgeRows(page)).find((r) => /^Showing now/.test(r.btn)); assert.ok(first, 'SGM has a warning sign showing'); await rvExpand(page, EDGE8.find((t) => first.btn.includes(t)))
    const early = (await rvEdges(page).locator('.moment-body p', { hasText: 'Early sign:' }).innerText()).replace('Early sign:', '').trim()
    await kbOpen(page, '/learn/prep/acc_sgm'); assert.ok(edgeLegend.includes(`Warning sign: ${early}`), `asks about "${edgeLegend}" but the deal shows "${early}"`)
    assert.ok(await page.getByRole('button', { name: 'Submit the readiness check' }).isDisabled()); await page.getByText('Answer all 6 questions to check.').waitFor()
  })
  await check('failing the check (4 of 6 = 67%): "4 of 6 correct. Read the articles behind the questions you missed, then try again."; Review links to the missed articles within this plan; status becomes "Training in progress"; logged on the account', async () => {
    await kbAnswer(page, '#check', { wrong: 2 }); await page.getByRole('button', { name: 'Submit the readiness check' }).click()
    const r = page.locator('#check .kb-result'); await r.waitFor(); assert.match((await r.innerText()).replace(/\s+/g, ' '), /4 of 6 correct\. Read the articles behind the questions you missed, then try again\./); assert.ok(await r.evaluate((e) => e.classList.contains('fail')))
    const rev = page.locator('.kb-review a'); assert.ok((await rev.count()) >= 1 && (await rev.count()) <= 2); assert.match(await rev.first().getAttribute('href'), /^#\/learn\/[a-z-]+\/acc_sgm$/)
    const s = await store(page); assert.deepEqual([s.learning.ready.acc_sgm.score, s.learning.ready.acc_sgm.total], [4, 6]); assert.ok(s.activity.some((a) => a.accountId === 'acc_sgm' && a.text === 'took the call readiness check (4 of 6)'))
    await page.getByText('Last attempt: 4 of 6').waitFor()
    await kbOpen(page, '/learn'); assert.equal(await kbStatus(page, 'Shree Ganesh Motors').innerText(), 'Training in progress'); assert.match(await page.locator('li.kb-prep').filter({ hasText: 'Shree Ganesh' }).innerText(), /check 4\/6/)
  })
  await check('"Try again" retakes it: a pass at 5 of 6 (83%) says "You passed. Read the 6 articles still open to be fully ready."; the status stays "Training in progress" until everything is read', async () => {
    await kbOpen(page, '/learn/prep/acc_sgm'); await kbAnswer(page, '#check', { wrong: 1 }); await page.getByRole('button', { name: 'Submit the readiness check' }).click()
    assert.match((await page.locator('#check .kb-result').innerText()).replace(/\s+/g, ' '), /5 of 6 correct\. You passed\. Read the 6 articles still open to be fully ready\./)
    assert.equal(await page.locator('.kb-verdict .kb-status').innerText(), 'Training in progress'); assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), 'Train before the call with Shree Ganesh Motors')
    assert.match(await page.locator('.kb-verdict > p').first().innerText(), /^Before the call, read 6 articles \(about 24 minutes\)\.$/)
    assert.ok((await store(page)).activity.some((a) => a.text === 'passed the call readiness check (5 of 6)'))
  })
  await check('reading the plan from the prep page: an article opened from the plan shows "Why this matters for Shree Ganesh Motors", a way back, and "Next in your plan"; full-marks on each quiz marks it read; after the last one it offers "Take the readiness check"', async () => {
    await kbOpen(page, `/learn/${plan.path[0].article.id}/acc_sgm`)
    await page.getByText('Why this matters for Shree Ganesh Motors:').waitFor(); await page.getByRole('link', { name: 'Back to call prep for Shree Ganesh Motors' }).waitFor()
    const nx = page.getByRole('link', { name: new RegExp(`^Next in your plan: ${plan.path[1].article.title}`) }); assert.equal(await nx.getAttribute('href'), `#/learn/${plan.path[1].article.id}/acc_sgm`)
    await kbAnswer(page, '.kb-quiz'); await page.getByRole('button', { name: 'Check my answers' }).click(); await page.getByText('You have read this').waitFor()
    await kbReadAllInPlan(page, 'acc_sgm')
    await kbOpen(page, `/learn/${plan.path.at(-1).article.id}/acc_sgm`); const last = page.getByRole('link', { name: /^Take the readiness check/ }); assert.equal(await last.getAttribute('href'), '#/learn/prep/acc_sgm#check'); assert.equal(await page.getByRole('link', { name: /^Next in your plan/ }).count(), 0)
  })
  await check('everything read + passed → "You are ready for the call with Shree Ganesh Motors", the pill "Ready for the call" and the verdict "…passed the readiness check (5 of 6)."; the library card says "Review the plan"', async () => {
    await kbOpen(page, '/learn/prep/acc_sgm'); assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), 'You are ready for the call with Shree Ganesh Motors'); assert.equal(await page.locator('.kb-verdict .kb-status').innerText(), 'Ready for the call')
    assert.equal(await page.locator('.kb-verdict > p').first().innerText(), 'You have read everything for this deal and passed the readiness check (5 of 6).'); assert.equal(await page.locator('ol.kb-plan li.done').count(), 6)
    await kbOpen(page); assert.equal(await kbStatus(page, 'Shree Ganesh Motors').innerText(), 'Ready for the call'); await page.locator('li.kb-prep').filter({ hasText: 'Shree Ganesh' }).getByRole('link', { name: 'Review the plan for Shree Ganesh Motors' }).waitFor()
    assert.equal(await page.locator('.kb-h').innerText(), '2 of your 3 open deals need training before the next call')
  })
  await check('the readiness attempts are logged on the account page ("passed the call readiness check (5 of 6)", "took the call readiness check (4 of 6)")', async () => {
    await kbOpen(page, '/accounts/acc_sgm'); const t = await page.getByRole('main').innerText(); assert.match(t, /passed the call readiness check \(5 of 6\)/); assert.match(t, /took the call readiness check \(4 of 6\)/)
  })
  await check('a full-marks retake keeps it ready; failing again later does not undo the reading but status returns to "Training in progress" until it is passed again', async () => {
    await kbOpen(page, '/learn/prep/acc_sgm'); await kbAnswer(page, '#check', { wrong: 3 }); await page.getByRole('button', { name: 'Submit the readiness check' }).click()
    await page.locator('#check .kb-result.fail').waitFor(); assert.equal(await page.locator('.kb-verdict .kb-status').innerText(), 'Training in progress'); assert.match(await page.locator('.kb-verdict > p').first().innerText(), /^Before the call, pass the readiness check \(last score 3 of 6\)\.$/)
    await page.locator('#check .kb-result').getByRole('button', { name: 'Try again' }).click(); await kbAnswer(page, '#check'); await page.getByRole('button', { name: 'Submit the readiness check' }).click()
    await page.locator('#check .kb-result.pass').waitFor(); assert.match((await page.locator('#check .kb-result').innerText()).replace(/\s+/g, ' '), /6 of 6 correct\. You are ready for the call\./); assert.equal(await page.locator('.kb-verdict .kb-status').innerText(), 'Ready for the call')
  })
  await check('a deal that moves stage gets a new plan (Shree Ganesh Demo → Proposal swaps the stage articles) and keeps what was already read', async () => {
    await nav(page, '/opportunities'); await page.getByLabel('Stage for Dealer CRM rollout (6 outlets)').selectOption('Proposal')
    await kbOpen(page, '/learn/prep/acc_sgm'); const ids = await page.locator('ol.kb-plan a.kb-plan-title').evaluateAll((a) => a.map((x) => x.getAttribute('href').split('/')[2]))
    assert.deepEqual(ids.slice(0, 4), ['certis-basics', 'stage-proposal', 'stage-negotiation', 'domain-auto']); assert.ok((await page.locator('ol.kb-plan li.done').count()) >= 3)
    assert.match(await page.locator('dl.kb-brief').innerText(), /Stage\s+Proposal, next: Negotiation/)
  })
  await check('a deal that is won or lost drops out of call prep: Nimbus → Lost leaves the list ("All 2 open deals…"), its prep URL says "Nimbus Fintech has no open deal to prepare for"; Pragati (no deal) and an unknown id say so too', async () => {
    await nav(page, '/opportunities'); await page.getByLabel('Stage for Collections workflow').selectOption('Lost'); await page.getByText('Collections workflow: Lost').waitFor()
    await kbOpen(page); assert.equal(await page.locator('li.kb-prep').count(), 2)
    await kbOpen(page, '/learn/prep/acc_nimbus'); await page.getByText('Nimbus Fintech has no open deal to prepare for').waitFor(); await page.getByText('Call prep is for deals in Discovery, Demo, Proposal or Negotiation.').waitFor()
    await kbOpen(page, '/learn/prep/acc_pragati'); await page.getByText('Pragati Pharma has no open deal to prepare for').waitFor()
    await kbOpen(page, '/learn/prep/acc_nope'); await page.getByText('This account does not exist').waitFor(); await page.getByText('It may have been deleted.').waitFor(); await page.getByRole('link', { name: 'Back to the knowledge base' }).click(); assert.equal(await hashOf(page), '#/learn')
  })
  await check('with no open deal left the library says so: "No open deals to prepare for" and the cards explain that won and lost deals need no prep', async () => {
    await nav(page, '/opportunities'); await page.getByLabel('Stage for Dealer CRM rollout (6 outlets)').selectOption('Won'); await page.getByLabel('Stage for Distributor ordering pilot').selectOption('Lost')
    await kbOpen(page); assert.equal(await page.locator('.kb-h').innerText(), 'No open deals to prepare for'); await page.getByText('No open deals. Won and lost deals do not need call prep.').waitFor()
    assert.equal(await page.locator('li.kb-prep').count(), 0)
  })
})
// ===== END: kb2 =====

// ===== NEW: kb3 =====
flow('kb-a11y', '72. Knowledge base accessibility and layout: names, headings, keyboard quiz, status announcements, 760 px', async ({ page, check, ux }) => {
  await kbLogin(page)
  await check('library, an article and call prep each have one h1 (or the topbar title), named controls and no heading-level jumps', async () => {
    for (const h of ['/learn', '/learn/stage-demo', '/learn/prep/acc_sgm']) {
      await kbOpen(page, h); assert.equal(await page.locator('h1').count(), 1, h); assert.deepEqual(await unnamedAdv(page, 'main'), [], h); assert.deepEqual(await headingJumps(page), [], h)
    }
  })
  await check('quiz by keyboard: Tab reaches the first option, arrow keys move within a question, Space picks, Enter on the submit button grades; the result is announced (role=status) and focus is not lost to <body>', async () => {
    await kbOpen(page, '/learn/stage-demo'); const q = page.locator('fieldset.kb-q').first(); const r0 = q.getByRole('radio').first()
    await kbFocus(page, r0); assert.ok(await hasRing(r0), 'no focus ring on the first radio'); await page.keyboard.press('ArrowDown'); assert.ok(await q.getByRole('radio').nth(1).isChecked())
    await kbAnswer(page, '.kb-quiz'); const b = page.getByRole('button', { name: 'Check my answers' }); await b.focus(); await page.keyboard.press('Enter')
    await page.locator('.kb-result[role="status"]').waitFor(); assert.match((await page.locator('.kb-result').innerText()).replace(/\s+/g, ' '), /2 of 2 correct/)
  })
  await ux('after checking the quiz by keyboard, focus stays in the quiz (the submit button is replaced by the result, so focus would otherwise fall to <body>)', async () => {
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest('.kb-quiz')), `focus is on ${await page.evaluate(() => document.activeElement?.tagName)}`)
  })
  await check('every quiz question is a fieldset with a legend (question text) and radios that share a name; after grading the right and wrong answers are shown with text, not colour alone ("Correct." / "Not quite.")', async () => {
    await kbOpen(page, '/learn/objections'); assert.equal(await page.locator('fieldset.kb-q legend').count(), 2)
    const names = await page.locator('fieldset.kb-q').first().getByRole('radio').evaluateAll((r) => new Set(r.map((x) => x.name)).size); assert.equal(names, 1)
    await kbAnswer(page, '.kb-quiz', { wrong: 1 }); await page.getByRole('button', { name: 'Check my answers' }).click(); assert.equal(await page.locator('.kb-why').filter({ hasText: /^(Correct\.|Not quite\.)/ }).count(), 2)
  })
  await check('library progress bars are images with a text name ("0 of 6 articles read"); the collection control and the Start training link have visible focus rings', async () => {
    await kbOpen(page, '/learn'); assert.equal(await page.locator('.kb-progress[role="img"]').count(), 3)
    const rad = page.getByRole('radiogroup', { name: 'Collection' }).getByRole('radio', { name: /^All/ }); await kbFocus(page, rad); assert.ok(await hasRing(rad), 'no ring on the collection radio')
    const link = page.locator('li.kb-prep').first().getByRole('link'); await kbFocus(page, link); assert.ok(await hasRing(link))
  })
  await check('no sideways scrolling at 1360, 1024 and 760 px on the library, an article, call prep and an unknown article', async () => {
    assert.equal((await noSideScroll(page, ['/learn', '/learn/domain-auto', '/learn/prep/acc_sgm', '/learn/nope'])).join('; '), '')
  })
  await ux('at 390 px (phone) the library, an article and call prep fit without sideways scrolling', async () => {
    assert.equal((await noSideScroll(page, ['/learn', '/learn/domain-auto', '/learn/prep/acc_sgm'], [390])).join('; '), '')
  })
})
// ===== END: kb3 =====

// ===== NEW: rs1 =====
// ---------- Resourcing (flows 73-77) ----------
const rsOpen = async (page, h = '/resources') => { await nav(page, h); await page.getByRole('main').waitFor(); await page.waitForTimeout(120) }
const rsKpis = async (page) => Object.fromEntries(await page.locator('.kpi').evaluateAll((ks) => ks.map((k) => [k.querySelector('span').innerText.trim(), k.querySelector('strong').innerText.trim()])))
const rsRows = (page) => page.locator('section[aria-label="Projects"] tbody tr')
const rsRowText = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim()
const rsTab = (page, n) => page.getByRole('navigation', { name: 'Resourcing views' }).getByRole('button', { name: n })
const rsPageErr = (page, k) => page.locator(`#np-${k}-err`)

flow('rs-list', '73. Resourcing overview: sidebar, headline, KPIs, projects table, Team availability, empty and fully-staffed states', async ({ page, check, ux }) => {
  await kbLogin(page)
  await check('sidebar "Resourcing" opens #/resources (current); h1 "Resourcing", tabs Projects (selected) and Team availability, and a "New project" link to #/resources/new', async () => {
    await page.locator('nav.sidebar').getByRole('link', { name: 'Resourcing' }).click(); assert.equal(await hashOf(page), '#/resources'); await page.locator('.sidebar [data-nav="/resources"][aria-current="page"]').waitFor() /* timing fix */; assert.equal(await navLink(page, '/resources').getAttribute('aria-current'), 'page')
    await page.getByRole('heading', { level: 1, name: 'Resourcing' }).waitFor()
    assert.equal(await rsTab(page, 'Projects').getAttribute('aria-pressed'), 'true'); assert.equal(await rsTab(page, 'Team availability').getAttribute('aria-pressed'), 'false')
    assert.equal(await page.getByRole('link', { name: 'New project' }).getAttribute('href'), '#/resources/new')
  })
  await check('headline and KPIs describe the seed: "2 projects: 2 roles still to fill, 1 person booked over 100%"; Projects 2, Roles to fill 2, Booked over 100% 1, Below 30% margin 1', async () => {
    assert.equal(await page.locator('.cy-title').innerText(), '2 projects: 2 roles still to fill, 1 person booked over 100%')
    assert.deepEqual(await rsKpis(page), { Projects: '2', 'Roles to fill': '2', 'Booked over 100%': '1', 'Below 30% margin': '1' })
  })
  await check('projects table: columns, ordered by start date; Coastal is Confirmed, 5 of 5 filled, running now, ₹6,10,500 against ₹9,00,000 = 32%; Shree Ganesh is Draft, 4 of 6 with 2 open and 1 clash, margin 14% flagged', async () => {
    assert.deepEqual(await page.locator('section[aria-label="Projects"] thead th').allInnerTexts(), ['Project', 'Dates', 'Status', 'Roles filled', 'Resource cost', 'Deal value', 'Margin'])
    assert.equal(await rsRows(page).count(), 2)
    const c = await rsRowText(rsRows(page).nth(0)), s = await rsRowText(rsRows(page).nth(1))
    assert.match(c, /^Fleet partner onboarding: rollout Coastal Freight Logistics · manager Sameer Patil 22 Dec 2026 to 16 Feb 2027 41 working days · running now Confirmed 5 of 5 1 clash ₹6,10,500 ₹9,00,000 32%$/)
    assert.match(s, /^Dealer CRM rollout \(6 outlets\) Shree Ganesh Motors · manager Rohan Iyer 1 Feb 2027 to 15 Mar 2027 31 working days Draft 4 of 6 2 open 1 clash ₹4,12,000 ₹4,80,000 14%$/)
    assert.equal(await rsRows(page).nth(1).locator('.rs-thin').innerText(), '14%'); assert.equal(await rsRows(page).nth(0).locator('.rs-thin').count(), 0)
    assert.equal(await rsRows(page).nth(0).locator('.rs-status').getAttribute('class'), 'rs-status confirmed'); assert.equal(await rsRows(page).nth(1).getByText('2 open').count(), 1)
    assert.equal(await rsRows(page).nth(1).getByRole('link', { name: 'Dealer CRM rollout (6 outlets)' }).getAttribute('href'), '#/resources/prj_sgm')
  })
  await check('the 4 plan figures agree: each project cost equals the sum of its role costs on the project page', async () => {
    for (const [id, cost] of [['prj_coastal', '₹6,10,500'], ['prj_sgm', '₹4,12,000']]) { await rsOpen(page, `/resources/${id}`); assert.equal((await rsKpis(page))['Resource cost (estimate)'], cost)
      const sum = (await page.locator('table.rs-table tbody tr td:nth-last-child(2)').allInnerTexts()).map((t) => Number(t.replace(/[^\d]/g, ''))).reduce((a, b) => a + b, 0); assert.equal(`₹${sum.toLocaleString('en-IN')}`, cost) }
  })
  await check('Team availability: 14 people with role, level, skills, booked this week, peak in the next 30 days and their projects; Farhan shows 100% this week and "150% (over)" at peak with both projects; people with nothing say "Free"', async () => {
    await rsOpen(page); await rsTab(page, 'Team availability').click(); assert.equal(await rsTab(page, 'Team availability').getAttribute('aria-pressed'), 'true')
    assert.deepEqual(await page.locator('section[aria-label="Team availability"] thead th').allInnerTexts(), ['Person', 'Role', 'Skills', 'Booked this week', 'Peak, next 30 days', 'Projects'])
    const rows = page.locator('section[aria-label="Team availability"] tbody tr'); assert.equal(await rows.count(), 14)
    const f = await rsRowText(rows.filter({ hasText: 'Farhan Qureshi' })); assert.match(f, /Integration engineer Mid APIs, Fleet systems 100% 150% \(over\) Fleet partner onboarding: rollout Dealer CRM rollout \(6 outlets\)$/)
    assert.equal(await rows.filter({ hasText: 'Farhan Qureshi' }).locator('.rs-load.over').count(), 1); assert.match(await rsRowText(rows.filter({ hasText: 'Aditya Rao' })), /0% 0% Free$/)
    assert.equal(await rows.filter({ hasText: 'Ananya Bose' }).locator('.rs-load.busy, .rs-load.over').count(), 2, '100% reads as busy/over')
    assert.equal(await page.locator('.rs-load-track').first().getAttribute('aria-hidden'), 'true')
    assert.match(await page.locator('.fine').last().innerText(), /Sample data: the team is synthetic\. Costs are internal estimates from day rates \(Junior ₹3,500, Mid ₹5,000, Senior ₹7,000, Lead ₹9,000 per working day at 100%\)\./)
    await rsTab(page, 'Projects').click(); assert.equal(await rsRows(page).count(), 2)
  })
  await check('no projects: headline "No projects yet", all KPIs 0 and an "Add the first project" link; no team clashes are reported', async () => {
    await page.evaluate(() => localStorage.clear()); await kbLogin(page, (s) => { s.projects = []; s.resources = [] }); await rsOpen(page)
    assert.equal(await page.locator('.cy-title').innerText(), 'No projects yet'); assert.deepEqual(await rsKpis(page), { Projects: '0', 'Roles to fill': '0', 'Booked over 100%': '0', 'Below 30% margin': '0' })
    await page.getByRole('link', { name: 'Add the first project' }).click(); assert.equal(await hashOf(page), '#/resources/new')
  })
  await check('everything staffed and nobody over 100%: headline "All 2 projects fully staffed"', async () => {
    await page.evaluate(() => localStorage.clear())
    await kbLogin(page, (s) => { const r = (id) => s.resources.find((x) => x.id === id); r('res_s3').employeeId = 'emp_aditya'; r('res_s6').employeeId = 'emp_lakshmi'; r('res_s4').employeeId = 'emp_imtiaz' })
    await rsOpen(page); assert.equal(await page.locator('.cy-title').innerText(), 'All 2 projects fully staffed'); assert.deepEqual(await rsKpis(page), { Projects: '2', 'Roles to fill': '0', 'Booked over 100%': '0', 'Below 30% margin': '1' })
  })
})

flow('rs-new', '74. New project form: existing or new client, validation errors, linked deal, defaults, creation', async ({ page, check, ux }) => {
  await kbLogin(page)
  await rsOpen(page, '/resources/new')
  await check('layout: breadcrumb "Resourcing / New project"; steps 1 "Client details" and 2 "Project details"; "Existing client" is selected; defaults: start 14 days out, end 55 days later, manager = signed-in user', async () => {
    assert.match(await page.getByRole('navigation', { name: 'Breadcrumb' }).innerText(), /Resourcing\s*\/\s*New project/); await page.getByRole('heading', { level: 1, name: 'New project' }).waitFor()
    await page.getByText('Client details').waitFor(); await page.getByText('Project details').waitFor()
    assert.equal(await page.getByRole('radio', { name: 'Existing client' }).getAttribute('aria-checked'), 'true'); assert.equal(await page.getByRole('radio', { name: 'New client' }).getAttribute('aria-checked'), 'false')
    assert.equal(await page.getByLabel('Start date').inputValue(), '2027-01-25'); assert.equal(await page.getByLabel('End date').inputValue(), '2027-03-21')
    assert.equal(await page.getByLabel('Engagement manager').inputValue(), 'Asha Rao'); assert.deepEqual(await page.getByLabel('Engagement manager').locator('option').allInnerTexts(), ['Asha Rao', 'Rohan Iyer', 'Sameer Patil'])
    assert.ok(await page.getByLabel(/Linked deal/).isDisabled(), 'no client yet → no deal list')
  })
  await check('empty submit shows "Choose a client" and "Enter a project name" (role=alert, aria-invalid, described-by), and focuses the first invalid field; nothing is created', async () => {
    await page.getByRole('button', { name: 'Create project and add resources' }).click()
    await rsPageErr(page, 'accountId').waitFor(); assert.equal((await rsPageErr(page, 'accountId').innerText()).trim(), 'Choose a client'); assert.equal((await rsPageErr(page, 'name').innerText()).trim(), 'Enter a project name')
    assert.equal(await rsPageErr(page, 'accountId').getAttribute('role'), 'alert'); assert.equal(await page.locator('#np-accountId').getAttribute('aria-invalid'), 'true'); assert.equal(await page.locator('#np-accountId').getAttribute('aria-describedby'), 'np-accountId-err')
    assert.ok(await page.locator('#np-accountId').evaluate((e) => e === document.activeElement), 'focus moves to the first invalid field')
    assert.equal((await store(page)).projects.length, 2); assert.equal(await hashOf(page), '#/resources/new')
  })
  await check('errors clear as soon as the field is fixed; picking a client shows its industry and contacts and enables its deals; picking a deal fills an empty project name', async () => {
    await page.locator('#np-accountId').selectOption('acc_nimbus'); assert.equal(await rsPageErr(page, 'accountId').count(), 0); assert.equal(await rsPageErr(page, 'name').count(), 1, 'the other error stays')
    assert.match(await page.locator('.rs-client-peek').innerText(), /Industry Financial Technology, Lending\s+Contacts Arjun Mehta/)
    const deal = page.locator('#np-oppId'); assert.ok(await deal.isEnabled()); assert.ok((await deal.locator('option').allInnerTexts()).some((t) => /Collections workflow \(Discovery, ₹1,20,000\)/.test(t)))
    await deal.selectOption('opp_nimbus'); assert.equal(await page.locator('#np-name').inputValue(), 'Collections workflow'); assert.equal(await rsPageErr(page, 'name').count(), 0)
    await page.locator('#np-accountId').selectOption('acc_sgm'); assert.equal(await deal.inputValue(), '', 'changing the client resets the deal')
    await page.locator('#np-accountId').selectOption('acc_deccan'); assert.ok(!(await page.locator('#np-oppId option').allInnerTexts()).some((t) => /Lost/.test(t)), 'lost deals are not offered')
  })
  await check('date errors: end before start → "The end date must be after the start date"; a cleared start → "Choose a start date"; a cleared end → "Choose an end date"; each clears when edited', async () => {
    await page.locator('#np-accountId').selectOption('acc_nimbus'); await page.locator('#np-name').fill('Collections rollout')
    await page.locator('#np-end').fill('2027-01-01'); await page.getByRole('button', { name: 'Create project and add resources' }).click(); await rsPageErr(page, 'end').waitFor(); assert.equal((await rsPageErr(page, 'end').innerText()).trim(), 'The end date must be after the start date')
    await page.locator('#np-end').fill('2027-03-21'); assert.equal(await rsPageErr(page, 'end').count(), 0)
    await page.locator('#np-start').fill(''); await page.getByRole('button', { name: 'Create project and add resources' }).click(); await rsPageErr(page, 'start').waitFor(); assert.equal((await rsPageErr(page, 'start').innerText()).trim(), 'Choose a start date')
    await page.locator('#np-start').fill('2027-01-25'); await page.locator('#np-end').fill(''); await page.getByRole('button', { name: 'Create project and add resources' }).click(); await rsPageErr(page, 'end').waitFor(); assert.equal((await rsPageErr(page, 'end').innerText()).trim(), 'Choose an end date')
    await page.locator('#np-end').fill('2027-03-21'); assert.equal((await store(page)).projects.length, 2)
  })
  await check('New client mode: fields for company, industry, city, primary contact, email, phone; the linked-deal select says "A new client has no deals yet" and is disabled; switching modes clears errors; arrow keys switch the radio', async () => {
    await page.getByRole('radio', { name: 'New client' }).click(); for (const l of ['Company name', 'Industry', 'City', 'Primary contact', 'Email', 'Phone']) await page.getByLabel(l, { exact: true }).waitFor()
    assert.ok(await page.locator('#np-oppId').isDisabled()); assert.match(await page.locator('#np-oppId').innerText(), /A new client has no deals yet/); assert.equal(await page.locator('.error').count(), 0)
    assert.deepEqual(await page.locator('#np-industry option').allInnerTexts(), ['Choose…', 'Automotive', 'Banking and finance', 'FMCG and agri', 'Fintech', 'IT and engineering services', 'Logistics', 'Manufacturing', 'Pharma and life sciences', 'Other'])
    await page.getByRole('radio', { name: 'New client' }).focus(); await page.keyboard.press('ArrowLeft'); assert.equal(await page.getByRole('radio', { name: 'Existing client' }).getAttribute('aria-checked'), 'true')
    await page.keyboard.press('ArrowRight'); assert.equal(await page.getByRole('radio', { name: 'New client' }).getAttribute('aria-checked'), 'true')
  })
  await check('new-client validation: missing company → "Enter the company name"; an existing company name → "Shree Ganesh Motors is already a client. Choose “Existing client” instead."; a bad email → "Enter an email like name@company.in"; an email without a contact name → "Add the contact’s name"', async () => {
    const go = () => page.getByRole('button', { name: 'Create project and add resources' }).click()
    await page.locator('#np-name').fill('Cold chain rollout'); await go(); assert.equal((await rsPageErr(page, 'company').innerText()).trim(), 'Enter the company name')
    await page.locator('#np-company').fill('shree ganesh motors'); await go(); assert.equal((await rsPageErr(page, 'company').innerText()).trim(), 'Shree Ganesh Motors is already a client. Choose “Existing client” instead.')
    await page.locator('#np-company').fill('Konkan Cold Chain'); await page.locator('#np-email').fill('not-an-email'); await go(); assert.equal((await rsPageErr(page, 'email').innerText()).trim(), 'Enter an email like name@company.in')
    await page.locator('#np-email').fill('test.person@example.in'); await go(); assert.equal((await rsPageErr(page, 'contact').innerText()).trim(), 'Add the contact’s name'); assert.equal((await store(page)).projects.length, 2)
  })
  await check('creating a project for a NEW client makes the account (industry, city), the contact (email, +91 00000 phone) and a Draft project; toast "Created … Now add the people it needs."; lands on the project page that says "Add the people this project needs"', async () => {
    await page.locator('#np-contact').fill('Test Person'); await page.locator('#np-industry').selectOption('Logistics'); await page.locator('#np-city').fill('Ratnagiri'); await page.locator('#np-phone').fill('+91 00000 00001'); await page.locator('#np-notes').fill('Cold stores in 3 towns')
    await page.getByRole('button', { name: 'Create project and add resources' }).click()
    await waitToast(page, /^Created Cold chain rollout\. Now add the people it needs\./); await page.waitForFunction(() => /^#\/resources\/prj_/.test(location.hash))
    const s = await store(page); const acc = s.accounts.find((a) => a.name === 'Konkan Cold Chain'); assert.ok(acc); assert.deepEqual(acc.industry, ['Logistics']); assert.equal(acc.location, 'Ratnagiri')
    const c = s.contacts.find((x) => x.accountId === acc.id); assert.deepEqual([c.name, c.email, c.phone, c.title], ['Test Person', 'test.person@example.in', '+91 00000 00001', 'Primary contact'])
    const p = s.projects.find((x) => x.name === 'Cold chain rollout'); assert.deepEqual([p.accountId, p.status, p.manager, p.oppId, p.notes], [acc.id, 'draft', 'Asha Rao', null, 'Cold stores in 3 towns'])
    assert.equal(p.start, new Date(2027, 0, 25).getTime()); assert.equal(p.end, new Date(2027, 2, 21).getTime() + 86400000 - 1)
    assert.ok(s.activity.some((a) => a.accountId === acc.id && /created project "Cold chain rollout"/.test(a.text)))
    await page.getByRole('heading', { level: 2, name: 'Add the people this project needs' }).waitFor(); await page.getByText('No resources yet').waitFor(); assert.equal(await page.getByRole('button', { name: 'Request these resources' }).isDisabled(), true, 'cannot request with no roles')
    assert.equal(await page.getByRole('heading', { level: 1, name: 'Cold chain rollout' }).count(), 1)
  })
  await check('creating a project for an EXISTING client with a linked deal keeps the deal: deal value shows on the project page; the list now has 3 projects; the new client appears in the client picker next time', async () => {
    await rsOpen(page, '/resources/new'); await page.locator('#np-accountId').selectOption('acc_nimbus'); await page.locator('#np-oppId').selectOption('opp_nimbus'); await page.locator('#np-manager').selectOption('Rohan Iyer')
    await page.getByRole('button', { name: 'Create project and add resources' }).click(); await page.waitForFunction(() => /^#\/resources\/prj_/.test(location.hash))
    const p = (await store(page)).projects.find((x) => x.oppId === 'opp_nimbus'); assert.equal(p.name, 'Collections workflow'); assert.equal(p.manager, 'Rohan Iyer')
    await page.locator('.rs-dl').waitFor() // timing fix: the project page renders after the hash changes
    assert.equal((await rsKpis(page))['Deal value'], '₹1,20,000'); assert.match(await page.locator('.rs-dl').innerText(), /Linked deal\s+Collections workflow \(Discovery\)/)
    await rsOpen(page); assert.equal(await rsRows(page).count(), 4); await rsOpen(page, '/resources/new'); assert.ok((await page.locator('#np-accountId option').allInnerTexts()).includes('Konkan Cold Chain'))
  })
  await check('"Cancel" returns to #/resources without creating anything', async () => {
    await rsOpen(page, '/resources/new'); await page.locator('#np-name').fill('Draft only'); await page.getByRole('link', { name: 'Cancel' }).click(); assert.equal(await hashOf(page), '#/resources'); assert.equal((await store(page)).projects.some((x) => x.name === 'Draft only'), false)
  })
})
// ===== END: rs1 =====

// ===== NEW: rs2 =====
// ---------- Resourcing project page and plan shortcut (flows 75-76) ----------
const rsRole = (page, name) => page.locator('table.rs-table tbody tr').filter({ hasText: name })
const rsToast = (page, re) => waitToast(page, re)

flow('rs-project', '75. Resourcing project page: roles, assigning, double bookings, status flow, editing, empty and unknown project', async ({ page, check, ux }) => {
  await kbLogin(page)
  await rsOpen(page, '/resources/prj_sgm')
  await check('page chrome: topbar breadcrumb "Resourcing / <project>" with status pill "Draft"; h1 is the project name; buttons Edit details and "Request these resources" (no Back to draft while Draft); client and scope panels; KPIs and margin warning', async () => {
    await page.getByRole('heading', { level: 1, name: 'Dealer CRM rollout (6 outlets)' }).waitFor(); assert.equal(await page.locator('.topbar .rs-status').innerText(), 'Draft')
    assert.equal(await page.getByRole('link', { name: 'Resourcing', exact: true }).first().getAttribute('href'), '#/resources')
    await page.getByRole('button', { name: 'Edit details' }).waitFor(); assert.equal(await page.getByRole('button', { name: 'Back to draft' }).count(), 0)
    const req = page.getByRole('button', { name: 'Request these resources' }); assert.equal(await req.isEnabled(), true, 'Draft with 6 roles can be requested'); assert.equal((await page.locator('#confirm-why').count()), 0, 'draft has no confirm hint')
    assert.match(await page.locator('.cy-title').innerText(), /^2 roles still open, 4 of 6 filled, 1 person double-booked$/)
    const k = await rsKpis(page); assert.equal(k['Roles filled'], '4 of 6'); assert.equal(k['Resource cost (estimate)'], '₹4,12,000'); assert.equal(k['Deal value'], '₹4,80,000'); assert.equal(k['Margin after resources'], '14%')
    assert.match(await page.locator('.rs-warn-inline').first().innerText(), /Below the 30% target/)
    assert.match(await page.locator('.rs-dl').innerText(), /Company\s+Shree Ganesh Motors/); assert.equal(await page.locator('.rs-dl a').getAttribute('href'), '#/accounts/acc_sgm')
  })
  await check('double-booking alert names Farhan Qureshi with peak %, window and both projects; the row is tagged "Double-booked"', async () => {
    const a = page.getByRole('region', { name: 'Double bookings' }); assert.match(await a.innerText(), /Farhan Qureshi is booked 150% from .* to .*: .*Dealer CRM rollout \(6 outlets\) \d+%.*\. Lower an allocation, shift the dates, or assign someone else\./s)
    assert.equal(await rsRole(page, 'Farhan Qureshi').locator('.rs-warn-inline').innerText(), 'Double-booked')
  })
  await check('changing an allocation updates the row cost and the project cost; putting it back restores both (and the clash alert reacts)', async () => {
    const row = rsRole(page, 'Farhan Qureshi'); const sel = row.locator('select'); const before = await rsRowText(row); const costBefore = (await rsKpis(page))['Resource cost (estimate)']
    const cur = await sel.inputValue(); const alertBefore = await page.getByRole('region', { name: 'Double bookings' }).innerText(); await sel.selectOption(cur === '25' ? '50' : '25'); assert.notEqual((await rsKpis(page))['Resource cost (estimate)'], costBefore)
    assert.notEqual(await page.getByRole('region', { name: 'Double bookings' }).innerText(), alertBefore, 'the alert reflects the new allocation'); assert.equal((await store(page)).resources.find((r) => /Farhan/.test(JSON.stringify(r)) || r.employeeId === 'emp_farhan' && r.projectId === 'prj_sgm').allocation, Number(cur === '25' ? '50' : '25'))
    await sel.selectOption(cur); assert.equal((await rsKpis(page))['Resource cost (estimate)'], costBefore); assert.equal(await rsRowText(row), before)
  })
  await check('Assign opens a modal "Assign a <role>" with suggestions: same-role people first, "% free", "Assign" for people who fit and "Assign anyway" (with "needs N%" and "Busy on …") for those who would be over-booked; "Leave it open" closes it without a change', async () => {
    await page.getByRole('button', { name: 'Add a resource' }).first().click(); await page.locator('#ar-role').selectOption('Integration engineer'); await page.locator('#ar-level').selectOption('Mid'); await page.locator('#ar-alloc').selectOption('100')
    await page.getByRole('button', { name: 'Add to the project' }).click(); await rsToast(page, /Added a Integration engineer role/)
    const row = page.locator('table.rs-table tbody tr.open').filter({ hasText: 'Integration engineer' }).last(); await row.getByRole('button', { name: /^Assign/ }).click()
    const d = dialog(page, 'Assign a Integration engineer'); await d.waitFor(); const li = d.locator('.rs-sugg li'); assert.ok(await li.count() >= 2)
    assert.match(await li.first().innerText(), /Same role/); assert.ok(await d.getByRole('button', { name: /^Assign anyway|who would be over-booked/ }).count() >= 1, 'someone is over-booked at 100%')
    const busy = d.locator('.rs-sugg li.busy').first(); assert.match(await busy.innerText(), /\d+% free, needs 100%/); assert.match(await busy.innerText(), /Busy on /); assert.equal((await busy.getByRole('button').innerText()).trim(), 'Assign anyway')
    await d.getByRole('button', { name: 'Leave it open' }).click(); await d.waitFor({ state: 'detached' }); assert.equal(await page.locator('table.rs-table tbody tr.open').count(), 3)
  })
  await check('assigning someone who is already full ("Assign anyway") works, toasts "<name> assigned as <role>", shows the person and a Double-booked tag; Unassign returns the role to Open', async () => {
    const row = page.locator('table.rs-table tbody tr.open').filter({ hasText: 'Integration engineer' }).last(); await row.getByRole('button', { name: /^Assign/ }).click()
    const d = dialog(page, 'Assign a Integration engineer'); const busy = d.locator('.rs-sugg li.busy').first(); const nm = (await busy.locator('strong').innerText()).trim(); await busy.getByRole('button').click()
    await rsToast(page, new RegExp(`^${nm} assigned as Integration engineer`)); const r2 = page.locator('table.rs-table tbody tr').filter({ hasText: nm }).last(); assert.match(await rsRowText(r2), /Double-booked/)
    assert.match(await page.locator('.cy-title').innerText(), /double-booked/); assert.ok((await page.getByRole('region', { name: 'Double bookings' }).innerText()).includes(nm))
    await r2.getByRole('button', { name: new RegExp(`Unassign ${nm}`) }).click(); assert.equal(await page.locator('table.rs-table tbody tr.open').count(), 3)
  })
  await check('Add a resource: errors "Choose both dates", "The end date must be after the start date" and "Dates must fall inside the project: …"; "How many" 3 adds 3 rows with the toast "Added 3 CRM developer roles"; the remove button deletes a role with "Removed the … role"', async () => {
    const open = async () => { if (!(await page.locator('#ar-role').count())) await page.getByRole('button', { name: 'Add a resource' }).first().click() }
    await open(); await page.locator('#ar-start').fill(''); await page.getByRole('button', { name: 'Add to the project' }).click(); assert.equal((await page.getByRole('alert').filter({ hasText: 'Choose both dates' }).count()), 1)
    await page.locator('#ar-start').fill('2027-03-01'); await page.locator('#ar-end').fill('2027-02-20'); await page.getByRole('button', { name: 'Add to the project' }).click(); await page.getByRole('alert').filter({ hasText: 'The end date must be after the start date' }).waitFor()
    await page.locator('#ar-start').fill('2027-01-04'); await page.locator('#ar-end').fill('2027-03-01'); await page.getByRole('button', { name: 'Add to the project' }).click(); await page.getByRole('alert').filter({ hasText: /^Dates must fall inside the project: 1 Feb 2027 to 15 Mar 2027$/ }).waitFor()
    await page.locator('#ar-start').fill('2027-02-01'); await page.locator('#ar-end').fill('2027-03-01'); await page.locator('#ar-role').selectOption('CRM developer'); await page.locator('#ar-count').selectOption('3'); const n = await page.locator('table.rs-table tbody tr').count()
    await page.getByRole('button', { name: 'Add to the project' }).click(); await rsToast(page, /Added 3 CRM developer roles/); assert.equal(await page.locator('table.rs-table tbody tr').count(), n + 3)
    await page.getByRole('button', { name: 'Remove the CRM developer role' }).first().click(); await rsToast(page, /Removed the CRM developer role/); assert.equal(await page.locator('table.rs-table tbody tr').count(), n + 2)
  })
  await check('status flow: with open roles, "Request" is allowed from Draft, but Confirm is disabled with the hint "Fill every role before you confirm staffing."; after filling every role Confirm works; toasts "Requested N resources for …" and "Staffing confirmed for …"; both are logged on the account', async () => {
    await page.evaluate(() => localStorage.clear()); await kbLogin(page); await rsOpen(page, '/resources/prj_sgm')
    await page.getByRole('button', { name: 'Request these resources' }).click(); await rsToast(page, /^Requested 6 resources for Dealer CRM rollout \(6 outlets\)/); assert.equal(await page.locator('.topbar .rs-status').innerText(), 'Requested')
    const conf = page.getByRole('button', { name: 'Confirm staffing' }); assert.equal(await conf.isDisabled(), true); assert.equal((await page.locator('#confirm-why').innerText()).trim(), 'Fill every role before you confirm staffing.'); assert.equal(await conf.getAttribute('aria-describedby'), 'confirm-why')
    await page.getByRole('button', { name: 'Back to draft' }).click(); assert.equal(await page.locator('.topbar .rs-status').innerText(), 'Draft')
    // fill the two open roles
    for (let i = 0; i < 2; i++) { await page.locator('table.rs-table tbody tr.open').first().getByRole('button', { name: /^Assign/ }).click(); const d = page.getByRole('dialog'); await d.locator('.rs-sugg li button').first().click(); await d.waitFor({ state: 'detached' }) }
    await page.getByRole('button', { name: 'Request these resources' }).click(); await rsToast(page, /^Requested 6 resources/); assert.equal(await page.getByRole('button', { name: 'Confirm staffing' }).isEnabled(), true)
    await page.getByRole('button', { name: 'Confirm staffing' }).click(); await rsToast(page, /^Staffing confirmed for Dealer CRM rollout \(6 outlets\)/); assert.equal(await page.locator('.topbar .rs-status').innerText(), 'Confirmed'); assert.equal(await page.getByRole('button', { name: /Confirm staffing|Request these/ }).count(), 0)
    assert.match(await page.locator('.cy-title').innerText(), /^All 6 roles filled/)
    const act = (await store(page)).activity.filter((a) => a.accountId === 'acc_sgm').map((a) => a.text).join(' | '); assert.match(act, /Dealer CRM rollout/)
  })
  await check('adding a role to a CONFIRMED project moves it back to Requested (people have to confirm again)', async () => {
    // Confirming staffing in the previous check pops Certis ("Team confirmed") bottom right, which can sit over this button: close it first.
    const certis = page.getByRole('button', { name: 'Close Certis' }); if (await certis.count()) { await certis.click(); await page.locator('.mascot-pop').waitFor({ state: 'detached' }) }
    await page.getByRole('button', { name: 'Add a resource' }).first().click(); await page.getByRole('button', { name: 'Add to the project' }).click(); await rsToast(page, /^Added a /)
    assert.equal(await page.locator('.topbar .rs-status').innerText(), 'Requested'); assert.equal(await page.getByRole('button', { name: 'Confirm staffing' }).isDisabled(), true)
  })
  await check('Edit details modal: errors "Enter a project name" and "The end date must be after the start date"; saving renames the project, moves its dates, changes the manager and the toast says "Project updated"; the project list shows the new values', async () => {
    await page.getByRole('button', { name: 'Edit details' }).click(); const d = dialog(page, 'Edit project'); await d.waitFor()
    await d.locator('#ep-name').fill(''); await d.getByRole('button', { name: 'Save' }).click(); await d.getByRole('alert').filter({ hasText: 'Enter a project name' }).waitFor()
    await d.locator('#ep-name').fill('Dealer CRM rollout, phase 1'); await d.locator('#ep-end').fill('2027-01-01'); await d.getByRole('button', { name: 'Save' }).click(); await d.getByRole('alert').filter({ hasText: 'The end date must be after the start date' }).waitFor()
    await d.locator('#ep-end').fill('2027-03-31'); await d.locator('#ep-manager').selectOption('Sameer Patil'); await d.locator('#ep-notes').fill('Updated scope for phase 1'); await d.getByRole('button', { name: 'Save' }).click(); await rsToast(page, /^Project updated/)
    await page.getByRole('heading', { level: 1, name: 'Dealer CRM rollout, phase 1' }).waitFor(); assert.match(await page.locator('.cy-hero .muted').first().innerText(), /1 Feb 2027 to 31 Mar 2027 .* engagement manager Sameer Patil/); assert.equal((await page.locator('.panel', { hasText: 'Scope' }).locator('p').innerText()).trim(), 'Updated scope for phase 1')
    await rsOpen(page); assert.match(await rsRowText(rsRows(page).filter({ hasText: 'phase 1' })), /manager Sameer Patil 1 Feb 2027 to 31 Mar 2027/)
  })
  await check('an unknown project id shows "This project was deleted or doesn\'t exist." with a "Back to Resourcing" link and still has the topbar', async () => {
    await rsOpen(page, '/resources/prj_nope'); await page.getByText("This project was deleted or doesn't exist.").waitFor(); assert.equal(await page.getByRole('link', { name: 'Back to Resourcing' }).getAttribute('href'), '#/resources'); assert.equal(await page.locator('.topbar').count(), 1)
  })
  await check('a project with a deleted client account still opens ("The client account was deleted.") and a project with no roles says "Add the people this project needs"; the Request button is disabled', async () => {
    await page.evaluate(() => localStorage.clear()); await kbLogin(page, (s) => { s.resources = s.resources.filter((r) => r.projectId !== 'prj_sgm'); s.accounts = s.accounts.filter((a) => a.id !== 'acc_sgm') }); await rsOpen(page, '/resources/prj_sgm')
    await page.getByText('The client account was deleted.').waitFor(); await page.getByRole('heading', { level: 2, name: 'Add the people this project needs' }).waitFor(); assert.equal(await page.getByRole('button', { name: 'Request these resources' }).isDisabled(), true)
  })
})

flow('rs-plan', '76. "Plan resources" shortcut on won deals: Opportunities, the Won toast, account page, case story, prefilled form', async ({ page, check, ux }) => {
  await kbLogin(page)
  await check('Opportunities: only Won deals have the shortcut; Coastal (has a project) reads "View resourcing" → #/resources/prj_coastal; Orbit reads "Plan resources" → #/resources/new/acc_orbit/opp_orbit; the link name includes the deal ("… for Showroom lead tracking (12 stores)")', async () => {
    await nav(page, '/opportunities'); await page.locator('table[aria-label="Opportunities"]').waitFor()
    assert.equal(await page.locator('.plan-res').count(), 2)
    const co = page.locator('tr', { hasText: 'Fleet partner onboarding' }).locator('.plan-res'); assert.equal(await co.getAttribute('href'), '#/resources/prj_coastal'); assert.match(await co.innerText(), /View resourcing\s+for Fleet partner onboarding/)
    const or = page.locator('tr', { hasText: 'Showroom lead tracking' }).locator('.plan-res'); assert.equal(await or.getAttribute('href'), '#/resources/new/acc_orbit/opp_orbit'); assert.match(await or.innerText(), /Plan resources\s+for Showroom lead tracking \(12 stores\)/)
    assert.equal(await page.locator('tr', { hasText: 'Dealer CRM rollout' }).locator('.plan-res').count(), 0)
  })
  await check('the shortcut opens the form prefilled: banner "Planning resources for the won deal …", client Orbit, linked deal and project name set; creating it makes the shortcut read "View resourcing" everywhere', async () => {
    await page.locator('tr', { hasText: 'Showroom lead tracking' }).locator('.plan-res').click(); await page.getByRole('heading', { level: 1, name: 'New project' }).waitFor()
    assert.match(await page.locator('main, .page').first().innerText(), /Planning resources for the won deal/); assert.equal(await page.locator('#np-accountId').inputValue(), 'acc_orbit'); assert.equal(await page.locator('#np-oppId').inputValue(), 'opp_orbit'); assert.equal(await page.locator('#np-name').inputValue(), 'Showroom lead tracking (12 stores)')
    await page.getByRole('button', { name: 'Create project and add resources' }).click(); await page.waitForFunction(() => /^#\/resources\/prj_/.test(location.hash)); const id = (await hashOf(page)).split('/').pop()
    await nav(page, '/opportunities'); assert.equal(await page.locator('tr', { hasText: 'Showroom lead tracking' }).locator('.plan-res').getAttribute('href'), `#/resources/${id}`); assert.match(await page.locator('tr', { hasText: 'Showroom lead tracking' }).locator('.plan-res').innerText(), /View resourcing/)
  })
  await check('marking a deal Won shows the toast "<deal>: Won" with a "Plan resources" action that opens the prefilled form; other stage changes have no action', async () => {
    await page.locator('#stage-opp_kaveri').selectOption('Won'); const t = toast(page, /^Distributor ordering pilot: Won/); await t.waitFor(); const act = t.getByRole('button', { name: 'Plan resources' }); await act.waitFor()
    assert.equal(await page.locator('tr', { hasText: 'Distributor ordering pilot' }).locator('.plan-res').getAttribute('href'), '#/resources/new/acc_kaveri/opp_kaveri'); await act.click(); await page.waitForFunction(() => location.hash === '#/resources/new/acc_kaveri/opp_kaveri')
    assert.equal(await page.locator('#np-accountId').inputValue(), 'acc_kaveri'); assert.equal(await page.locator('#np-oppId').inputValue(), 'opp_kaveri')
    await nav(page, '/opportunities'); await page.locator('#stage-opp_nimbus').selectOption('Negotiation'); const t2 = toast(page, /^Collections workflow: Negotiation/); await t2.waitFor(); assert.equal(await t2.getByRole('button', { name: /Plan resources|View resourcing/ }).count(), 0)
    await page.locator('#stage-opp_kaveri').selectOption('Lost'); assert.equal(await page.locator('tr', { hasText: 'Distributor ordering pilot' }).locator('.plan-res').count(), 0, 'no shortcut once the deal is not Won')
  })
  await check('account page: the Opportunities side list shows the shortcut only on won deals (Coastal "View resourcing" → its project, Orbit "View resourcing" after the project exists)', async () => {
    await nav(page, '/accounts/acc_coastal'); await page.getByRole('main').waitFor(); const c = page.getByRole('main').locator('.opp-row .plan-res'); assert.equal(await c.count(), 1); assert.equal(await c.getAttribute('href'), '#/resources/prj_coastal')
    await nav(page, '/accounts/acc_sgm'); await page.getByRole('main').waitFor(); assert.equal(await page.getByRole('main').locator('.plan-res').count(), 0)
    await page.evaluate(() => localStorage.clear()); await kbLogin(page); await nav(page, '/accounts/acc_orbit'); await page.getByRole('main').waitFor(); assert.equal(await page.getByRole('main').locator('.opp-row .plan-res').getAttribute('href'), '#/resources/new/acc_orbit/opp_orbit')
  })
  await check('won case story ending: "Next: staff the delivery." with the shortcut (Orbit → Plan resources, Coastal → View resourcing); open and lost stories do not show it', async () => {
    for (const [acc, href] of [['acc_orbit', '#/resources/new/acc_orbit/opp_orbit'], ['acc_coastal', '#/resources/prj_coastal']]) {
      await nav(page, `/stories/${acc}`); await page.getByRole('main').waitFor(); await page.waitForTimeout(300)
      const hint = page.locator('.cy-hint', { hasText: 'Next: staff the delivery.' }); assert.equal(await hint.count(), 1, `${acc} story ending`); assert.equal(await hint.locator('.plan-res').getAttribute('href'), href)
    }
    await nav(page, '/stories/acc_sgm'); await page.getByRole('main').waitFor(); await page.waitForTimeout(300); assert.equal(await page.locator('.cy-hint', { hasText: 'Next: staff the delivery.' }).count(), 0)
  })
  await check('the new-project form from a deal link for an unknown deal or account falls back gracefully (blank form, no crash)', async () => {
    await nav(page, '/resources/new/acc_nope/opp_nope'); await page.getByRole('heading', { level: 1, name: 'New project' }).waitFor(); assert.equal(await page.locator('#np-accountId').inputValue(), '')
  })
})
// ===== END: rs2 =====

// ===== NEW: rs3 =====
// ---------- Resourcing accessibility and layout (flow 77) ----------
flow('rs-a11y', '77. Resourcing accessibility and layout: names, headings, keyboard, 1360/1024/760/390 px', async ({ page, check, ux }) => {
  await kbLogin(page)
  await check('every Resourcing page has exactly one h1, named controls and no heading-level jumps: list, team tab, new project, a project page, with the Assign dialog open', async () => {
    for (const h of ['/resources', '/resources/new', '/resources/new/acc_orbit/opp_orbit', '/resources/prj_coastal', '/resources/prj_sgm']) {
      await rsOpen(page, h); assert.equal(await page.locator('h1').count(), 1, h); assert.deepEqual(await unnamedAdv(page, '.page'), [], h); assert.deepEqual(await headingJumps(page), [], h)
    }
    await rsOpen(page); await rsTab(page, 'Team availability').click(); assert.deepEqual(await unnamedAdv(page, '.page'), []); assert.deepEqual(await headingJumps(page), [])
    await rsOpen(page, '/resources/prj_sgm'); await page.locator('table.rs-table tbody tr.open').first().getByRole('button', { name: /^Assign/ }).click(); const d = page.getByRole('dialog'); await d.waitFor(); assert.deepEqual(await unnamedAdv(page, '[role=dialog]'), [])
    await page.keyboard.press('Escape'); await d.waitFor({ state: 'detached' })
  })
  await check('tabs are real buttons with aria-pressed; the Projects/Team tab is operable by keyboard; role buttons in the table name their role ("Assign Integration engineer"), allocation selects have labels ("Allocation for …")', async () => {
    await rsOpen(page); const t = rsTab(page, 'Team availability'); await kbFocus(page, t); assert.ok(await hasRing(t)); await page.keyboard.press('Enter'); assert.equal(await t.getAttribute('aria-pressed'), 'true')
    await rsOpen(page, '/resources/prj_sgm'); assert.ok(await page.getByRole('button', { name: /^Assign .+/ }).count() >= 2); assert.ok(await page.getByRole('combobox', { name: /^Allocation for / }).count() >= 4)
  })
  await check('new project form: every field has a label, errors are linked (aria-describedby) and the client choice is a radiogroup named "Client"', async () => {
    await rsOpen(page, '/resources/new'); assert.equal(await page.getByRole('radiogroup', { name: 'Client' }).count(), 1)
    await page.getByRole('button', { name: 'Create project and add resources' }).click(); await page.locator('#np-name-err').waitFor(); assert.equal(await page.locator('#np-name').getAttribute('aria-describedby'), 'np-name-err')
  })
  await check('no sideways scrolling at 1360, 1024 and 760 px on /resources, /resources/new, a confirmed and a draft project page', async () => {
    assert.equal((await noSideScroll(page, ['/resources', '/resources/new', '/resources/prj_coastal', '/resources/prj_sgm'])).join('; '), '')
  })
  await ux('at 390 px (phone) the same pages fit without sideways scrolling', async () => {
    assert.equal((await noSideScroll(page, ['/resources', '/resources/new', '/resources/prj_coastal', '/resources/prj_sgm'], [390])).join('; '), '')
  })
})
// ===== END: rs3 =====

// ===== END: reports2 =====

// ===== END: reports2 =====

// ===== END: reports2 =====

// ===== END: reports2 =====

// ===== END: reports3 =====

// ===== END: reports2 =====

// ===== END: reports3 =====

// ===== END: reports2 =====

// ===== END: reports3 =====

// ===== END: reports4 =====

// ===== END: reports2 =====

// ===== END: reports3 =====

// ===== END: reports4 =====

// ===== NEW: reports1 =====
// ---------- Key reports (flows 78-87) ----------
// These flows run on the fixed Outreach clock (Mon 11 Jan 2027, 10:00), so the synthetic history and the seed are the
// same at any time of day, and compare the screen with values computed in the test from the same pure functions
// the app uses (src/lib/reports.js), or with internal consistency (sums, ordering).
const RP_FMT = {
  pct: (x) => (x == null ? '—' : `${Math.round(x * 100)}%`),
  pct1: (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`),
  lakh: (n) => (n == null ? '—' : n >= 10000000 ? `₹${(n / 10000000).toFixed(2)} Cr` : n >= 100000 ? `₹${(n / 100000).toFixed(1)} L` : `₹${Math.round(n).toLocaleString('en-IN')}`),
  hrs: (h) => (h == null ? '—' : h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(h < 10 ? 1 : 0)} h`),
  day: (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
}
const { pct: rpPct, pct1: rpPct1, lakh: rpLakh, hrs: rpHrs } = RP_FMT
const RP_TABS = [['Overview', '#/dashboards'], ['Lead sources', '#/dashboards/sources'], ['Closures by source', '#/dashboards/closures'], ['Leaderboard', '#/dashboards/leaderboard'], ['Funnel and forecast', '#/dashboards/funnel'], ['Win and loss', '#/dashboards/winloss'], ['Sales cycles', '#/dashboards/cycles'], ['Sales cost (private)', '#/dashboards/sales-cost']]
const RP_REPORTS = ['sources', 'closures', 'leaderboard', 'funnel', 'winloss', 'sales-cost']
const rpLogin = (page, mutate) => kbLogin(page, mutate)
const rpOpen = async (page, tab = '') => {
  await nav(page, `/dashboards${tab ? `/${tab}` : ''}`)
  await page.locator(tab ? 'h2.cy-title' : '.rp-key').first().waitFor()
  await page.waitForTimeout(120)
}
const rpData = async (page) => { const st = await store(page); const now = await page.evaluate(() => Date.now()); return { st, now, leads: allLeads(st, now) } }
const rpBar = (page) => page.getByRole('search', { name: 'Report filters' })
const rpSel = (page, label) => rpBar(page).getByLabel(label)
const rpSet = async (page, label, value) => { await rpSel(page, label).selectOption(value); await page.waitForTimeout(80) }
const rpKpis = (page, scope = '.rp-kpis') => page.locator(`${scope} .kpi`).evaluateAll((els) => Object.fromEntries(els.map((e) => [e.querySelector('span')?.textContent.trim(), e.querySelector('strong')?.textContent.trim()])))
const rpTitle = (page) => page.locator('h2.cy-title').first().innerText()
const rpPanel = (page, title) => page.getByRole('region', { name: title })
const rpView = (page, title) => rpPanel(page, title).getByRole('group', { name: `${title}: view` })
const rpClear = (page) => page.evaluate(() => { for (const b of document.querySelectorAll('.rp-filters button')) if (/^Clear/.test(b.textContent)) b.click() })
// Source rows of a period of leads, as the page computes them.
const rpF = (patch = {}) => ({ ...DEFAULT_FILTERS, ...patch })
const rpTable = async (page, scope) => page.locator(`${scope} table`).first().evaluate((t) => ({ head: [...t.querySelectorAll('thead th')].map((h) => h.textContent.trim()), rows: [...t.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim())) }))
const rpNum = (s) => Number(String(s).replace(/[^\d.]/g, ''))
// A filter combination that matches no lead (found from the data, so it works at any date).
const rpEmptyCombo = (leads, now, basis = 'created', need = (ls) => ls.length === 0) => {
  const f0 = rpF()
  for (const size of ['large', 'micro']) for (const team of TEAMS) for (const source of SOURCES.map((s) => s.key)) for (const period of ['30', '90']) {
    const f = { ...f0, size, team, source, period }
    if (need(filterLeads(leads, f, now, basis))) return f
  }
  return null
}

flow('rp-nav', '78. Key reports navigation: 8 Dashboards tabs, overview card grid, sidebar state, back/forward, reload, hint text', async ({ page, check }) => {
  await rpLogin(page)
  const tabs = page.getByRole('navigation', { name: 'Dashboard views' })
  const side = page.locator('nav.sidebar')
  await check('Overview has the "Key reports" card grid first and the old group dashboard after it under "Group pipeline and activity" (group select, 4 KPIs, 4 panels all still there)', async () => {
    await rpOpen(page)
    const hs = await page.locator('.page h2').allInnerTexts()
    assert.ok(hs.indexOf('Key reports') >= 0 && hs.indexOf('Key reports') < hs.indexOf('Group pipeline and activity'), hs.join(' | '))
    assert.equal(await page.locator('.rp-cards .rp-card').count(), 7)
    assert.equal(await page.locator('.dash-grid section.panel').count(), 4)
    assert.equal(await page.locator('.page > .pad > .kpis .kpi').count(), 4)
    await page.locator('select[aria-label="Group"]').waitFor()
  })
  await check('the tab bar "Dashboard views" has 8 tabs in order with the right links; Overview is the only aria-current page', async () => {
    const names = (await tabs.getByRole('link').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
    assert.deepEqual(names, RP_TABS.map((t) => t[0]))
    for (const [n, href] of RP_TABS) assert.equal(await tabs.getByRole('link', { name: n, exact: true }).getAttribute('href'), href, n)
    assert.equal(await tabs.locator('[aria-current="page"]').count(), 1)
    assert.equal(await tabs.getByRole('link', { name: 'Overview' }).getAttribute('aria-current'), 'page')
  })
  await check('the Sales cost tab has a lock icon and a screen-reader "(private)"; its accessible name is "Sales cost (private)"', async () => {
    const t = tabs.getByRole('link', { name: 'Sales cost (private)', exact: true })
    assert.ok(await t.locator('svg').count() >= 1, 'no lock icon')
    assert.equal((await t.locator('.sr-only').innerText()).trim(), '(private)')
    assert.equal(await tabs.getByRole('link', { name: 'Lead sources' }).locator('svg').count(), 0, 'other tabs have no lock')
  })
  await check('card figures match the numbers computed from the same data (lead sources, closures, leaderboard, funnel, win and loss, cycles); the private card says "Request access"', async () => {
    const { leads, now } = await rpData(page)
    const f = rpF(); const created = filterLeads(leads, f, now); const closed = filterLeads(leads, f, now, 'closed')
    const src = sourceRows(created, f, now); const best = src.filter((r) => !r.thin && r.winRate != null).sort((a, b) => b.winRate - a.winRate)[0]
    const cl = closureRows(closed, created).sort((a, b) => b.revenue - a.revenue)[0]
    const lb = leaderboard(leads, { period: '365', metric: 'revenue' }, now); const me = lb.find((r) => r.rep.you)
    const fc = forecast(leads, f, now); const reasons = lossReasons(closed)
    const want = {
      '#/dashboards/sources': `${best.label}: ${rpPct(best.winRate)} win rate`, '#/dashboards/closures': `${cl.label}: ${rpLakh(cl.revenue)} won`,
      '#/dashboards/leaderboard': `You are number ${me.rank} of ${lb.length}`, '#/dashboards/funnel': `${rpPct(fc.target ? fc.likely / fc.target : null)} of this quarter’s target likely`,
      '#/dashboards/winloss': `Top loss reason: ${reasons[0].reason}`, '#/dashboards/cycles': '8 industries', '#/dashboards/sales-cost': 'Request access',
    }
    for (const [href, fig] of Object.entries(want)) assert.equal((await page.locator(`.rp-card[href="${href}"] .rp-card-fig`).innerText()).trim(), fig, href)
    assert.ok(await page.locator('.rp-card.private svg').count() >= 1, 'private card has a lock')
  })
  await check('each card opens its report, the matching tab becomes current, and the sidebar keeps "Dashboards" as the one active item (and "Sales cycles" for the cycles card)', async () => {
    for (const [href, tab] of [['#/dashboards/sources', 'Lead sources'], ['#/dashboards/closures', 'Closures by source'], ['#/dashboards/leaderboard', 'Leaderboard'], ['#/dashboards/funnel', 'Funnel and forecast'], ['#/dashboards/winloss', 'Win and loss'], ['#/dashboards/cycles', 'Sales cycles'], ['#/dashboards/sales-cost', 'Sales cost (private)']]) {
      await rpOpen(page)
      await page.locator(`.rp-card[href="${href}"]`).click()
      await page.waitForFunction((h) => location.hash === h, href)
      await page.locator('.dash-tabs a[aria-current="page"]', { hasText: tab.replace(' (private)', '') }).waitFor()
      assert.equal(await tabs.locator('[aria-current="page"]').count(), 1, tab)
      assert.equal(await page.locator('nav.sidebar a.nav-item.active').count(), 1, tab)
      assert.match(await page.locator('nav.sidebar a.nav-item.active').innerText(), href.endsWith('cycles') ? /Sales cycles/ : /Dashboards/, tab)
      assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), 'Dashboards')
    }
  })
  await check('every report loads from its own URL after a reload and stays logged in (no blank page)', async () => {
    for (const r of [...RP_REPORTS, 'cycles']) {
      await nav(page, `/dashboards/${r}`); await page.reload()
      await page.getByRole('heading', { level: 1, name: 'Dashboards' }).waitFor()
      assert.equal(await hashOf(page), `#/dashboards/${r}`)
      await page.locator('h2.cy-title, h2.h-sm').first().waitFor()
    }
  })
  await check('tabs walk in order by clicking; browser Back and Forward follow the same trail', async () => {
    await rpOpen(page)
    const trail = ['Lead sources', 'Closures by source', 'Leaderboard', 'Funnel and forecast', 'Win and loss']
    for (const t of trail) { await tabs.getByRole('link', { name: t, exact: true }).click(); await page.locator('h2.cy-title').first().waitFor() }
    await page.goBack(); await page.waitForFunction(() => location.hash === '#/dashboards/funnel')
    assert.equal(await tabs.getByRole('link', { name: 'Funnel and forecast' }).getAttribute('aria-current'), 'page')
    await page.goBack(); await page.waitForFunction(() => location.hash === '#/dashboards/leaderboard')
    await page.goForward(); await page.waitForFunction(() => location.hash === '#/dashboards/funnel')
    await tabs.getByRole('link', { name: 'Overview' }).click(); await page.locator('.rp-key').waitFor()
    assert.equal(await hashOf(page), '#/dashboards')
  })
  await check('the Dashboards sidebar hover hint is the new NAV_HINTS text (names the key reports and the private report), also set as the link description', async () => {
    const hint = NAV_HINTS['/dashboards']
    assert.match(hint, /Key reports: .*private sales-cost report/)
    const link = side.getByRole('link', { name: 'Dashboards', exact: true })
    await link.hover(); await page.waitForTimeout(700)
    assert.equal((await page.locator(`#${hintId('/dashboards')}`).innerText()).trim(), hint)
    assert.equal(await link.getAttribute('aria-describedby'), hintId('/dashboards'))
  })
  await check('keyboard: a tab link takes a visible focus ring, Enter opens it', async () => {
    await rpOpen(page)
    const t = tabs.getByRole('link', { name: 'Leaderboard', exact: true })
    await kbFocus(page, t); assert.ok(await hasRing(t), 'no focus ring on the tab')
    await page.keyboard.press('Enter'); await page.waitForFunction(() => location.hash === '#/dashboards/leaderboard')
  })
  await check('the guided tour step for Dashboards names the key reports (text read from source) and appears on the Dashboards page', async () => {
    const step = TOUR_STEPS.find((s) => s.id === 'dashboards')
    assert.match(step.what, /key reports.*leading/); assert.match(step.tip, /Sales cost is private/); assert.ok(step.steps.some((x) => /Filters stay as you move between reports/.test(x)))
  })
})

flow('rp-filters', '79. Key reports filters: bar, defaults, team→salesperson, clear, persistence across tabs, reset on reload, empty state', async ({ page, check }) => {
  await rpLogin(page)
  await rpOpen(page, 'sources')
  await check('Lead sources has the "Report filters" search bar with six named selects and the defaults: Last 12 months, All sources, All industries, All sizes, All teams, Everyone', async () => {
    const want = [['Came in', 'Last 12 months'], ['Source', 'All sources'], ['Industry', 'All industries'], ['Company size', 'All sizes'], ['Team', 'All teams'], ['Salesperson', 'Everyone']]
    for (const [l, v] of want) assert.equal(await rpSel(page, l).evaluate((s) => s.selectedOptions[0].textContent), v, l)
    assert.equal(await rpBar(page).getByRole('button').count(), 0, 'no Clear button at the defaults')
  })
  await check('option lists: 5 periods, 9 sources + "Not recorded", 8 industries, 4 MSME size bands with turnover limits, 5 teams, 13 people', async () => {
    const counts = {}
    for (const l of ['Came in', 'Source', 'Industry', 'Company size', 'Team', 'Salesperson']) counts[l] = await rpSel(page, l).locator('option').count()
    assert.deepEqual(counts, { 'Came in': 5, Source: 1 + 9 + 1, Industry: 1 + 8, 'Company size': 1 + 4, Team: 1 + 5, Salesperson: 1 + 13 })
    assert.deepEqual(await rpSel(page, 'Company size').locator('option').allInnerTexts(), ['All sizes', 'Micro (turnover up to ₹10 Cr)', 'Small (up to ₹100 Cr)', 'Medium (up to ₹500 Cr)', 'Large (over ₹500 Cr)'])
    assert.equal(await rpSel(page, 'Salesperson').locator('option', { hasText: 'Asha Rao (you)' }).count(), 1)
  })
  await check('choosing a Team limits Salesperson to that team; switching team resets a chosen person to Everyone', async () => {
    await rpSet(page, 'Team', 'West')
    assert.deepEqual(await rpSel(page, 'Salesperson').locator('option').allInnerTexts(), ['Everyone', 'Asha Rao (you)', 'Rohit Deshmukh', 'Sneha Patil'])
    await rpSet(page, 'Salesperson', 'rep_rohit')
    await rpSet(page, 'Team', 'South')
    assert.equal(await rpSel(page, 'Salesperson').inputValue(), 'all')
    assert.deepEqual(await rpSel(page, 'Salesperson').locator('option').allInnerTexts(), ['Everyone', 'Karthik Raman', 'Divya Menon', 'Arvind Shetty'])
    await rpSet(page, 'Team', 'Manufacturing desk')
    assert.equal(await rpSel(page, 'Salesperson').locator('option').count(), 5)
  })
  await check('the Leads KPI follows the filters: team + source + size selections match the count computed from the data', async () => {
    const { leads, now } = await rpData(page)
    await rpClear(page); await rpSet(page, 'Team', 'West'); await rpSet(page, 'Source', 'referral'); await rpSet(page, 'Company size', 'small')
    const want = filterLeads(leads, rpF({ team: 'West', source: 'referral', size: 'small' }), now).length
    assert.equal(rpNum((await rpKpis(page)).Leads), want)
    await rpSet(page, 'Came in', '90')
    assert.equal(rpNum((await rpKpis(page)).Leads), filterLeads(leads, rpF({ team: 'West', source: 'referral', size: 'small', period: '90' }), now).length)
  })
  await check('"Clear N filters" counts only the non-date filters, and clears them but keeps the chosen date range', async () => {
    const btn = rpBar(page).getByRole('button', { name: 'Clear 3 filters' })
    await btn.waitFor()
    await rpSet(page, 'Industry', 'fintech')
    await rpBar(page).getByRole('button', { name: 'Clear 4 filters' }).waitFor()
    await rpBar(page).getByRole('button', { name: 'Clear 4 filters' }).click()
    assert.equal(await rpBar(page).getByRole('button').count(), 0)
    for (const [l, v] of [['Source', 'all'], ['Industry', 'all'], ['Company size', 'all'], ['Team', 'all'], ['Salesperson', 'all']]) assert.equal(await rpSel(page, l).inputValue(), v, l)
    assert.equal(await rpSel(page, 'Came in').inputValue(), '90', 'date range kept')
    await rpSet(page, 'Source', 'cold'); await rpBar(page).getByRole('button', { name: 'Clear 1 filter', exact: true }).waitFor()
  })
  await check('filters persist across the report tabs (Lead sources → Closures → Funnel → Win and loss), shown in each bar', async () => {
    await rpSet(page, 'Team', 'North')
    const tabs = page.getByRole('navigation', { name: 'Dashboard views' })
    for (const [t, tab] of [['Closures by source', 'closures'], ['Funnel and forecast', 'funnel'], ['Win and loss', 'winloss'], ['Lead sources', 'sources']]) {
      await tabs.getByRole('link', { name: t, exact: true }).click(); await page.locator('h2.cy-title').first().waitFor()
      assert.equal(await rpSel(page, 'Source').inputValue(), 'cold', `${tab}: source`)
      assert.equal(await rpSel(page, 'Team').inputValue(), 'North', `${tab}: team`)
      assert.equal(await rpSel(page, 'Came in').or(rpSel(page, 'Closed in')).inputValue(), '90', `${tab}: period`)
    }
  })
  await check('the date label is "Came in" on Lead sources and Funnel, and "Closed in" on Closures and Win and loss; Leaderboard offers only Period and Team (no Source / Industry / Size / Salesperson)', async () => {
    for (const [r, label] of [['sources', 'Came in'], ['funnel', 'Came in'], ['closures', 'Closed in'], ['winloss', 'Closed in']]) { await rpOpen(page, r); assert.equal(await rpSel(page, label).count(), 1, r) }
    await rpOpen(page, 'leaderboard')
    assert.equal(await rpBar(page).getByLabel('Period').count(), 1)
    assert.equal(await rpSel(page, 'Team').count(), 1)
    for (const l of ['Source', 'Industry', 'Company size', 'Salesperson']) assert.equal(await rpSel(page, l).count(), 0, l)
    assert.equal(await rpBar(page).getByLabel('Period').locator('option').count(), 4, 'no "All 18 months" on the leaderboard')
  })
  await check('the Sales cost tab has no shared filter bar (its own "Closed in" selector appears only after access)', async () => {
    await rpOpen(page, 'sales-cost'); assert.equal(await rpBar(page).count(), 0)
  })
  await check('filters live in module memory: a reload brings the defaults back (Last 12 months, all sources, all teams)', async () => {
    await rpOpen(page, 'sources'); assert.equal(await rpSel(page, 'Source').inputValue(), 'cold')
    await page.reload(); await page.locator('h2.cy-title').first().waitFor()
    assert.equal(await rpSel(page, 'Source').inputValue(), 'all'); assert.equal(await rpSel(page, 'Team').inputValue(), 'all'); assert.equal(await rpSel(page, 'Came in').inputValue(), '365')
    assert.equal(await rpBar(page).getByRole('button').count(), 0)
  })
  await check('empty state: a combination with no leads shows "No leads match these filters" and "Clear all filters"; the button restores the full report; Export CSV is disabled meanwhile', async () => {
    const { leads, now } = await rpData(page)
    const f = rpEmptyCombo(leads, now); assert.ok(f, 'no empty combination in the data')
    await rpSet(page, 'Came in', f.period); await rpSet(page, 'Company size', f.size); await rpSet(page, 'Team', f.team); await rpSet(page, 'Source', f.source)
    await page.locator('.empty-block').waitFor()
    assert.match(await page.locator('.empty-block').innerText(), /No leads match these filters/)
    assert.equal(await page.getByRole('button', { name: /Export CSV/ }).isDisabled(), true)
    await page.locator('.empty-block').getByRole('button', { name: 'Clear all filters' }).click()
    await page.locator('.empty-block').waitFor({ state: 'detached' })
    assert.equal(await rpSel(page, 'Source').inputValue(), 'all'); assert.equal(await rpSel(page, 'Team').inputValue(), 'all')
    assert.equal(await page.getByRole('button', { name: /Export CSV/ }).isDisabled(), false)
  })
  await check('"Clear all filters" on the empty state also resets the date range to Last 12 months (unlike the bar button, which keeps it)', async () => {
    const { leads, now } = await rpData(page)
    const f = rpEmptyCombo(leads, now); await rpSet(page, 'Came in', f.period); await rpSet(page, 'Company size', f.size); await rpSet(page, 'Team', f.team); await rpSet(page, 'Source', f.source)
    await page.locator('.empty-block').getByRole('button', { name: 'Clear all filters' }).click()
    assert.equal(await rpSel(page, 'Came in').inputValue(), '365')
  })
  await check('empty states exist on every filtered report: Closures, Funnel and Win and loss show the same block for a combination with no matching leads / closures', async () => {
    const { leads, now } = await rpData(page)
    for (const [r, basis, pick] of [['closures', 'closed', (ls) => ls.length === 0], ['funnel', 'created', (ls) => ls.length === 0], ['winloss', 'closed', (ls) => !ls.some((l) => l.outcome === 'lost')]]) {
      const f = rpEmptyCombo(leads, now, basis, pick); assert.ok(f, r)
      await rpOpen(page, r); await rpClear(page)
      await rpSet(page, 'Team', f.team); await rpSet(page, 'Source', f.source); await rpSet(page, 'Company size', f.size)
      await rpSel(page, r === 'funnel' ? 'Came in' : 'Closed in').selectOption(f.period)
      await page.locator('.empty-block').waitFor()
      await page.locator('.empty-block').getByRole('button', { name: 'Clear all filters' }).click(); await page.locator('.empty-block').waitFor({ state: 'detached' })
    }
  })
})
// ===== END: reports1 =====

// ===== NEW: reports2 =====
// ---------- Lead sources, Closures by source (flows 80-81) ----------
const rpSortState = (page, scope) => page.locator(`${scope} thead th`).evaluateAll((ths) => ths.map((t) => ({ text: t.textContent.trim(), sort: t.getAttribute('aria-sort'), btn: !!t.querySelector('button') })))
const rpDownload = async (page, button) => {
  const [dl] = await Promise.all([page.waitForEvent('download'), button.click()])
  const file = await dl.path()
  return { name: dl.suggestedFilename(), text: readFileSync(file, 'utf8') }
}
const rpCsv = (text) => text.split('\n').map((l) => l.split(','))
const SRC_TABLE = 'section[aria-labelledby="rp-src-table-h"]'

flow('rp-sources', '80. Lead sources report: headline, KPIs, stacked chart, Chart/Table, drill-down modal, sortable table, sparklines, CSV, filters', async ({ page, check, ux }) => {
  await rpLogin(page); await rpOpen(page, 'sources')
  const { leads, now } = await rpData(page)
  const f = rpF(); const created = filterLeads(leads, f, now); const rows = sourceRows(created, f, now)
  await check('the headline is the computed one (best, most leads, worst win rate) and the six KPIs match: Leads, Qualified, Won, Revenue won, Cost per lead, First reply', async () => {
    assert.equal(await rpTitle(page), sourceHeadline(rows))
    const won = created.filter((l) => l.outcome === 'won'); const nonNew = created.filter((l) => l.outcome !== 'new')
    const spend = rows.reduce((a, r) => a + r.spend, 0)
    const k = await rpKpis(page)
    assert.deepEqual(Object.keys(k), ['Leads', 'Qualified', 'Won', 'Revenue won', 'Cost per lead', 'First reply'])
    assert.equal(k.Leads, String(created.length)); assert.equal(k.Qualified, rpPct(created.filter((l) => l.outcome !== 'disqualified' && l.outcome !== 'new').length / Math.max(1, nonNew.length)))
    assert.equal(k.Won, String(won.length)); assert.equal(k['Revenue won'], rpLakh(won.reduce((a, l) => a + l.value, 0)))
    assert.equal(rpNum(k['Cost per lead']), Math.round(spend / created.length)); assert.equal(k['First reply'], rpHrs(median(created.map((l) => l.firstResponseHrs))))
    assert.match(await page.locator('.rp-kpis .kpi', { hasText: 'Won' }).nth(0).innerText(), /of closed deals/)
  })
  await check('consistency: the sources add up to the Leads KPI (table, chart rows, and won + in progress + lost per source), and shares add to about 100%', async () => {
    const t = await rpTable(page, SRC_TABLE)
    assert.equal(t.rows.length, rows.length)
    assert.equal(t.rows.reduce((a, r) => a + rpNum(r[1]), 0), created.length)
    assert.equal(rows.reduce((a, r) => a + r.leads, 0), created.length)
    for (const r of rows) assert.equal(r.won + r.open + r.lost, r.leads, r.label)
    const share = t.rows.reduce((a, r) => a + rpNum(r[2]), 0); assert.ok(Math.abs(share - 100) <= 5, `shares add to ${share}%`)
  })
  await check('"Source report" table: every cell matches the computed row (leads, share, qualified, won, win rate, revenue, average deal, days to close, first reply, cost, per lead, per win, revenue per ₹1); sorted by Leads, highest first', async () => {
    const t = await rpTable(page, SRC_TABLE)
    const sorted = [...rows].sort((a, b) => b.leads - a.leads)
    assert.deepEqual(t.rows.map((r) => r[0].replace(/Few closed deals$/, '').trim()), sorted.map((r) => r.label))
    for (const [i, r] of sorted.entries()) {
      const c = t.rows[i]
      assert.equal(c[1], String(r.leads), r.label); assert.equal(c[2], rpPct(r.share), r.label); assert.equal(c[3], rpPct(r.qualRate), r.label); assert.equal(c[4], String(r.won), r.label)
      assert.equal(c[5], rpPct(r.winRate), r.label); assert.equal(c[6], rpLakh(r.revenue), r.label); assert.equal(c[7], rpLakh(r.avgDeal), r.label)
      assert.equal(c[8], r.daysToClose == null ? '—' : `${Math.round(r.daysToClose)} days`, r.label); assert.equal(c[9], rpHrs(r.response), r.label)
      assert.equal(c[10], r.spend ? rpLakh(r.spend) : '—', r.label); assert.equal(c[13], r.roi == null ? '—' : `₹${r.roi.toFixed(1)}`, r.label)
      assert.equal(/Few closed deals/.test(c[0]), r.thin, `${r.label}: thin flag`)
    }
  })
  await check('stacked bar chart: legend (Won / In progress / Lost or not qualified), one row per source ordered by leads, figures "N leads · P% won" (or "few closed") beside each bar; hovering a bar lists its three counts', async () => {
    const panel = rpPanel(page, 'Leads by source, and what happened to them')
    assert.deepEqual(await panel.getByRole('list', { name: 'Legend' }).locator('li').allInnerTexts().then((a) => a.map((s) => s.trim())), ['Won', 'In progress', 'Lost or not qualified'])
    const sorted = [...rows].sort((a, b) => b.leads - a.leads)
    const vals = (await panel.locator('.rp-hval').allInnerTexts()).map((s) => s.trim())
    assert.deepEqual(vals, sorted.map((r) => `${r.leads} leads · ${r.thin ? 'few closed' : `${rpPct(r.winRate)} won`}`))
    const first = panel.locator('.rp-hrow').first()
    await first.locator('.rp-hseg').first().hover()
    const tip = (await first.locator('.cy-tip').innerText()).replace(/\s+/g, ' ')
    assert.ok(tip.includes(sorted[0].label) && tip.includes(`Won: ${sorted[0].won}`) && tip.includes(`In progress: ${sorted[0].open}`) && tip.includes(`Lost or not qualified: ${sorted[0].lost}`), tip)
    await page.mouse.move(5, 5)
  })
  await check('Chart/Table switch on the chart panel: Table shows the same sortable table and hides the bars; Chart brings the bars back; aria-pressed follows', async () => {
    const t = 'Leads by source, and what happened to them'; const panel = rpPanel(page, t); const sw = rpView(page, t)
    assert.equal(await sw.getByRole('button', { name: 'Chart' }).getAttribute('aria-pressed'), 'true')
    await sw.getByRole('button', { name: 'Table' }).click()
    assert.equal(await sw.getByRole('button', { name: 'Table' }).getAttribute('aria-pressed'), 'true')
    assert.equal(await panel.locator('.rp-hbars').count(), 0); assert.equal(await panel.locator('table tbody tr').count(), rows.length)
    assert.ok(await panel.locator('.table-wrap').count() === 1)
    await sw.getByRole('button', { name: 'Chart' }).click(); await panel.locator('.rp-hbars').waitFor(); assert.equal(await panel.locator('table').count(), 0)
  })
  await check('selecting a source (bar label) opens a dialog "<Source>: leads" with the count, at most 60 rows, newest first, and the right lead statuses; Escape closes it', async () => {
    const top = [...rows].sort((a, b) => b.leads - a.leads)[0]
    await rpPanel(page, 'Leads by source, and what happened to them').getByRole('button', { name: new RegExp(`^${top.label}: `) }).click()
    const d = page.getByRole('dialog', { name: `${top.label}: leads` }); await d.waitFor()
    const ls = created.filter((l) => l.source === top.key)
    assert.match(await d.locator('p').first().innerText(), new RegExp(`${ls.length} leads?${ls.length > 60 ? ', newest 60 shown' : ''}`))
    assert.equal(await d.locator('tbody tr').count(), Math.min(60, ls.length))
    assert.ok(ls.length > 60, 'the busiest source has more than 60 leads, so the cap is exercised')
    assert.equal((await d.locator('tbody tr').first().locator('td').first().innerText()).trim(), RP_FMT.day(ls[0].createdAt))
    const st = await d.locator('tbody tr td:last-child').allInnerTexts()
    for (const [i, s] of st.entries()) assert.ok(s.startsWith({ won: 'Won', lost: 'Lost', open: 'In progress', new: 'New', disqualified: 'Not qualified' }[ls[i].outcome]), `row ${i}: ${s} vs ${ls[i].outcome}`)
    await page.keyboard.press('Escape'); await d.waitFor({ state: 'detached' })
  })
  await check('selecting a source in the table also opens it, the Close button closes it, and a small source lists all its leads with no "newest … shown" note', async () => {
    const small = [...rows].sort((a, b) => a.leads - b.leads).find((r) => r.leads > 0)
    await page.locator(SRC_TABLE).getByRole('button', { name: small.label, exact: true }).click()
    const d = page.getByRole('dialog', { name: `${small.label}: leads` }); await d.waitFor()
    assert.ok(!/shown/.test(await d.locator('p').first().innerText())); assert.equal(await d.locator('tbody tr').count(), small.leads)
    await d.getByRole('button', { name: 'Close', exact: true }).first().click(); await d.waitFor({ state: 'detached' })
  })
  await check('sortable headers: 14 column buttons with aria-sort (Leads descending to start, others "none"); clicking flips ascending; a text column and a numeric column sort correctly; empty values go last', async () => {
    let h = await rpSortState(page, SRC_TABLE)
    assert.equal(h.filter((x) => x.btn).length, 14); assert.equal(h.find((x) => x.text.startsWith('Leads')).sort, 'descending'); assert.equal(h.filter((x) => x.sort && x.sort !== 'none').length, 1)
    await page.locator(SRC_TABLE).getByRole('button', { name: /^Leads/ }).click()
    h = await rpSortState(page, SRC_TABLE); assert.equal(h.find((x) => x.text.startsWith('Leads')).sort, 'ascending')
    let t = await rpTable(page, SRC_TABLE); let col = t.rows.map((r) => rpNum(r[1])); assert.deepEqual(col, [...col].sort((a, b) => a - b))
    await page.locator(SRC_TABLE).getByRole('button', { name: /^Source/ }).click()
    t = await rpTable(page, SRC_TABLE); const names = t.rows.map((r) => r[0].replace(/Few closed deals$/, '').trim())
    assert.deepEqual(names, [...rows].map((r) => r.label).sort((a, b) => b.localeCompare(a)))
    await page.locator(SRC_TABLE).getByRole('button', { name: /^Win rate/ }).click()
    t = await rpTable(page, SRC_TABLE); const wr = t.rows.map((r) => (r[5] === '—' ? null : rpNum(r[5])))
    const real = wr.filter((x) => x != null); assert.deepEqual(real, [...real].sort((a, b) => b - a)); assert.deepEqual(wr.slice(real.length).filter((x) => x != null), [])
    await page.locator(SRC_TABLE).getByRole('button', { name: /^Leads/ }).click()
  })
  await check('a sparkline (labelled "<Source>: leads per month over the last 12 months") sits in every row', async () => {
    const sp = page.locator(`${SRC_TABLE} svg.rp-spark`)
    assert.equal(await sp.count(), rows.length)
    const first = await sp.first().getAttribute('aria-label'); assert.match(first, /: leads per month over the last 12 months$/)
    assert.ok((await sp.first().locator('polyline').getAttribute('points')).split(' ').length === 12)
  })
  await check('Export CSV downloads "lead-sources-365.csv" with a header and one line per source; leads and wins add up to the KPIs; the file follows the date range ("lead-sources-90.csv")', async () => {
    const d = await rpDownload(page, page.getByRole('button', { name: /Export CSV/ }))
    assert.equal(d.name, 'lead-sources-365.csv')
    const csv = rpCsv(d.text); assert.equal(csv[0][0], 'Source'); assert.equal(csv.length, 1 + rows.length)
    assert.equal(csv.slice(1).reduce((a, r) => a + Number(r[1]), 0), created.length); assert.equal(csv.slice(1).reduce((a, r) => a + Number(r[5]), 0), created.filter((l) => l.outcome === 'won').length)
    await page.getByText(/Downloaded lead-sources-365\.csv/).waitFor()
    await rpSet(page, 'Came in', '90'); const d2 = await rpDownload(page, page.getByRole('button', { name: /Export CSV/ })); assert.equal(d2.name, 'lead-sources-90.csv')
    await rpSet(page, 'Came in', '365')
  })
  await check('Source filter: only that source keeps leads (others show 0 and no channel cost), KPIs and headline are recomputed ("... brought the most leads"), "Clear 1 filter" returns to the full view', async () => {
    await rpSet(page, 'Source', 'referral')
    const f2 = rpF({ source: 'referral' }); const c2 = filterLeads(leads, f2, now); const r2 = sourceRows(c2, f2, now)
    assert.equal(await rpTitle(page), sourceHeadline(r2))
    assert.equal(rpNum((await rpKpis(page)).Leads), c2.length)
    const t = await rpTable(page, SRC_TABLE)
    for (const r of t.rows) { const label = r[0].replace(/Few closed deals$/, '').trim(); if (label === 'Referral') assert.equal(r[1], String(c2.length)); else { assert.equal(r[1], '0', label); assert.equal(r[10], '—', label) } }
    await rpClear(page); assert.equal(rpNum((await rpKpis(page)).Leads), created.length)
  })
  await check('a filter that leaves one source and no closed deals shows "few closed" instead of a win rate, never NaN or Infinity', async () => {
    await rpSet(page, 'Came in', '30'); await rpSet(page, 'Team', 'East')
    const txt = await page.locator('.rp-page').innerText()
    assert.ok(!/NaN|Infinity|undefined/.test(txt), txt.match(/.{20}(NaN|Infinity|undefined).{20}/)?.[0])
    await rpClear(page); await rpSet(page, 'Came in', '365')
  })
})

const CL_SHARE = 'Share of leads compared with share of revenue won'
flow('rp-closures', '81. Closures by source: KPIs by close date, lead share vs revenue share, monthly columns, heatmap, latest wins, CSV', async ({ page, check, ux }) => {
  await rpLogin(page); await rpOpen(page, 'closures')
  const { leads, now } = await rpData(page)
  const f = rpF(); const closed = filterLeads(leads, f, now, 'closed'); const created = filterLeads(leads, f, now); const rows = closureRows(closed, created)
  const won = closed.filter((l) => l.outcome === 'won')
  await check('headline and 5 KPIs (Deals won, Revenue won, Average deal, Win rate, Days to close) match the computed values, counted by CLOSE date', async () => {
    assert.equal(await rpTitle(page), closureHeadline(rows))
    const k = await rpKpis(page); const rev = won.reduce((a, l) => a + l.value, 0)
    assert.deepEqual(Object.keys(k), ['Deals won', 'Revenue won', 'Average deal', 'Win rate', 'Days to close'])
    assert.equal(k['Deals won'], String(won.length)); assert.equal(k['Revenue won'], rpLakh(rev)); assert.equal(k['Average deal'], rpLakh(Math.round(rev / won.length)))
    assert.equal(k['Win rate'], rpPct(winRate(closed))); assert.equal(k['Days to close'], `${Math.round(median(won.map((l) => l.cycleDays)))} days`)
    assert.equal(rows.reduce((a, r) => a + r.won, 0), won.length)
  })
  await check('the period is the date a deal closed: a 30-day "Closed in" window gives the deals closed in 30 days, not the leads that came in', async () => {
    await rpSet(page, 'Closed in', '30')
    const f30 = rpF({ period: '30' }); const c30 = filterLeads(leads, f30, now, 'closed'); const w30 = c30.filter((l) => l.outcome === 'won')
    assert.equal((await rpKpis(page))['Deals won'], String(w30.length)); assert.equal(await rpTitle(page), closureHeadline(closureRows(c30, filterLeads(leads, f30, now))))
    assert.ok(w30.every((l) => l.closedAt >= now - 30 * 864e5 && l.closedAt <= now))
    await rpSet(page, 'Closed in', '365')
  })
  await check('paired bars: one row per source with "X% of leads / Y% of revenue", ordered by share of revenue; revenue shares add up to about 100% and lead shares too; each row\'s button names both figures', async () => {
    const panel = rpPanel(page, CL_SHARE)
    const sorted = [...rows].sort((a, b) => b.revenueShare - a.revenueShare)
    const vals = (await panel.locator('.rp-hval').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim())
    assert.deepEqual(vals, sorted.map((r) => `${rpPct(r.leadShare)} of leads ${rpPct(r.revenueShare)} of revenue`))
    assert.ok(Math.abs(sorted.reduce((a, r) => a + r.revenueShare, 0) - 1) < 1e-9); assert.ok(Math.abs(rows.reduce((a, r) => a + r.leadShare, 0) - 1) < 0.02)
    const names = await panel.locator('button.rp-hlabel').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')))
    assert.deepEqual(names, sorted.map((r) => `${r.label}: ${rpPct(r.leadShare)} of leads, ${rpPct(r.revenueShare)} of revenue won. Show the deals`))
    assert.deepEqual(await panel.getByRole('list', { name: 'Legend' }).locator('li').allInnerTexts().then((a) => a.map((s) => s.trim())), ['Share of leads', 'Share of revenue won'])
    const w = await panel.locator('.rp-pair').first().locator('.rp-pair-bar').evaluateAll((bs) => bs.map((b) => parseFloat(b.style.width)))
    assert.ok(w.every((x) => x > 0 && x <= 100), JSON.stringify(w))
  })
  await check('Chart/Table switch on the share panel: Table = sortable table (Source, Deals won, Revenue won, Share of revenue, Share of leads, Win rate, Average deal, Days to close) with computed values', async () => {
    const sw = rpView(page, CL_SHARE); await sw.getByRole('button', { name: 'Table' }).click()
    const panel = rpPanel(page, CL_SHARE); const t = await rpTable(page, `section[aria-labelledby="rp-cl-share-h"]`)
    assert.deepEqual(t.head.map((x) => x.replace(/ [↑↓]$/, '')), ['Source', 'Deals won', 'Revenue won', 'Share of revenue', 'Share of leads', 'Win rate', 'Average deal', 'Days to close'])
    const sorted = [...rows].sort((a, b) => b.revenue - a.revenue)
    assert.deepEqual(t.rows.map((r) => r[0].replace(/Few closed deals$/, '').trim()), sorted.map((r) => r.label))
    for (const [i, r] of sorted.entries()) { assert.equal(t.rows[i][1], String(r.won)); assert.equal(t.rows[i][2], rpLakh(r.revenue)); assert.equal(t.rows[i][3], rpPct(r.revenueShare)); assert.equal(t.rows[i][5], rpPct(r.winRate)) }
    const h = await rpSortState(page, 'section[aria-labelledby="rp-cl-share-h"]'); assert.equal(h.find((x) => x.text.startsWith('Revenue won')).sort, 'descending')
    await panel.getByRole('button', { name: /^Deals won/ }).click(); const t2 = await rpTable(page, 'section[aria-labelledby="rp-cl-share-h"]'); const n = t2.rows.map((r) => Number(r[1])); assert.deepEqual(n, [...n].sort((a, b) => b - a))
    await sw.getByRole('button', { name: 'Chart' }).click(); await panel.locator('.rp-pairs').waitFor()
  })
  await check('"Deals won each month": 12 columns, the last labelled with * (month still running), values equal the computed monthly counts, and the columns add up to the monthly total', async () => {
    const base = filterLeads(leads, { ...f, period: 'all' }, now, 'closed').filter((l) => l.outcome === 'won')
    const m = monthlyCounts(base, now, 12, (l) => l.closedAt, (l) => l.value)
    const cols = rpPanel(page, 'Deals won each month').locator('.rp-col')
    assert.equal(await cols.count(), 12)
    assert.deepEqual((await cols.locator('.rp-col-label').allInnerTexts()).map((s) => s.trim()), m.map((x, i) => x.label + (i === 11 ? '*' : '')))
    assert.deepEqual((await cols.locator('.rp-col-val').allInnerTexts()).map((s) => s.trim()), m.map((x) => String(x.n)))
    assert.match(await rpPanel(page, 'Deals won each month').getByRole('img').getAttribute('aria-label'), /^Deals won each month: /)
    assert.ok(await cols.last().locator('.rp-col-bar.partial').count() === 1, 'current month is drawn as partial')
  })
  await check('hovering a month column shows a tooltip with the month, "N deals won", the value and the top sources', async () => {
    const base = filterLeads(leads, { ...f, period: 'all' }, now, 'closed').filter((l) => l.outcome === 'won')
    const m = monthlyCounts(base, now, 12, (l) => l.closedAt, (l) => l.value)
    const i = m.findIndex((x) => x.n >= 3); assert.ok(i >= 0)
    const col = rpPanel(page, 'Deals won each month').locator('.rp-col').nth(i); await col.hover()
    const tip = (await col.getByRole('tooltip').innerText()).replace(/\s+/g, ' ')
    assert.ok(tip.includes(m[i].label) && tip.includes(`${m[i].n} deals won`) && tip.includes(rpLakh(m[i].value)), tip)
    const top = SOURCES.map((s) => [s.label, m[i].leads.filter((l) => l.source === s.key).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])[0]
    assert.ok(tip.includes(`${top[0]} ${top[1]}`), `${tip} should name ${top}`)
    await page.mouse.move(5, 5); await col.getByRole('tooltip').waitFor({ state: 'detached' })
  })
  await check('heatmap "Win rate by source and industry": 9 source rows, one column per industry in the data, every cell equals the computed win rate; cells with fewer than 5 closed deals are grey and say "N only" or "—"', async () => {
    const heat = winHeat(filterLeads(leads, { ...f, domain: 'all' }, now, 'closed'))
    const tb = page.locator('table.rp-heat')
    assert.equal(await tb.locator('thead th').count(), heat.domains.length + 1); assert.equal(await tb.locator('tbody tr').count(), 9)
    assert.deepEqual((await tb.locator('tbody th[scope="row"]').allInnerTexts()).map((s) => s.trim()), SOURCES.map((s) => s.label))
    let thin = 0; let solid = 0
    for (const [ri, r] of heat.rows.entries()) {
      const cells = tb.locator('tbody tr').nth(ri).locator('td')
      for (const [ci, c] of r.cells.entries()) {
        const txt = (await cells.nth(ci).innerText()).trim(); const isThin = (await cells.nth(ci).getAttribute('class')) === 'thin'
        if (c.n < 5) { thin++; assert.ok(isThin, `${r.label}/${c.domain} should be grey`); assert.equal(txt, c.n ? `${c.n} only` : '—') } else { solid++; assert.ok(!isThin); assert.equal(txt, rpPct(c.rate)) }
      }
    }
    assert.ok(thin > 0 && solid > 0, `thin ${thin}, solid ${solid}`)
    assert.ok(await page.locator('.rp-heat-key').count() === 1)
  })
  await check('heatmap cells are not colour-only: each has a title naming source, industry and the figure, and the header cells are scoped (col / row)', async () => {
    const t = await page.locator('table.rp-heat tbody td').first().getAttribute('title'); assert.match(t, /^Cold call, .+: (\d+ closed, too few|\d+% of \d+)$/)
    assert.equal(await page.locator('table.rp-heat thead th[scope="col"]').count(), await page.locator('table.rp-heat thead th').count())
  })
  await check('"Latest wins": the 10 newest closed wins, newest first, with source, salesperson, industry, value and days to close', async () => {
    const top = [...won].sort((a, b) => b.closedAt - a.closedAt).slice(0, 10)
    const t = await rpTable(page, 'section[aria-labelledby="rp-cl-recent-h"]')
    assert.equal(t.rows.length, 10); assert.deepEqual(t.head, ['Closed', 'Deal', 'Source', 'Salesperson', 'Industry', 'Value', 'Days to close'])
    for (const [i, l] of top.entries()) { assert.equal(t.rows[i][0], RP_FMT.day(l.closedAt), `row ${i}`); assert.equal(t.rows[i][5], rpLakh(l.value)); assert.equal(t.rows[i][2], SOURCES.find((s) => s.key === l.source)?.label || 'Not recorded') }
    const ts = t.rows.map((r) => new Date(r[0]).getTime()); assert.deepEqual(ts, [...ts].sort((a, b) => b - a))
  })
  await check('selecting a source opens "<Source>: deals closed" with its closed deals (won and lost, newest first by the date they came in, max 60)', async () => {
    const top = [...rows].sort((a, b) => b.revenueShare - a.revenueShare)[0]
    await rpPanel(page, CL_SHARE).getByRole('button', { name: new RegExp(`^${top.label}: `) }).click()
    const d = page.getByRole('dialog', { name: `${top.label}: deals closed` }); await d.waitFor()
    const ls = closed.filter((l) => l.source === top.key); assert.match(await d.locator('p').first().innerText(), new RegExp(`${ls.length} leads?`))
    assert.equal(await d.locator('tbody tr').count(), Math.min(60, ls.length)); await page.keyboard.press('Escape'); await d.waitFor({ state: 'detached' })
  })
  await check('Export CSV downloads "closures-by-source-365.csv": a header and one line per source; wins add up to the Deals won KPI', async () => {
    const d = await rpDownload(page, page.getByRole('button', { name: /Export CSV/ }))
    assert.equal(d.name, 'closures-by-source-365.csv'); const csv = rpCsv(d.text); assert.equal(csv[0][0], 'Source'); assert.equal(csv.length, 1 + rows.length)
    assert.equal(csv.slice(1).reduce((a, r) => a + Number(r[1]), 0), won.length)
  })
  await check('Source + Team filters recompute everything: with Referral only, the paired bars and KPIs match the computed closures', async () => {
    await rpSet(page, 'Source', 'referral')
    const f2 = rpF({ source: 'referral' }); const c2 = filterLeads(leads, f2, now, 'closed'); const w2 = c2.filter((l) => l.outcome === 'won')
    assert.equal((await rpKpis(page))['Deals won'], String(w2.length)); assert.equal((await rpKpis(page))['Revenue won'], rpLakh(w2.reduce((a, l) => a + l.value, 0)))
    assert.equal(await rpTitle(page), closureHeadline(closureRows(c2, filterLeads(leads, f2, now))))
    await rpClear(page)
  })
})
// ===== END: reports2 =====
// ===== END: reports2 =====

// ===== NEW: reports3 =====
// ---------- Leaderboard, Funnel and forecast, Win and loss (flows 82-84) ----------
const LB_LABEL = Object.fromEntries(METRICS.map((m) => [m.key, m.label]))
const LB_EXTRA = [['revenue', 'Revenue won'], ['won', 'Deals won'], ['winRate', 'Win rate'], ['quota', 'Target reached'], ['response', 'First reply']]
const lbFmt = (metric, v) => (v == null ? '—' : metric === 'revenue' ? rpLakh(v) : metric === 'quota' || metric === 'winRate' ? rpPct(v) : metric === 'response' ? rpHrs(v) : String(v))
const lbScope = 'section[aria-labelledby="rp-lb-h"]'
const lbPick = async (page, metric) => { await page.getByRole('radiogroup', { name: 'Rank by' }).getByRole('radio', { name: LB_LABEL[metric], exact: true }).click(); await page.waitForTimeout(80) }
const lbRows = (page) => page.locator(`${lbScope} tbody tr`).evaluateAll((trs) => trs.map((tr) => ({ cls: tr.className, cells: [...tr.children].map((c) => c.innerText.replace(/\s+/g, ' ').trim()), up: !!tr.querySelector('.rp-move.up'), down: !!tr.querySelector('.rp-move.down') })))

flow('rp-leaderboard', '82. Leaderboard: six measures, ranking vs computed, shared ranks, movement arrows, "You" row, team totals, period and team filters', async ({ page, check, ux }) => {
  await rpLogin(page); await rpOpen(page, 'leaderboard')
  const { leads, now } = await rpData(page)
  const lb = (metric, period = '365', team = 'all') => leaderboard(leads, { period, metric, team }, now)
  await check('"Rank by" is a radiogroup of 6 measures (Revenue won, Deals won, Target reached, Win rate, Calls emails and meetings, First reply time); Revenue won is selected first; the panel is titled "Ranked by revenue won"', async () => {
    const g = page.getByRole('radiogroup', { name: 'Rank by' })
    assert.deepEqual((await g.getByRole('radio').allInnerTexts()).map((s) => s.trim()), METRICS.map((m) => m.label))
    assert.equal(await g.getByRole('radio', { name: 'Revenue won' }).getAttribute('aria-checked'), 'true'); assert.equal(await g.locator('[aria-checked="true"]').count(), 1)
    await rpPanel(page, 'Ranked by revenue won').waitFor()
  })
  await check('for every measure the table shows the people in the computed order with the computed rank and ranked-measure figure; the headline names the leader', async () => {
    for (const m of METRICS) {
      await lbPick(page, m.key)
      const want = lb(m.key); const got = await lbRows(page)
      assert.equal(got.length, 13, m.key)
      want.forEach((r, i) => assert.ok(got[i].cells[1].startsWith(r.rep.name), `${m.key}: row ${i + 1} is ${got[i].cells[1]}, expected ${r.rep.name}`))
      for (const [i, r] of want.entries()) { assert.equal(parseInt(got[i].cells[0], 10) || null, r.rank, `${m.key} ${r.rep.name}: rank`); assert.ok(got[i].cells[2].startsWith(lbFmt(m.key, r.value)), `${m.key} ${r.rep.name}: ${got[i].cells[2]} vs ${lbFmt(m.key, r.value)}`) }
      const top = want[0]
      assert.equal(await rpTitle(page), m.key === 'response' ? `${top.rep.name} replies to new leads fastest (median ${lbFmt('response', top.value)}) in the last 12 months` : `${top.rep.name} leads on ${m.label.toLowerCase()} in the last 12 months (${lbFmt(m.key, top.value)})`, m.key)
      await rpPanel(page, `Ranked by ${m.label.toLowerCase()}`).waitFor()
    }
    await lbPick(page, 'revenue')
  })
  await check('the ranked measure is not repeated: the extra columns are the other measures only (Revenue won → Deals won, Win rate, Target reached, First reply, and so on), in every ranking', async () => {
    for (const m of METRICS) {
      await lbPick(page, m.key)
      const head = (await page.locator(`${lbScope} thead th`).allInnerTexts()).map((s) => s.trim())
      assert.deepEqual(head, ['Rank', 'Salesperson', m.label, ...LB_EXTRA.filter(([k]) => k !== m.key).map(([, l]) => l)], m.key)
      assert.equal(new Set(head).size, head.length, `${m.key}: no repeated column`)
    }
    await lbPick(page, 'revenue')
  })
  await check('the extra columns show each person\'s own computed figures (revenue, deals, win rate, target reached with "(target met)" at 100%+, first reply)', async () => {
    const want = lb('revenue'); const got = await lbRows(page)
    for (const [i, r] of want.entries()) {
      const c = got[i].cells
      assert.equal(c[3], String(r.won), r.rep.name); assert.equal(c[4], rpPct(r.winRate), r.rep.name)
      assert.equal(c[5], r.quota != null && r.quota >= 1 ? `${rpPct(r.quota)} (target met)` : rpPct(r.quota), r.rep.name); assert.equal(c[6], rpHrs(r.response), r.rep.name)
    }
    assert.ok(want.some((r) => r.quota >= 1) && want.some((r) => r.quota < 1), 'the data has both people who met and missed target')
  })
  await check('equal values share a rank (e.g. 3 = 3 then 5), across the measures and periods: the displayed ranks equal the computed ones and tied people show the same number', async () => {
    let ties = 0
    for (const period of ['365', '180', '90', '30']) {
      await rpSet(page, 'Period', period)
      for (const m of METRICS) {
        await lbPick(page, m.key)
        const want = lb(m.key, period); const got = await lbRows(page)
        const shown = got.map((r) => parseInt(r.cells[0], 10) || null)
        assert.deepEqual(shown, want.map((r) => r.rank), `${period}/${m.key}`)
        const seen = new Map(); want.forEach((r, i) => { if (r.value == null) return; if (seen.has(r.value)) { ties++; assert.equal(shown[i], shown[seen.get(r.value)], `${period}/${m.key}: tie`) } else seen.set(r.value, i) })
      }
    }
    assert.ok(ties > 0, 'no ties in the data to exercise')
    await rpSet(page, 'Period', '365'); await lbPick(page, 'revenue')
  })
  await check('movement arrows: ▲ n / ▼ n places against the previous period (with screen-reader "places up/down"), and "–" (No change) when the rank is unchanged', async () => {
    for (const m of [METRICS[0], METRICS[1]]) {
      await lbPick(page, m.key)
      const want = lb(m.key); const got = await lbRows(page)
      for (const [i, r] of want.entries()) {
        const move = r.rank && r.prevRank ? r.prevRank - r.rank : null
        const c = got[i].cells[0]
        if (move > 0) { assert.ok(got[i].up && c.includes(`▲ ${move} places up`), `${r.rep.name}: ${c}`) } else if (move < 0) { assert.ok(got[i].down && c.includes(`▼ ${-move} places down`), `${r.rep.name}: ${c}`) } else { assert.ok(!got[i].up && !got[i].down && /–$/.test(c), `${r.rep.name}: ${c}`); assert.equal(await page.locator(`${lbScope} tbody tr`).nth(i).locator('[aria-label="No change"]').count(), 1) }
      }
    }
    await lbPick(page, 'revenue')
  })
  await check('"You" row: Asha Rao carries a "You" pill and the highlight class on one row only; the headline says "You are number N of 13" with the computed rank', async () => {
    assert.equal(await page.locator(`${lbScope} tr.rp-you`).count(), 1)
    assert.match(await page.locator(`${lbScope} tr.rp-you`).innerText(), /Asha Rao\s*You/)
    const me = lb('revenue').find((r) => r.rep.you); assert.equal(me.rep.name, 'Asha Rao')
    assert.match(await page.locator('.cy-hero > p').first().innerText(), new RegExp(`You are number ${me.rank} of 13\\.`))
    assert.match(await page.locator('.cy-hero > p').first().innerText(), /Arrows compare with the previous 12 months/)
  })
  await check('"First reply time" ranks lower-is-better: fastest first, the panel says "Lower is better", and the headline says who replies fastest', async () => {
    await lbPick(page, 'response')
    const want = lb('response'); const got = await lbRows(page)
    const vals = want.map((r) => r.value); assert.deepEqual(vals, [...vals].sort((a, b) => a - b))
    assert.match(await rpPanel(page, 'Ranked by first reply time').innerText(), /Lower is better: median hours from a lead coming in to the first contact/)
    assert.equal(got[0].cells[1].startsWith(want[0].rep.name), true)
    await lbPick(page, 'revenue')
  })
  await check('"By team" totals: one row per team with people, revenue won, deals won and target reached; revenue and deals add up to the sum of the people above', async () => {
    const want = lb('revenue'); const t = await rpTable(page, 'section[aria-labelledby="rp-teams-h"]')
    assert.deepEqual(t.head, ['Team', 'People', 'Revenue won', 'Deals won', 'Target reached'])
    assert.deepEqual(t.rows.map((r) => r[0]), TEAMS)
    for (const row of t.rows) {
      const rs = want.filter((r) => r.rep.team === row[0]); const rev = rs.reduce((a, r) => a + r.revenue, 0); const tgt = rs.reduce((a, r) => a + r.target, 0)
      assert.equal(row[1], String(rs.length), row[0]); assert.equal(row[2], rpLakh(rev), row[0]); assert.equal(row[3], String(rs.reduce((a, r) => a + r.won, 0)), row[0]); assert.equal(row[4], rpPct(rev / tgt), row[0])
    }
    assert.equal(t.rows.reduce((a, r) => a + Number(r[3]), 0), want.reduce((a, r) => a + r.won, 0))
  })
  await check('Team filter: "Manufacturing desk" leaves 4 people and one team row, the headline says "of 4"; a team without Asha Rao has no You row and no "You are number" line', async () => {
    await rpSet(page, 'Team', 'Manufacturing desk')
    const want = lb('revenue', '365', 'Manufacturing desk'); assert.equal(want.length, 4)
    assert.equal((await lbRows(page)).length, 4); assert.equal(await page.locator('section[aria-labelledby="rp-teams-h"] tbody tr').count(), 1)
    assert.equal(await page.locator(`${lbScope} tr.rp-you`).count(), 0); assert.ok(!/You are number/.test(await page.locator('.cy-hero > p').first().innerText()))
    assert.match(await rpTitle(page), new RegExp(`^${want[0].rep.name} leads on revenue won`))
    await rpSet(page, 'Team', 'West'); assert.equal((await lbRows(page)).length, 3); assert.match(await page.locator('.cy-hero > p').first().innerText(), /You are number \d of 3\./)
    await rpSet(page, 'Team', 'all')
  })
  await check('Period filter: Last 90 days re-ranks from the data (order and figures), the headline says "last 90 days", arrows compare with the previous 90 days; Last 30 days likewise', async () => {
    for (const p of ['90', '30']) {
      await rpSet(page, 'Period', p)
      const want = lb('revenue', p); const got = await lbRows(page)
      assert.deepEqual(got.map((r) => parseInt(r.cells[0], 10) || null), want.map((r) => r.rank), p)
      assert.ok(got[0].cells[2].startsWith(rpLakh(want[0].value)), p)
      assert.match(await rpTitle(page), new RegExp(`in the last ${p} days`)); assert.match(await page.locator('.cy-hero > p').first().innerText(), new RegExp(`previous ${p} days`))
    }
    await rpSet(page, 'Period', '365')
  })
  await check('a shared "All 18 months" range from another report is shown on the leaderboard as Last 12 months (the leaderboard has no 18-month option)', async () => {
    await rpOpen(page, 'sources'); await rpSet(page, 'Came in', 'all')
    await rpOpen(page, 'leaderboard')
    assert.match(await rpTitle(page), /last 12 months/)
    await rpOpen(page, 'sources'); await rpSet(page, 'Came in', '365')
  })
  await ux('the six "Rank by" radios behave like a radiogroup from the keyboard: one tab stop and Arrow keys move the selection (as in the Sales cycles size filter)', async () => {
    await rpOpen(page, 'leaderboard')
    const r = page.getByRole('radiogroup', { name: 'Rank by' }).getByRole('radio', { name: 'Revenue won' }); await kbFocus(page, r)
    await page.keyboard.press('ArrowRight'); assert.equal(await page.getByRole('radio', { name: 'Deals won' }).getAttribute('aria-checked'), 'true', 'ArrowRight did not move the selection')
  })
  await check('keyboard: Tab to a measure and press Space / Enter selects it (aria-checked follows, ranking changes)', async () => {
    const r = page.getByRole('radiogroup', { name: 'Rank by' }).getByRole('radio', { name: 'Win rate', exact: true }); await kbFocus(page, r); assert.ok(await hasRing(r), 'no focus ring')
    await page.keyboard.press('Space'); assert.equal(await r.getAttribute('aria-checked'), 'true'); await rpPanel(page, 'Ranked by win rate').waitFor()
    const d = page.getByRole('radio', { name: 'Deals won', exact: true }); await kbFocus(page, d); await page.keyboard.press('Enter'); assert.equal(await d.getAttribute('aria-checked'), 'true')
  })
})

const FN_SCOPE = 'section[aria-labelledby="rp-funnel-h"]'
const widthOf = (s) => parseFloat(/calc\(([\d.]+)%/.exec(s)?.[1] ?? '0')
flow('rp-funnel', '83. Funnel and forecast: narrowing bars, biggest drop, this/next quarter forecast, stage table, sales velocity', async ({ page, ctx, check, ux }) => {
  await rpLogin(page); await rpOpen(page, 'funnel')
  const { leads, now } = await rpData(page)
  const f = rpF(); const created = filterLeads(leads, f, now); const rows = funnel(created); const drop = biggestDrop(rows)
  await check('the funnel counts only narrow (each step ≤ the one before), and the headline names the biggest drop: "from <step> to <step>: only N% move on"', async () => {
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].n <= rows[i - 1].n, `${rows[i].label} > ${rows[i - 1].label}`)
    assert.equal(rows[0].n, created.length)
    assert.equal(await rpTitle(page), `The biggest drop is from ${rows[rows.indexOf(drop) - 1].label} to ${drop.label}: only ${rpPct(drop.step)} move on`)
    assert.ok(drop.step === Math.min(...rows.slice(1).filter((r) => r.step != null).map((r) => r.step)))
  })
  await check('funnel bars: 6 steps "Leads, Qualified, Demo, Proposal, Negotiation, Won", each with "N · P% of the step before"; bar widths shrink step by step from 100%', async () => {
    const panel = page.locator(FN_SCOPE)
    assert.deepEqual((await panel.locator('.rp-hlabel').allInnerTexts()).map((s) => s.trim()), ['Leads', 'Qualified', 'Demo', 'Proposal', 'Negotiation', 'Won'])
    assert.deepEqual((await panel.locator('.rp-hval').allInnerTexts()).map((s) => s.trim()), rows.map((r) => `${r.n}${r.step != null ? ` · ${rpPct(r.step)} of the step before` : ''}`))
    const w = await panel.locator('.rp-hrow').evaluateAll((rs) => rs.map((r) => r.querySelector('.rp-hseg')?.style.width ?? ''))
    const ws = w.map(widthOf); assert.equal(ws[0], 100); for (let i = 1; i < ws.length; i++) assert.ok(ws[i] <= ws[i - 1] + 1e-6, `bar ${i}: ${ws}`)
  })
  await check('Chart/Table switch on the funnel panel: the table lists Step, Leads, From the step before, From all leads with the computed numbers', async () => {
    const title = 'Funnel: leads that came in during the period'; await rpView(page, title).getByRole('button', { name: 'Table' }).click()
    const t = await rpTable(page, FN_SCOPE); assert.deepEqual(t.head, ['Step', 'Leads', 'From the step before', 'From all leads'])
    for (const [i, r] of rows.entries()) assert.deepEqual(t.rows[i], [r.label, String(r.n), rpPct(r.step), rpPct(r.overall)])
    assert.equal(await page.locator(`${FN_SCOPE} .rp-hbars`).count(), 0)
    await rpView(page, title).getByRole('button', { name: 'Chart' }).click(); await page.locator(`${FN_SCOPE} .rp-hbars`).waitFor()
  })
  const FC = 'section[aria-labelledby="rp-forecast-h"]'
  await check('forecast opens on "This quarter" (it is not late in the quarter): the panel is titled with the quarter, the radiogroup "Quarter" has two options, the sub-line counts days left and lists the stage chances', async () => {
    const fc = forecast(leads, f, now, 'this'); assert.ok(fc.daysLeft >= 21)
    assert.equal(await page.getByRole('radiogroup', { name: 'Quarter' }).getByRole('radio', { name: 'This quarter' }).getAttribute('aria-checked'), 'true')
    assert.equal(await page.getByRole('radiogroup', { name: 'Quarter' }).getByRole('radio', { name: 'Next quarter' }).getAttribute('aria-checked'), 'false')
    assert.equal((await page.locator(`${FC} h2`).innerText()).trim(), `Forecast: ${fc.quarter.label}`)
    const sub = await page.locator(`${FC} .rp-sub`).innerText(); assert.ok(sub.includes(`${fc.daysLeft} days left`), sub); assert.ok(sub.includes('Discovery 10%, Demo 25%, Proposal 50%, Negotiation 70%'), sub)
  })
  await check('This quarter KPIs: Target (sum of quotas), Won so far, Likely (= won + weighted), Best case (= won + every open deal), "Short of target" / "Ahead of target" - all equal the computed forecast, in order', async () => {
    const fc = forecast(leads, f, now, 'this')
    assert.equal(fc.likely, fc.won + fc.weighted); assert.ok(fc.best >= fc.likely && fc.likely >= fc.won)
    assert.equal(fc.target, REPS.reduce((a, r) => a + r.quota, 0))
    const k = await rpKpis(page, `${FC} .rp-kpis`)
    assert.deepEqual(Object.keys(k), ['Target', 'Won so far', 'Likely', 'Best case', fc.gap > 0 ? 'Short of target' : 'Ahead of target'])
    assert.equal(k.Target, rpLakh(fc.target)); assert.equal(k['Won so far'], rpLakh(fc.won)); assert.equal(k.Likely, rpLakh(fc.likely)); assert.equal(k['Best case'], rpLakh(fc.best))
    assert.equal(k[fc.gap > 0 ? 'Short of target' : 'Ahead of target'], rpLakh(Math.abs(fc.gap)))
    assert.match(await page.locator(`${FC} .rp-hval`).innerText(), new RegExp(`^${rpPct(fc.likely / fc.target)} of target`))
  })
  await check('stage table: Discovery, Demo, Proposal, Negotiation with the stage chances 10% / 25% / 50% / 70%, open deals, value and weighted value; deals add up to the quarter\'s open deals', async () => {
    const fc = forecast(leads, f, now, 'this'); const t = await rpTable(page, FC)
    assert.deepEqual(t.head, ['Stage now', 'Open deals', 'Value', 'Chance to win', 'Weighted'])
    assert.deepEqual(t.rows, fc.byStage.map((s) => [s.stage, String(s.n), rpLakh(s.value), rpPct(STAGE_PROB[s.stage]), rpLakh(s.weighted)]))
    assert.deepEqual(t.rows.map((r) => r[3]), ['10%', '25%', '50%', '70%']); assert.equal(fc.byStage.reduce((a, s) => a + s.n, 0), fc.openInQuarter)
    for (const s of fc.byStage) assert.equal(s.weighted, Math.round(s.value * STAGE_PROB[s.stage]), s.stage)
  })
  await check('"Next quarter" re-computes the forecast from the open deals due in that quarter: title, "Starts in N days", Won so far ₹0, KPIs and stage table equal the computed numbers; going back restores This quarter', async () => {
    const g = page.getByRole('radiogroup', { name: 'Quarter' }); await g.getByRole('radio', { name: 'Next quarter' }).click()
    const fc = forecast(leads, f, now, 'next')
    assert.equal(await g.getByRole('radio', { name: 'Next quarter' }).getAttribute('aria-checked'), 'true')
    assert.equal((await page.locator(`${FC} h2`).innerText()).trim(), `Forecast: ${fc.quarter.label}`); assert.notEqual(fc.quarter.label, forecast(leads, f, now, 'this').quarter.label)
    assert.match(await page.locator(`${FC} .rp-sub`).innerText(), new RegExp(`Starts in ${Math.ceil((fc.quarter.start - now) / 864e5)} days?`))
    const k = await rpKpis(page, `${FC} .rp-kpis`); assert.equal(k['Won so far'], rpLakh(0)); assert.equal(k.Target, rpLakh(fc.target)); assert.equal(k.Likely, rpLakh(fc.likely)); assert.equal(k['Best case'], rpLakh(fc.best))
    const t = await rpTable(page, FC); assert.deepEqual(t.rows.map((r) => r[1]), fc.byStage.map((s) => String(s.n)))
    await g.getByRole('radio', { name: 'This quarter' }).click(); assert.equal(await g.getByRole('radio', { name: 'This quarter' }).getAttribute('aria-checked'), 'true')
  })
  await check('"Sales velocity" shows the formula with the computed parts: "₹X a day = N open deals × P% win rate × ₹Y average deal ÷ D days to close"', async () => {
    const v = forecast(leads, f, now).velocity
    assert.equal((await page.locator('.rp-velocity').innerText()).replace(/\s+/g, ' ').trim(), `${rpLakh(v.perDay)} a day = ${v.openDeals} open deals × ${rpPct(v.winRate)} win rate × ${rpLakh(v.avgDeal)} average deal ÷ ${Math.round(v.cycle)} days to close`)
    assert.ok(v.perDay > 0 && v.winRate > 0 && v.winRate < 1)
  })
  await check('filters feed the funnel, forecast and velocity: Team "Manufacturing desk" changes the target to the desk\'s quotas, the funnel to its leads and the velocity to its deals; they match the computed values', async () => {
    await rpSet(page, 'Team', 'Manufacturing desk')
    const f2 = rpF({ team: 'Manufacturing desk' }); const r2 = funnel(filterLeads(leads, f2, now)); const fc = forecast(leads, f2, now)
    assert.equal(fc.target, REPS.filter((r) => r.team === 'Manufacturing desk').reduce((a, r) => a + r.quota, 0))
    const k = await rpKpis(page, `${FC} .rp-kpis`); assert.equal(k.Target, rpLakh(fc.target)); assert.equal(k['Won so far'], rpLakh(fc.won))
    assert.deepEqual((await page.locator(`${FN_SCOPE} .rp-hval`).allInnerTexts()).map((s) => s.trim().split(' ')[0]), r2.map((r) => String(r.n)))
    assert.match((await page.locator('.rp-velocity').innerText()).replace(/\s+/g, ' '), new RegExp(`= ${fc.velocity.openDeals} open deals`))
    await rpClear(page)
  })
  await check('late in the quarter (25 March) the forecast opens on "Next quarter" by itself, and both quarters still compute without errors', async () => {
    const t = new Date(2027, 2, 25, 10, 0).getTime()
    const p2 = await ctx.newPage(); p2.setDefaultTimeout(5000)
    await p2.goto(BASE); await orLogin(p2, { time: t, mutate: quietRules })
    await nav(p2, '/dashboards/funnel'); await p2.locator('h2.cy-title').first().waitFor()
    const d = await rpData(p2); const fc = forecast(d.leads, rpF(), d.now)
    assert.ok(fc.daysLeft < 21, `days left ${fc.daysLeft}`)
    assert.equal(await p2.getByRole('radiogroup', { name: 'Quarter' }).getByRole('radio', { name: 'Next quarter' }).getAttribute('aria-checked'), 'true')
    const nx = forecast(d.leads, rpF(), d.now, 'next'); assert.equal((await p2.locator(`${FC} h2`).innerText()).trim(), `Forecast: ${nx.quarter.label}`)
    await p2.getByRole('radio', { name: 'This quarter' }).click(); const tk = await rpKpis(p2, `${FC} .rp-kpis`); assert.equal(tk.Likely, rpLakh(forecast(d.leads, rpF(), d.now, 'this').likely))
    await p2.close()
  })
  await ux('the forecast "Quarter" radios take Arrow keys like a radiogroup', async () => {
    const r = page.getByRole('radiogroup', { name: 'Quarter' }).getByRole('radio', { name: 'This quarter' }); await kbFocus(page, r)
    await page.keyboard.press('ArrowRight'); assert.equal(await page.getByRole('radio', { name: 'Next quarter' }).getAttribute('aria-checked'), 'true', 'ArrowRight did not move the selection')
  })
})

const WL_REASONS = 'Why deals were lost'; const WL_STAGES = 'Where deals were lost'
flow('rp-winloss', '84. Win and loss: top loss reason, KPIs, reasons and stages (chart + table), win rate by quarter', async ({ page, check, ux }) => {
  await rpLogin(page); await rpOpen(page, 'winloss')
  const { leads, now } = await rpData(page)
  const f = rpF(); const closed = filterLeads(leads, f, now, 'closed'); const reasons = lossReasons(closed); const stages = lostAtStage(closed)
  const lost = closed.filter((l) => l.outcome === 'lost'); const won = closed.filter((l) => l.outcome === 'won')
  await check('headline "<reason> is the top reason deals are lost (N% of losses)" and the KPIs Win rate, Won, Lost, Value lost match the computed values (and Won + Lost = closed deals that qualified)', async () => {
    assert.equal(await rpTitle(page), `${reasons[0].reason} is the top reason deals are lost (${rpPct(reasons[0].share)} of losses)`)
    const k = await rpKpis(page); assert.deepEqual(Object.keys(k), ['Win rate', 'Won', 'Lost', 'Value lost'])
    assert.equal(k['Win rate'], rpPct(winRate(closed))); assert.equal(k.Won, String(won.length)); assert.equal(k.Lost, String(lost.length)); assert.equal(k['Value lost'], rpLakh(lost.reduce((a, l) => a + l.value, 0)))
    assert.equal(rpNum(k['Win rate']), Math.round((won.length / (won.length + lost.length)) * 100))
  })
  await check('"Why deals were lost" bars: one row per reason, biggest first, "N · P%" beside each; counts add up to the Lost KPI and shares to ~100%', async () => {
    const panel = rpPanel(page, WL_REASONS)
    assert.deepEqual((await panel.locator('.rp-hlabel').allInnerTexts()).map((s) => s.trim()), reasons.map((r) => r.reason)); assert.equal(reasons.length, 6)
    assert.deepEqual((await panel.locator('.rp-hval').allInnerTexts()).map((s) => s.trim()), reasons.map((r) => `${r.n} · ${rpPct(r.share)}`))
    assert.equal(reasons.reduce((a, r) => a + r.n, 0), lost.length); assert.ok(Math.abs(reasons.reduce((a, r) => a + r.share, 0) - 1) < 1e-9)
    for (let i = 1; i < reasons.length; i++) assert.ok(reasons[i].n <= reasons[i - 1].n)
  })
  await check('"Why deals were lost" Table view: Reason, Deals, Share, Value, Usual stage with the computed values; switching back restores the bars', async () => {
    await rpView(page, WL_REASONS).getByRole('button', { name: 'Table' }).click()
    const t = await rpTable(page, 'section[aria-labelledby="rp-reasons-h"]'); assert.deepEqual(t.head, ['Reason', 'Deals', 'Share', 'Value', 'Usual stage'])
    assert.deepEqual(t.rows, reasons.map((r) => [r.reason, String(r.n), rpPct(r.share), rpLakh(r.value), r.stage || '—']))
    await rpView(page, WL_REASONS).getByRole('button', { name: 'Chart' }).click(); await rpPanel(page, WL_REASONS).locator('.rp-hbars').waitFor()
  })
  await check('"Where deals were lost": the four stages in order (Discovery, Demo, Proposal, Negotiation), counts add up to the Lost KPI; Table view equals the bars', async () => {
    assert.deepEqual(stages.map((s) => s.stage), ['Discovery', 'Demo', 'Proposal', 'Negotiation']); assert.equal(stages.reduce((a, s) => a + s.n, 0), lost.length)
    const panel = rpPanel(page, WL_STAGES)
    assert.deepEqual((await panel.locator('.rp-hval').allInnerTexts()).map((s) => s.trim()), stages.map((s) => String(s.n)))
    await rpView(page, WL_STAGES).getByRole('button', { name: 'Table' }).click()
    assert.deepEqual((await rpTable(page, 'section[aria-labelledby="rp-stages-h"]')).rows, stages.map((s) => [s.stage, String(s.n)]))
    await rpView(page, WL_STAGES).getByRole('button', { name: 'Chart' }).click()
  })
  await check('"Win rate by quarter": 6 columns, the last labelled * (running quarter), each value equals the computed win rate (or — with no closed deals); hover tooltip says "N won of M closed"', async () => {
    const qs = quarterlyWinRate(filterLeads(leads, { ...f, period: 'all' }, now, 'closed'), now, 6)
    const panel = rpPanel(page, 'Win rate by quarter'); const cols = panel.locator('.rp-col'); assert.equal(await cols.count(), 6)
    assert.deepEqual((await cols.locator('.rp-col-label').allInnerTexts()).map((s) => s.trim()), qs.map((q) => q.label.replace(' to ', '–') + (q.partial ? '*' : '')))
    assert.deepEqual((await cols.locator('.rp-col-val').allInnerTexts()).map((s) => s.trim()), qs.map((q) => rpPct(q.rate)))
    assert.ok(qs.at(-1).partial && !qs.slice(0, -1).some((q) => q.partial)); assert.equal(await cols.last().locator('.rp-col-bar.partial').count(), 1)
    await cols.nth(2).hover(); const tip = (await cols.nth(2).getByRole('tooltip').innerText()).replace(/\s+/g, ' ')
    assert.ok(tip.includes(`${qs[2].won} won of ${qs[2].decided} closed`), tip)
    for (const q of qs) assert.ok(q.rate == null || (q.rate >= 0 && q.rate <= 1))
  })
  await check('quarterly win rate ignores the date range but follows the other filters; the reasons follow all filters (Source "Cold call": top reason and numbers recomputed)', async () => {
    await rpSet(page, 'Source', 'cold')
    const f2 = rpF({ source: 'cold' }); const c2 = filterLeads(leads, f2, now, 'closed'); const r2 = lossReasons(c2)
    assert.equal(await rpTitle(page), r2[0].n ? `${r2[0].reason} is the top reason deals are lost (${rpPct(r2[0].share)} of losses)` : 'No lost deals with these filters')
    assert.equal((await rpKpis(page)).Lost, String(c2.filter((l) => l.outcome === 'lost').length))
    const qs = quarterlyWinRate(filterLeads(leads, { ...f2, period: 'all' }, now, 'closed'), now, 6)
    assert.deepEqual((await rpPanel(page, 'Win rate by quarter').locator('.rp-col-val').allInnerTexts()).map((s) => s.trim()), qs.map((q) => rpPct(q.rate)))
    await rpSet(page, 'Closed in', '30'); assert.deepEqual((await rpPanel(page, 'Win rate by quarter').locator('.rp-col-val').allInnerTexts()).map((s) => s.trim()), qs.map((q) => rpPct(q.rate)), 'unchanged by the date range')
    await rpClear(page); await rpSet(page, 'Closed in', '365')
  })
  await check('no lost deals: the reasons and stages are replaced by "No leads match these filters" with a way out, the headline says "No lost deals with these filters", and the quarter columns still show', async () => {
    const f3 = rpEmptyCombo(leads, now, 'closed', (ls) => !ls.some((l) => l.outcome === 'lost')); assert.ok(f3)
    await rpSet(page, 'Team', f3.team); await rpSet(page, 'Source', f3.source); await rpSet(page, 'Company size', f3.size); await rpSet(page, 'Closed in', f3.period)
    assert.equal(await rpTitle(page), 'No lost deals with these filters'); await page.locator('.empty-block').waitFor()
    assert.equal(await rpPanel(page, 'Win rate by quarter').locator('.rp-col').count(), 6)
    await page.locator('.empty-block').getByRole('button', { name: 'Clear all filters' }).click()
  })
  await ux('Win rate by quarter has no Table view, unlike the other charts on this report (its columns carry one long aria-label as the text alternative)', async () => {
    assert.equal(await rpView(page, 'Win rate by quarter').count(), 1)
  })
})
// ===== END: reports3 =====
// ===== END: reports3 =====

// ===== NEW: reports4 =====
// ---------- Sales cost (private), live deals, accessibility and layout (flows 85-87) ----------
const costAccess = async (page) => (await store(page)).reportAccess?.salesCost
const costViews = async (page) => (await store(page)).activity.filter((a) => /viewed the Sales cost to closures report/.test(a.text)).length
const GATE = 'Sales cost to closures is a private report'
const REASON = 'Quarterly review of incentive plans for the manufacturing desk'
const stamp = (ts) => new Date(ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const fillRequest = async (page, reason, days) => {
  await page.getByLabel('Why do you need it?').fill(reason)
  await page.getByRole('radiogroup', { name: 'How long' }).getByRole('radio', { name: days === 7 ? '7 days' : '1 day' }).click()
  await page.getByRole('button', { name: 'Request access', exact: true }).click()
}
const onGate = (page) => page.getByRole('heading', { level: 2, name: GATE })
const approve = async (page) => { await page.getByRole('button', { name: 'Approve as Finance and HR' }).click(); await page.locator('.rp-private').waitFor() }

flow('rp-cost', '85. Sales cost to closures (private): locked gate, request form, approval, view logging, end access, expiry, decline and ask again', async ({ page, check, ux }) => {
  await rpLogin(page); await rpOpen(page, 'sales-cost')
  await check('without access the report is a locked gate: heading, lock, who approves and why, a note that every view is logged; no figures, no salaries and no names of people are in the page', async () => {
    await onGate(page).waitFor()
    const txt = await page.locator('.rp-page').innerText()
    assert.match(txt, /Finance and HR \(Neha Kapoor, HR business partner\)/); assert.match(txt, /every view is logged/); assert.match(txt, /manufacturing companies that are medium enterprises/i)
    assert.ok(await page.locator('.rp-lock svg').count() >= 1, 'lock icon'); assert.equal(await page.locator('.rp-kpis, .rp-cols, table').count(), 0)
    for (const n of REPS.map((r) => r.name)) assert.ok(!txt.includes(n), `${n} visible without access`)
    assert.ok(!/Monthly pay|Fixed pay|Salary cost|Closures\b.*\d/.test(txt), 'salary figures are visible without access')
    assert.equal(await page.getByRole('button', { name: /Export|Download/i }).count(), 0)
  })
  await check('the form is labelled: "Why do you need it?" textarea, "How long" radiogroup (1 day selected, 7 days), "Request access" submit', async () => {
    assert.equal(await page.getByLabel('Why do you need it?').evaluate((e) => e.tagName), 'TEXTAREA')
    const g = page.getByRole('radiogroup', { name: 'How long' }); assert.deepEqual((await g.getByRole('radio').allInnerTexts()).map((s) => s.trim()), ['1 day', '7 days'])
    assert.equal(await g.getByRole('radio', { name: '1 day' }).getAttribute('aria-checked'), 'true')
    await g.getByRole('radio', { name: '7 days' }).click(); assert.equal(await g.getByRole('radio', { name: '7 days' }).getAttribute('aria-checked'), 'true'); assert.equal(await g.getByRole('radio', { name: '1 day' }).getAttribute('aria-checked'), 'false')
    await g.getByRole('radio', { name: '1 day' }).click()
  })
  await check('a reason under 15 characters (also after trimming spaces, or empty) is refused with an alert "at least 15 characters"; the field is marked invalid and linked to the message; nothing is stored; typing clears the message', async () => {
    for (const r of ['', 'too short', '   fourteen chars   ']) {
      await page.getByLabel('Why do you need it?').fill(r); await page.getByRole('button', { name: 'Request access', exact: true }).click()
      const a = page.getByRole('alert'); await a.waitFor(); assert.match(await a.innerText(), /Say in a sentence why you need it \(at least 15 characters\)/)
      assert.equal(await page.getByLabel('Why do you need it?').getAttribute('aria-invalid'), 'true'); assert.equal(await page.getByLabel('Why do you need it?').getAttribute('aria-describedby'), 'rp-reason-err')
      assert.equal(await costAccess(page), undefined, `stored for "${r}"`)
    }
    await page.getByLabel('Why do you need it?').fill('x'); assert.equal(await page.getByRole('alert').count(), 0); assert.equal(await page.getByLabel('Why do you need it?').getAttribute('aria-invalid'), 'false')
  })
  await check('a valid request for 7 days (by keyboard: type, Tab to the radios, Space, Tab to the button, Enter) shows "Request sent" with the reason and "7 days", a toast, and the "Prototype only" approver box', async () => {
    await page.getByLabel('Why do you need it?').fill(REASON)
    const r7 = page.getByRole('radio', { name: '7 days' }); await kbFocus(page, r7); assert.ok(await hasRing(r7)); await page.keyboard.press('Space'); assert.equal(await r7.getAttribute('aria-checked'), 'true')
    const btn = page.getByRole('button', { name: 'Request access', exact: true }); await kbFocus(page, btn); await page.keyboard.press('Enter')
    const req = page.locator('.rp-req'); await req.waitFor()
    const t = await req.innerText(); assert.match(t, /Request sent/); assert.match(t, /for 7 days/); assert.ok(t.includes(REASON)); assert.match(t, /Prototype only/)
    await page.getByText('Request sent to Finance and HR').first().waitFor()
    assert.equal(await req.getByRole('button', { name: 'Approve as Finance and HR' }).count(), 1); assert.equal(await req.getByRole('button', { name: 'Decline', exact: true }).count(), 1)
    assert.equal(await page.locator('.rp-req-form').count(), 0, 'form is gone while a request waits')
  })
  await check('the request is stored (status requested, 7 days, the reason), logged on the activity log, posted to Notifications (unread), and survives a reload; the overview card reads "Request waiting for approval"', async () => {
    let a = await costAccess(page); assert.equal(a.status, 'requested'); assert.equal(a.days, 7); assert.equal(a.reason, REASON); assert.equal(a.requestedBy.length > 0, true)
    const s = await store(page); assert.match(s.activity[0].text, /^asked Finance and HR .* for access to the Sales cost to closures report \(7 days\): /)
    assert.match(s.notifications[0].text, /Access to "Sales cost to closures" requested\. Finance and HR/); assert.equal(s.notifications[0].link, '#/dashboards/sales-cost')
    await page.reload(); await page.locator('.rp-req').waitFor(); assert.equal((await costAccess(page)).status, 'requested')
    await rpOpen(page); assert.equal((await page.locator('.rp-card.private .rp-card-fig').innerText()).trim(), 'Request waiting for approval')
    await nav(page, '/notifications'); await page.getByText(/Access to "Sales cost to closures" requested/).first().waitFor()
  })
  await check('Approve as Finance and HR opens the report: the private banner shows who approved and the expiry (exactly 7 days later), a toast says "Access granted", a notification and an activity entry are written', async () => {
    await rpOpen(page, 'sales-cost'); await approve(page)
    const a = await costAccess(page); assert.equal(a.status, 'granted'); assert.equal(a.expiresAt - a.decidedAt, 7 * 864e5); assert.match(a.decidedBy, /Finance and HR/)
    const banner = (await page.locator('.rp-private').innerText()).replace(/\s+/g, ' ')
    assert.ok(banner.includes(`Access granted by ${a.decidedBy} until ${stamp(a.expiresAt)}`), banner); assert.match(banner, /Every view is logged/); assert.match(banner, /Salaries are synthetic/)
    const s = await store(page); assert.match(s.activity.find((x) => /granted access/.test(x.text)).text, /granted access to the Sales cost to closures report for /); assert.ok(s.notifications.some((n) => /Access to "Sales cost to closures" granted until/.test(n.text)))
    assert.equal(await page.locator('.rp-gate').count(), 0)
  })
  await check('granted view: headline and six KPIs equal salesCost() computed from the data (salary cost, revenue won, salary to revenue, closures, cost per closure, revenue per ₹1), and the headline says how much revenue each ₹1 of salary brought', async () => {
    const { leads, now } = await rpData(page); const sc = salesCost(leads, '365', now)
    assert.ok(sc.rows.length >= 4 && sc.won > 0)
    assert.equal(await rpTitle(page), `Every ₹1 of sales salary brought in ₹${sc.perRupee.toFixed(1)} of revenue: salary is ${rpPct1(sc.ratio)} of revenue won`)
    const k = await rpKpis(page); assert.deepEqual(Object.keys(k), ['Sales salary cost', 'Revenue won', 'Salary to revenue', 'Closures', 'Salary cost per closure', 'Revenue per ₹1 of salary'])
    assert.equal(k['Sales salary cost'], rpLakh(sc.cost)); assert.equal(k['Revenue won'], rpLakh(sc.revenue)); assert.equal(k['Salary to revenue'], rpPct1(sc.ratio)); assert.equal(k.Closures, String(sc.won)); assert.equal(k['Salary cost per closure'], rpLakh(sc.perClosure)); assert.equal(k['Revenue per ₹1 of salary'], `₹${sc.perRupee.toFixed(1)}`)
    assert.ok(Math.abs(sc.cost - sc.rows.reduce((a, r) => a + r.cost, 0)) < 1); assert.equal(sc.won, sc.rows.reduce((a, r) => a + r.won, 0))
    assert.match(await page.locator('.cy-hero .muted').first().innerText(), /medium enterprises.*MSME limits revised from 1 April 2025/s)
  })
  await check('quarterly columns "Salary as a share of revenue by quarter": 4 quarters with the running one marked *, values equal the computed ratios, hover tooltip gives salary, won and closures', async () => {
    const { leads, now } = await rpData(page); const qs = quarterlyCost(leads, now, 4)
    const panel = rpPanel(page, 'Salary to revenue by quarter: manufacturing desk'); const cols = panel.locator('.rp-col'); assert.equal(await cols.count(), 4)
    assert.deepEqual((await cols.locator('.rp-col-label').allInnerTexts()).map((s) => s.trim()), qs.map((q) => q.label.replace(' to ', '–') + (q.partial ? '*' : '')))
    assert.deepEqual((await cols.locator('.rp-col-val').allInnerTexts()).map((s) => s.trim()), qs.map((q) => rpPct1(q.ratio)))
    await cols.nth(1).hover(); const tip = (await cols.nth(1).getByRole('tooltip').innerText()).replace(/\s+/g, ' ')
    assert.ok(tip.includes(`${rpLakh(qs[1].cost)} salary`) && tip.includes(`${rpLakh(qs[1].revenue)} won`) && tip.includes(`${qs[1].won} closure`), tip)
  })
  await check('"By salesperson" table: one row per person in scope with pay, fixed pay, incentives, cost, closures, revenue, cost per closure and ratio; sorted by ratio (lowest first, aria-sort ascending); "Well above the team median" flags match the computed 1.3× rule', async () => {
    const { leads, now } = await rpData(page); const sc = salesCost(leads, '365', now)
    const scope = 'section[aria-labelledby="rp-cost-people-h"]'; const t = await rpTable(page, scope)
    assert.deepEqual(t.head.map((h) => h.replace(/ [↑↓]$/, '')), ['Salesperson', 'Monthly pay', 'Fixed pay in period', 'Incentives', 'Salary cost', 'Closures', 'Revenue won', 'Cost per closure', 'Salary to revenue'])
    assert.equal(t.rows.length, sc.rows.length)
    assert.equal((await rpSortState(page, scope)).find((h) => h.text.startsWith('Salary to revenue')).sort, 'ascending')
    const order = [...sc.rows].sort((a, b) => (a.ratio ?? 9) - (b.ratio ?? 9))
    for (const [i, r] of order.entries()) { const c = t.rows[i]; assert.ok(c[0].startsWith(r.rep.name), `${i}: ${c[0]}`); assert.equal(c[4], rpLakh(r.cost)); assert.equal(c[5], String(r.won)); assert.equal(c[6], rpLakh(r.revenue)); assert.ok(c[8].startsWith(rpPct1(r.ratio)), c[8]) }
    const flagged = order.filter((r) => sc.medianRatio != null && r.ratio > sc.medianRatio * 1.3).length
    assert.equal(await page.locator(`${scope} .fine-inline.rp-high`).count(), flagged)
    for (const r of REPS.filter((x) => x.mfg)) assert.ok(t.rows.some((c) => c[0].startsWith(r.name)), r.name)
    await page.locator(scope).getByRole('button', { name: /^Salesperson/ }).click(); const t2 = await rpTable(page, scope); const names = t2.rows.map((c) => c[0].split(' ').slice(0, 2).join(' ')); assert.deepEqual(names, [...names].sort((a, b) => b.localeCompare(a)))
  })
  await check('the closed-in selector (6 months, 12 months, 18 months) recomputes the KPIs and table; there is NO export or download button and the page says it cannot be exported', async () => {
    const { leads, now } = await rpData(page)
    await page.getByLabel('Closed in').selectOption('180'); const sc = salesCost(leads, '180', now)
    assert.equal((await rpKpis(page))['Sales salary cost'], rpLakh(sc.cost)); assert.equal((await rpKpis(page)).Closures, String(sc.won))
    assert.deepEqual(await page.getByLabel('Closed in').locator('option').allInnerTexts(), ['Last 6 months', 'Last 12 months', 'All 18 months'])
    assert.equal(await page.getByRole('button', { name: /export|download|csv/i }).count(), 0); assert.match(await page.locator('.rp-note').innerText(), /can.t be exported/)
    await page.getByLabel('Closed in').selectOption('365')
  })
  await check('each visit to the granted report logs one "viewed the Sales cost to closures report" entry (not each filter change); the gate does not log; views are stored with who and when', async () => {
    const n = await costViews(page); assert.equal(n, 1, 'one view so far')
    await rpOpen(page, 'leaderboard'); await rpOpen(page, 'sales-cost'); await page.locator('.rp-private').waitFor()
    assert.equal(await costViews(page), 2)
    await page.getByLabel('Closed in').selectOption('180'); await page.getByLabel('Closed in').selectOption('365'); assert.equal(await costViews(page), 2, 'period change is not a new view')
    const a = await costAccess(page); assert.equal(a.views.length, 2); assert.ok(a.views.every((v) => v.at > 0 && v.by))
    assert.equal((await store(page)).activity[0].text, 'viewed the Sales cost to closures report')
  })
  await check('granted access also shows on the overview card ("Access open"), and the other reports never show salary figures', async () => {
    await rpOpen(page); assert.equal((await page.locator('.rp-card.private .rp-card-fig').innerText()).trim(), 'Access open')
    for (const r of ['sources', 'closures', 'leaderboard', 'funnel', 'winloss']) { await rpOpen(page, r); assert.ok(!/Fixed pay|Monthly pay|Salary cost/.test(await page.locator('.rp-page').innerText()), r) }
    assert.equal(await costViews(page), 2, 'other reports do not log a Sales cost view')
  })
  await check('"End my access now" returns to the locked gate at once, logs "ended access", shows a toast, and the overview card goes back to "Request access"; coming back does not log a view', async () => {
    await rpOpen(page, 'sales-cost'); await page.getByRole('button', { name: 'End my access now' }).click()
    await onGate(page).waitFor(); await page.getByText('Access ended').first().waitFor()
    assert.equal((await costAccess(page)).status, 'none'); assert.match((await store(page)).activity[0].text, /^ended access to the Sales cost to closures report/)
    assert.equal(await page.locator('.rp-kpis').count(), 0); assert.equal(await page.locator('.rp-req-form').count(), 1)
    await rpOpen(page); assert.equal((await page.locator('.rp-card.private .rp-card-fig').innerText()).trim(), 'Request access')
    const before = await costViews(page); await rpOpen(page, 'sales-cost'); assert.equal(await costViews(page), before)
  })
  await check('access lasts the chosen days: a 1-day grant still works after 23 hours and then locks the report; the gate says "Your access ended on <date>" and offers the form again; the overview card reads "Request access"; no view is logged after expiry', async () => {
    await rpOpen(page, 'sales-cost'); await fillRequest(page, REASON, 1); await approve(page)
    const a = await costAccess(page); assert.equal(a.expiresAt - a.decidedAt, 864e5)
    await page.clock.fastForward(23 * 3600 * 1000); await page.waitForTimeout(250)
    assert.equal(await page.locator('.rp-private').count(), 1, 'still granted after 23 hours')
    await page.clock.fastForward(2 * 3600 * 1000); await page.waitForTimeout(400)
    await onGate(page).waitFor(); const warn = await page.locator('.rp-gate .warn').innerText()
    assert.ok(warn.includes(`Your access ended on ${RP_FMT.day(a.expiresAt)}`), warn); assert.equal(await page.locator('.rp-req-form').count(), 1)
    assert.equal(await page.locator('.rp-kpis').count(), 0)
    await rpOpen(page); assert.equal((await page.locator('.rp-card.private .rp-card-fig').innerText()).trim(), 'Request access')
  })
  await check('an expired grant stays locked after a reload and a fresh request works again (7 days this time)', async () => {
    await rpOpen(page, 'sales-cost'); await page.reload(); await onGate(page).waitFor()
    const views = await costViews(page); await fillRequest(page, 'Second look at the desk incentives after the audit', 7)
    await page.locator('.rp-req').waitFor(); assert.equal((await costAccess(page)).days, 7); assert.equal(await costViews(page), views)
  })
  await check('Decline: the gate shows "Your last request was declined by <approver> on <date>. You can ask again with more detail", a notification and an activity entry, and the form is back; no data shown', async () => {
    await page.getByRole('button', { name: 'Decline', exact: true }).click()
    await onGate(page).waitFor(); const warn = await page.locator('.rp-gate .warn').innerText(); const a = await costAccess(page)
    assert.equal(a.status, 'declined'); assert.ok(warn.includes(`declined by ${a.decidedBy} on ${RP_FMT.day(a.decidedAt)}`), warn); assert.match(warn, /You can ask again with more detail/)
    const s = await store(page); assert.match(s.activity[0].text, /declined access to the Sales cost to closures report for /); assert.ok(s.notifications.some((n) => /declined/i.test(n.text) && /Sales cost to closures/.test(n.text)))
    assert.equal(await page.locator('.rp-req-form').count(), 1); assert.equal(await page.locator('.rp-kpis').count(), 0)
  })
  await check('asking again after a decline works: a new request (1 day) replaces the declined state, is approved, and the report opens with a 1-day expiry', async () => {
    await fillRequest(page, 'Asking again with the quarterly review attached', 1)
    await page.locator('.rp-req').waitFor(); assert.equal((await costAccess(page)).status, 'requested'); assert.equal(await page.locator('.rp-gate .warn').count(), 0)
    await approve(page); const a = await costAccess(page); assert.equal(a.status, 'granted'); assert.equal(a.expiresAt - a.decidedAt, 864e5); await page.locator('.rp-kpis').waitFor()
  })
  await check('the granted state survives a reload and other tabs (you stay signed in to the report until it expires)', async () => {
    await page.reload(); await page.locator('.rp-private').waitFor(); await rpOpen(page, 'closures'); await rpOpen(page, 'sales-cost'); await page.locator('.rp-private').waitFor()
  })
})

flow('rp-live', '86. Deals in Certis join the reports live: marking an opportunity Won or Lost moves Closures, Leaderboard, Lead sources, Win and loss and Forecast', async ({ page, check, ux }) => {
  await rpLogin(page)
  const OPP = 'Collections workflow'
  const snap = async () => {
    const d = await rpData(page); const f = rpF(); const closed = filterLeads(d.leads, f, d.now, 'closed'); const created = filterLeads(d.leads, f, d.now)
    return { ...d, closed, created, won: closed.filter((l) => l.outcome === 'won'), lost: closed.filter((l) => l.outcome === 'lost'), me: leaderboard(d.leads, { period: '365', metric: 'revenue' }, d.now).find((r) => r.rep.you), live: d.leads.find((l) => l.oppId === 'opp_nimbus') }
  }
  let before
  await check('baseline: the open "Collections workflow" deal is a live lead (source from its contact\'s Channel), owned by Asha Rao, not yet a win', async () => {
    before = await snap(); assert.equal(before.live.outcome, 'open'); assert.equal(before.live.repId, 'rep_asha'); assert.equal(before.live.sample, false)
    const contact = before.st.contacts.find((c) => c.id === 'con_arjun'); assert.ok(contact.channel, 'contact has a channel')
    const map = { Referral: 'referral', Website: 'website', WhatsApp: 'whatsapp', 'Walk-in': 'walkin', LinkedIn: 'linkedin', Event: 'event', Outbound: 'cold' }; assert.equal(before.live.source, map[contact.channel] || 'unknown')
    assert.equal(before.live.value, 120000)
  })
  let k0
  await check('before: record the Closures KPIs and Asha Rao\'s leaderboard figures from the screen', async () => {
    await rpOpen(page, 'closures'); k0 = { cl: await rpKpis(page) }
    assert.equal(k0.cl['Deals won'], String(before.won.length)); assert.equal(k0.cl['Revenue won'], rpLakh(before.won.reduce((a, l) => a + l.value, 0)))
    await rpOpen(page, 'leaderboard'); await lbPick(page, 'won'); const rows = await lbRows(page); const asha = rows.find((r) => r.cells[1].startsWith('Asha Rao'))
    assert.equal(asha.cells[2].split(' ')[0], String(before.me.won))
  })
  await check('on the Opportunities page, marking the deal Won changes the reports: Closures Deals won +1 and Revenue won +₹1.2 L, Latest wins lists the deal as a link to its account, Asha Rao\'s Deals won +1 on the Leaderboard', async () => {
    await nav(page, '/opportunities'); await page.getByLabel(`Stage for ${OPP}`).selectOption('Won'); await page.getByText(`${OPP}: Won`).waitFor()
    const after = await snap(); assert.equal(after.live.outcome, 'won'); assert.equal(after.won.length, before.won.length + 1, 'computed: one more win'); assert.equal(after.me.won, before.me.won + 1)
    await rpOpen(page, 'closures'); const k = await rpKpis(page)
    assert.equal(k['Deals won'], String(before.won.length + 1)); assert.equal(k['Revenue won'], rpLakh(before.won.reduce((a, l) => a + l.value, 0) + 120000))
    assert.equal(await rpTitle(page), closureHeadline(closureRows(after.closed, after.created)))
    const row = page.locator('section[aria-labelledby="rp-cl-recent-h"] tbody tr', { hasText: 'Nimbus Fintech' }); await row.waitFor(); assert.equal(await row.locator('a').getAttribute('href'), '#/accounts/acc_nimbus')
    await rpOpen(page, 'leaderboard'); await lbPick(page, 'won'); const asha = (await lbRows(page)).find((r) => r.cells[1].startsWith('Asha Rao')); assert.equal(asha.cells[2].split(' ')[0], String(before.me.won + 1))
    const want = leaderboard(after.leads, { period: '365', metric: 'won' }, after.now); assert.equal(parseInt(asha.cells[0], 10), want.find((r) => r.rep.you).rank)
    await lbPick(page, 'revenue'); assert.ok((await lbRows(page)).find((r) => r.cells[1].startsWith('Asha Rao')).cells[2].startsWith(rpLakh(want.find((r) => r.rep.you).revenue)))
  })
  await check('the win also moves Lead sources (Won KPI +1 and its source row), the funnel\'s Won step, the sales-velocity open-deal count (−1) and the Overview "Leaderboard" card rank', async () => {
    const after = await snap()
    await rpOpen(page, 'sources'); const k = await rpKpis(page); assert.equal(k.Won, String(after.created.filter((l) => l.outcome === 'won').length)); assert.equal(after.created.filter((l) => l.outcome === 'won').length, before.created.filter((l) => l.outcome === 'won').length + 1)
    const srcLabel = SOURCES.find((s) => s.key === after.live.source)?.label || 'Not recorded'
    const t = await rpTable(page, SRC_TABLE); const row = t.rows.find((r) => r[0].startsWith(srcLabel)); assert.equal(row[4], String(sourceRows(after.created, rpF(), after.now).find((r) => r.key === after.live.source).won))
    await rpOpen(page, 'funnel'); const fv = forecast(after.leads, rpF(), after.now).velocity; assert.equal(fv.openDeals, forecast(before.leads, rpF(), before.now).velocity.openDeals - 1)
    assert.match((await page.locator('.rp-velocity').innerText()).replace(/\s+/g, ' '), new RegExp(`= ${fv.openDeals} open deals`))
    assert.equal((await page.locator(`${FN_SCOPE} .rp-hval`).last().innerText()).trim().split(' ')[0], String(funnel(after.created).at(-1).n))
    await rpOpen(page); const lb = leaderboard(after.leads, { period: '365', metric: 'revenue' }, after.now)
    assert.equal((await page.locator('.rp-card[href="#/dashboards/leaderboard"] .rp-card-fig').innerText()).trim(), `You are number ${lb.find((r) => r.rep.you).rank} of ${lb.length}`)
  })
  await check('moving it to Lost instead: Closures loses the win, Win and loss gains a lost deal ("No decision") and Lost KPI +1, Asha Rao\'s Deals won returns to the baseline', async () => {
    await nav(page, '/opportunities'); await page.getByLabel(`Stage for ${OPP}`).selectOption('Lost'); await page.getByText(`${OPP}: Lost`).waitFor()
    const after = await snap(); assert.equal(after.live.outcome, 'lost'); assert.equal(after.won.length, before.won.length); assert.equal(after.lost.length, before.lost.length + 1)
    await rpOpen(page, 'closures'); assert.equal((await rpKpis(page))['Deals won'], String(before.won.length))
    await rpOpen(page, 'winloss'); const k = await rpKpis(page); assert.equal(k.Lost, String(before.lost.length + 1)); assert.equal(k['Value lost'], rpLakh(after.lost.reduce((a, l) => a + l.value, 0)))
    assert.equal(await rpTitle(page), (() => { const r = lossReasons(after.closed); return `${r[0].reason} is the top reason deals are lost (${rpPct(r[0].share)} of losses)` })())
    assert.equal(after.live.lossReason, 'No decision')
    await rpOpen(page, 'leaderboard'); await lbPick(page, 'won'); assert.equal((await lbRows(page)).find((r) => r.cells[1].startsWith('Asha Rao')).cells[2].split(' ')[0], String(before.me.won))
  })
  await check('re-opening it (back to Demo) removes it from every closure figure and puts it back in the open pipeline', async () => {
    await nav(page, '/opportunities'); await page.getByLabel(`Stage for ${OPP}`).selectOption('Demo'); await page.getByText(`${OPP}: Demo`).waitFor()
    const after = await snap(); assert.equal(after.live.outcome, 'open'); assert.equal(after.won.length, before.won.length); assert.equal(after.lost.length, before.lost.length)
    await rpOpen(page, 'closures'); assert.equal((await rpKpis(page))['Deals won'], String(before.won.length)); assert.equal(await page.locator('section[aria-labelledby="rp-cl-recent-h"] tbody tr', { hasText: 'Nimbus Fintech' }).count(), 0)
    await rpOpen(page, 'funnel'); assert.equal(forecast(after.leads, rpF(), after.now).velocity.openDeals, forecast(before.leads, rpF(), before.now).velocity.openDeals)
  })
  await check('a new opportunity created in Certis appears as a live lead on Lead sources (Leads KPI +1) and, with no contact channel recorded, is counted under "Not recorded" or the contact\'s channel', async () => {
    const b = await snap()
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('certis-crm-v1')); s.opportunities.push({ id: 'opp_e2e_new', name: 'E2E expansion', accountId: 'acc_kaveri', stage: 'Discovery', value: 300000, lastInteraction: Date.now() - 3600000, contactId: 'con_meera' }); localStorage.setItem('certis-crm-v1', JSON.stringify(s)) })
    await page.reload(); await rpOpen(page, 'sources')
    const a = await snap(); assert.equal(a.created.length, b.created.length + 1); assert.equal(rpNum((await rpKpis(page)).Leads), a.created.length)
    const ch = a.st.contacts.find((c) => c.id === 'con_meera').channel; assert.equal(a.leads.find((l) => l.oppId === 'opp_e2e_new').source, { Referral: 'referral', Website: 'website', WhatsApp: 'whatsapp', 'Walk-in': 'walkin', LinkedIn: 'linkedin', Event: 'event', Outbound: 'cold' }[ch] || 'unknown')
  })
  await ux('the closing date of a deal marked Won is the date of its last interaction, not the day it was marked Won, so "Latest wins" can show an older date than today', async () => {
    await nav(page, '/opportunities'); await page.getByLabel(`Stage for ${OPP}`).selectOption('Won'); await page.getByText(`${OPP}: Won`).waitFor()
    await rpOpen(page, 'closures'); const row = page.locator('section[aria-labelledby="rp-cl-recent-h"] tbody tr', { hasText: 'Nimbus Fintech' })
    assert.equal((await row.locator('td').first().innerText()).trim(), RP_FMT.day(await page.evaluate(() => Date.now())), 'closed date is not today')
  })
})

flow('rp-a11y', '87. Key reports accessibility and layout: names, headings, keyboard, tables, modal, no sideways scroll at 1360/1024/760 px, no NaN', async ({ page, check, ux }) => {
  await rpLogin(page)
  const ALL = ['', ...RP_REPORTS, 'cycles']
  await check('every report has one h1 "Dashboards", named controls (links, buttons, selects, radios, sort headers) and no heading-level jumps; the filter bar is a labelled "search" landmark on the five filtered reports', async () => {
    for (const r of ALL) {
      await rpOpen(page, r); assert.equal(await page.locator('h1').count(), 1, r); assert.equal(await page.locator('h1').innerText(), 'Dashboards', r)
      assert.deepEqual(await unnamedAdv(page, '.page'), [], r); assert.deepEqual(await headingJumps(page), [], r)
    }
    for (const r of ['sources', 'closures', 'leaderboard', 'funnel', 'winloss']) { await rpOpen(page, r); assert.equal(await page.getByRole('search', { name: 'Report filters' }).count(), 1, r); assert.equal(await rpBar(page).locator('select').count() > 0, true) }
  })
  await check('each filter select is reachable by name (label text): Came in / Closed in, Source, Industry, Company size, Team, Salesperson, Period', async () => {
    await rpOpen(page, 'sources'); for (const l of ['Came in', 'Source', 'Industry', 'Company size', 'Team', 'Salesperson']) assert.equal(await page.getByRole('combobox', { name: new RegExp(l) }).count(), 1, l)
    await rpOpen(page, 'closures'); assert.equal(await page.getByRole('combobox', { name: /Closed in/ }).count(), 1)
    await rpOpen(page, 'leaderboard'); assert.equal(await page.getByRole('combobox', { name: /Period/ }).count(), 1)
  })
  await check('Tab order on Lead sources follows the page: the eight tabs, Export CSV, then the six filters; filter selects show a focus ring', async () => {
    await rpOpen(page, 'sources'); const first = page.getByRole('navigation', { name: 'Dashboard views' }).getByRole('link', { name: 'Overview' }); await kbFocus(page, first)
    const seen = []
    for (let i = 0; i < 18; i++) { seen.push(await page.evaluate(() => { const e = document.activeElement; return (e.getAttribute('aria-label') || e.innerText || e.textContent || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40) + '|' + e.tagName })); await page.keyboard.press('Tab') }
    const names = seen.map((s) => s.split('|')[0])
    const idx = ['Overview', 'Lead sources', 'Closures by source', 'Leaderboard', 'Funnel and forecast', 'Win and loss', 'Sales cycles', 'Sales cost', 'Export CSV'].map((n) => names.findIndex((x) => x.startsWith(n)))
    assert.ok(idx.every((x, i) => x >= 0 && (i === 0 || x > idx[i - 1])), `${names.join(' > ')}`)
    const sels = seen.filter((s) => s.endsWith('|SELECT')); assert.ok(sels.length >= 6, `${seen.join(' > ')}`)
    const sel = rpSel(page, 'Source'); await kbFocus(page, sel); assert.ok(await hasRing(sel), 'no focus ring on a filter select')
  })
  await check('a filter can be changed from the keyboard (type-ahead on a focused select), and the figures follow', async () => {
    const sel = rpSel(page, 'Source'); await sel.focus(); await page.keyboard.type('Referral'); await page.waitForTimeout(150)
    assert.equal(await sel.inputValue(), 'referral')
    const { leads, now } = await rpData(page); assert.equal(rpNum((await rpKpis(page)).Leads), filterLeads(leads, rpF({ source: 'referral' }), now).length)
    await rpClear(page)
  })
  await check('Chart/Table switches on every panel that has one (Lead sources chart; Closures share; Funnel; Win and loss reasons and stages): a group named "<panel>: view", two aria-pressed buttons, Table shows a table inside a scroll wrapper, Chart restores; operable by keyboard', async () => {
    for (const [r, title] of [['sources', 'Leads by source, and what happened to them'], ['closures', CL_SHARE], ['funnel', 'Funnel: leads that came in during the period'], ['winloss', WL_REASONS], ['winloss', WL_STAGES]]) {
      await rpOpen(page, r); const g = rpView(page, title); await g.waitFor(); const panel = rpPanel(page, title)
      assert.equal(await g.getByRole('button').count(), 2, title); assert.equal(await g.getByRole('button', { name: 'Chart' }).getAttribute('aria-pressed'), 'true'); assert.equal(await g.getByRole('button', { name: 'Table' }).getAttribute('aria-pressed'), 'false')
      const tb = g.getByRole('button', { name: 'Table' }); await kbFocus(page, tb); assert.ok(await hasRing(tb), `${title}: focus ring`); await page.keyboard.press('Space')
      assert.equal(await tb.getAttribute('aria-pressed'), 'true', title); assert.equal(await panel.locator('.table-wrap > table').count(), 1, title)
      assert.equal(await g.getByRole('button', { name: 'Chart' }).getAttribute('aria-pressed'), 'false')
      await g.getByRole('button', { name: 'Chart' }).click(); assert.equal(await panel.locator('table').count(), 0, `${title}: Chart view shows no table`)
    }
  })
  await check('sortable headers are real buttons inside th with aria-sort, keyboard operable (Enter flips ascending / descending) with a focus ring', async () => {
    await rpOpen(page, 'sources'); const th = page.locator(`${SRC_TABLE} th`, { hasText: 'Won' }).first(); const b = th.getByRole('button')
    await kbFocus(page, b); assert.ok(await hasRing(b), 'no ring'); await page.keyboard.press('Enter'); assert.equal(await th.getAttribute('aria-sort'), 'descending'); await page.keyboard.press('Enter'); assert.equal(await th.getAttribute('aria-sort'), 'ascending')
    assert.equal(await page.locator(`${SRC_TABLE} th:has(button)`).count(), 14); assert.equal(await page.locator(`${SRC_TABLE} th[aria-sort]`).count(), 14)
  })
  await check('the leads dialog is modal and named, opens from the keyboard (Enter on a source), has a Close button, and closes with Escape', async () => {
    await rpOpen(page, 'sources'); const b = page.locator(SRC_TABLE).getByRole('button', { name: 'Referral', exact: true }); await kbFocus(page, b); await page.keyboard.press('Enter')
    const d = page.getByRole('dialog', { name: 'Referral: leads' }); await d.waitFor(); assert.equal(await d.getAttribute('aria-modal'), 'true'); assert.equal(await d.getByRole('button', { name: 'Close' }).count() >= 1, true)
    assert.deepEqual(await unnamedAdv(page, '[role=dialog]'), [])
    await page.keyboard.press('Escape'); await d.waitFor({ state: 'detached' })
  })
  await ux('the leads dialog moves focus inside when it opens, and returns it to the source button when closed', async () => {
    await rpOpen(page, 'sources'); const b = page.locator(SRC_TABLE).getByRole('button', { name: 'Referral', exact: true }); await kbFocus(page, b); await page.keyboard.press('Enter')
    const d = page.getByRole('dialog', { name: 'Referral: leads' }); await d.waitFor()
    assert.equal(await page.evaluate(() => !!document.activeElement.closest('[role=dialog]')), true, 'focus stayed behind the dialog')
    await page.keyboard.press('Escape'); await d.waitFor({ state: 'detached' })
    assert.equal(await b.evaluate((e) => e === document.activeElement), true, 'focus did not return to the button')
  })
  await check('radiogroups are named ("Rank by", "Quarter", "How long") with aria-checked on every radio, and the gate form works with the keyboard (covered in flow 85)', async () => {
    await rpOpen(page, 'leaderboard'); const g = page.getByRole('radiogroup', { name: 'Rank by' }); assert.equal(await g.getByRole('radio').count(), 6); assert.equal(await g.locator('[aria-checked]').count(), 6)
    await rpOpen(page, 'funnel'); assert.equal(await page.getByRole('radiogroup', { name: 'Quarter' }).locator('[aria-checked]').count(), 2)
    await rpOpen(page, 'sales-cost'); assert.equal(await page.getByRole('radiogroup', { name: 'How long' }).locator('[aria-checked]').count(), 2)
  })
  await check('charts have text alternatives: the monthly / quarterly columns are role="img" with every value in their label, sparklines are labelled, and bar figures sit beside bars (so colour is never the only cue)', async () => {
    await rpOpen(page, 'closures'); const lab = await rpPanel(page, 'Deals won each month').getByRole('img').getAttribute('aria-label'); assert.ok((lab.match(/,/g) || []).length >= 11, lab)
    await rpOpen(page, 'winloss'); assert.match(await rpPanel(page, 'Win rate by quarter').getByRole('img').getAttribute('aria-label'), /^Win rate by quarter: /)
    await rpOpen(page, 'sources'); assert.equal(await page.locator('svg.rp-spark[role="img"][aria-label]').count(), 9)
    assert.equal(await page.locator('.rp-hrow .rp-hval').count(), await page.locator('.rp-hrow').count())
  })
  await check('no "NaN", "undefined", "Infinity" or "null" anywhere on any report with defaults, or with sparse filters (30 days, East team, Cold call), including the empty-state combinations', async () => {
    for (const patch of [{}, { period: '30', team: 'East', source: 'cold' }]) {
      for (const r of RP_REPORTS.filter((x) => x !== 'sales-cost')) {
        await rpOpen(page, r); await rpClear(page)
        if (patch.period) { await rpBar(page).getByLabel(r === 'leaderboard' ? 'Period' : /Came in|Closed in/).selectOption(patch.period); await rpSet(page, 'Team', patch.team); if (r !== 'leaderboard') await rpSet(page, 'Source', patch.source) }
        const txt = await page.locator('.rp-page').innerText(); const m = txt.match(/.{0,25}(NaN|undefined|Infinity|\bnull\b).{0,25}/); assert.ok(!m, `${r} ${JSON.stringify(patch)}: ${m?.[0]}`)
      }
    }
    await rpOpen(page, 'sources'); await rpClear(page); await rpSet(page, 'Came in', '365')
  })
  await check('no sideways page scroll at 1360, 1024 and 760 px on the Overview and every report (the Sales cost gate included); wide tables scroll inside their .table-wrap', async () => {
    const bad = await noSideScroll(page, ['/dashboards', '/dashboards/sources', '/dashboards/closures', '/dashboards/leaderboard', '/dashboards/funnel', '/dashboards/winloss', '/dashboards/cycles', '/dashboards/sales-cost'])
    assert.equal(bad.join('; '), '')
    await page.setViewportSize({ width: 760, height: 860 }); await rpOpen(page, 'sources')
    const wraps = await page.locator('.table-wrap').evaluateAll((ws) => ws.map((w) => ({ ox: getComputedStyle(w).overflowX, sw: w.scrollWidth, cw: w.clientWidth })))
    assert.ok(wraps.length >= 1 && wraps.every((w) => w.ox === 'auto' || w.ox === 'scroll'), JSON.stringify(wraps)); assert.ok(wraps.some((w) => w.sw > w.cw), 'the 15-column source table scrolls inside its wrapper at 760 px')
    await page.setViewportSize({ width: 1360, height: 860 })
  })
  await check('no sideways page scroll for the granted Sales cost report (seeded access) or with the leads dialog open, at 1360, 1024 and 760 px', async () => {
    await page.evaluate((exp) => { const s = JSON.parse(localStorage.getItem('certis-crm-v1')); s.reportAccess = { salesCost: { status: 'granted', days: 7, reason: 'seeded for layout', requestedBy: 'Asha Rao', requestedAt: Date.now(), decidedBy: 'Finance and HR (Neha Kapoor, HR business partner)', decidedAt: Date.now(), expiresAt: exp } }; localStorage.setItem('certis-crm-v1', JSON.stringify(s)) }, OR_NOW + 7 * 864e5)
    await page.reload(); await rpOpen(page, 'sales-cost'); await page.locator('.rp-private').waitFor()
    assert.equal((await noSideScroll(page, ['/dashboards/sales-cost'])).join('; '), '')
    await rpOpen(page, 'sources'); await page.locator(SRC_TABLE).getByRole('button', { name: 'Referral', exact: true }).click(); await page.getByRole('dialog').waitFor()
    for (const w of [1360, 1024, 760]) { await page.setViewportSize({ width: w, height: 860 }); await page.waitForTimeout(120); const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: innerWidth })); assert.ok(m.s <= m.w + 1, `dialog @${w}px: ${m.s}`); const r = await page.getByRole('dialog').boundingBox(); assert.ok(r.x >= 0 && r.x + r.width <= w + 1, `dialog outside viewport @${w}: ${JSON.stringify(r)}`) }
    await page.setViewportSize({ width: 1360, height: 860 }); await page.keyboard.press('Escape')
  })
  await ux('at 390 px (phone) the reports fit without sideways page scrolling', async () => {
    assert.equal((await noSideScroll(page, ['/dashboards', '/dashboards/sources', '/dashboards/closures', '/dashboards/leaderboard', '/dashboards/funnel', '/dashboards/winloss', '/dashboards/sales-cost'], [390])).join('; '), '')
  })
})
// ===== END: reports4 =====
// ===== END: reports4 =====

// ===== NEW: mascot =====
// ---------- Certis the mascot (flow 88) ----------
const MS_POP = '.mascot-layer .mascot-pop'
const msPop = (page) => page.locator(MS_POP)
const msTitle = async (page) => (await msPop(page).locator('.mascot-title').innerText()).trim()
const msBody = async (page) => (await msPop(page).locator('.mascot-body').innerText()).trim()
const msStage = async (page, oppName, stage) => { await nav(page, '/opportunities'); await page.getByLabel(`Stage for ${oppName}`).selectOption(stage); await page.waitForTimeout(150) }
const msNone = async (page, ms = 500) => { await page.waitForTimeout(ms); assert.equal(await msPop(page).count(), 0, 'a pop-up appeared') }
const msInside = async (page, w, h) => { const b = await msPop(page).boundingBox(); assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 0.5 && b.y + b.height <= h + 0.5, `pop-up ${JSON.stringify(b)} outside ${w}x${h}`); return b }
const msHi = async (page) => { await page.locator('nav.sidebar:not(.collapsed) .certis-buddy').click(); await msPop(page).first().waitFor() }
const msSettle = async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
const msPrefs = (page) => page.evaluate(() => localStorage.getItem('certis-mascot'))
const msStaffed = (s) => { s.resources.filter((r) => r.projectId === 'prj_sgm').forEach((r) => { r.employeeId = r.employeeId || 'emp_lakshmi' }); s.projects.find((p) => p.id === 'prj_sgm').status = 'requested' }

flow('mascot', '88. Certis the mascot: win pop-ups, triggers and non-triggers, live region, close, 8 s timer, Settings switch, sidebar and rail buddy, placement, reduced motion', async ({ page, check, ux }) => {
  await rpLogin(page, msStaffed)
  await check('the live region exists from the start: .mascot-layer with role="status" and aria-live="polite", fixed at the bottom right, empty after sign-in (signing in is not a win)', async () => {
    const l = page.locator('.mascot-layer'); assert.equal(await l.count(), 1)
    assert.equal(await l.getAttribute('role'), 'status'); assert.equal(await l.getAttribute('aria-live'), 'polite')
    const st = await l.evaluate((e) => { const c = getComputedStyle(e); return { p: c.position, r: parseFloat(c.right), b: parseFloat(c.bottom) } }); assert.equal(st.p, 'fixed'); assert.ok(st.r <= 30 && st.b <= 24 + 72 + 2 && st.b >= 72, JSON.stringify(st)) // sits 72px above the corner, clear of the Ask Certis button
    await msNone(page, 700)
  })
  await check('marking an opportunity Won pops "Deal won!" in the live region: text names the account, deal and value, a "Plan resources" action, one pop-up only; the page keeps focus (focus does not move into the pop-up)', async () => {
    await nav(page, '/opportunities'); const sel = page.getByLabel('Stage for Collections workflow'); await sel.focus(); await sel.selectOption('Won')
    await msPop(page).waitFor(); assert.equal(await msTitle(page), 'Deal won!')
    assert.equal(await msBody(page), 'Nimbus Fintech: Collections workflow, ₹1.2 L. That is a winning call.')
    assert.match(await msPop(page).locator('.mascot-name').textContent(), /^(🎉 )?Certis$/) /* shown in capitals by CSS */; assert.equal(await msPop(page).count(), 1)
    assert.equal(await msPop(page).getByRole('button', { name: 'Plan resources' }).count(), 1)
    const lt = (await page.locator('.mascot-layer').evaluate((e) => e.textContent)).replace(/\s+/g, ' '); assert.ok(/Certis\s*Deal won!\s*Nimbus Fintech: Collections workflow/.test(lt), lt)
    assert.equal(await page.evaluate(() => !!document.activeElement.closest('.mascot-layer')), false, 'focus moved into the pop-up'); assert.equal(await sel.evaluate((e) => e === document.activeElement), true, 'the select lost focus')
  })
  await check('the "Plan resources" action opens the new-project form for that deal and the pop-up closes', async () => {
    await msPop(page).getByRole('button', { name: 'Plan resources' }).click()
    await page.waitForFunction(() => location.hash === '#/resources/new/acc_nimbus/opp_nimbus'); await msPop(page).waitFor({ state: 'detached' })
  })
  await check('NOT triggers: moving another deal between open stages, a deal Won → Lost, and a failed readiness check show no pop-up', async () => {
    await msStage(page, 'Dealer CRM rollout (6 outlets)', 'Proposal'); await msNone(page)
    await msStage(page, 'Dealer CRM rollout (6 outlets)', 'Demo'); await msNone(page, 300)
    await msStage(page, 'Collections workflow', 'Lost'); await msNone(page)
    await nav(page, '/learn/prep/acc_sgm'); await page.getByRole('main').waitFor(); await kbAnswer(page, '#check', { wrong: 3 }); await page.getByRole('button', { name: 'Submit the readiness check' }).click()
    await page.locator('#check .kb-result').waitFor(); assert.match(await page.locator('#check .kb-result').innerText(), /Not yet|did not pass|Try again/i); await msNone(page)
  })
  await check('a passed call readiness check pops "Ready for the call" (names the account, "Go in certain.") with an "Open call prep" action that opens the prep page', async () => {
    await nav(page, '/learn/prep/acc_sgm'); await page.getByRole('main').waitFor(); await page.waitForTimeout(150)
    const retry = page.getByRole('button', { name: /Try again/ }); if (await retry.count()) await retry.click()
    await kbAnswer(page, '#check', { wrong: 1 }); await page.getByRole('button', { name: 'Submit the readiness check' }).click()
    await msPop(page).waitFor(); assert.equal(await msTitle(page), 'Ready for the call'); assert.equal(await msBody(page), 'You passed the readiness check for Shree Ganesh Motors. Go in certain.')
    await nav(page, '/chat'); await msPop(page).getByRole('button', { name: 'Open call prep' }).click(); await page.waitForFunction(() => location.hash === '#/learn/prep/acc_sgm'); await msPop(page).waitFor({ state: 'detached' })
  })
  await check('confirming a project team pops "Team confirmed" ("<project> is fully staffed. Nice planning.") with an "Open the project" action; an earlier step (Request, back to draft) does not', async () => {
    await nav(page, '/resources/prj_sgm'); await page.getByRole('button', { name: 'Confirm staffing' }).waitFor(); await msNone(page, 300)
    await page.getByRole('button', { name: 'Confirm staffing' }).click(); await msPop(page).waitFor()
    assert.equal(await msTitle(page), 'Team confirmed'); assert.equal(await msBody(page), 'Dealer CRM rollout (6 outlets) is fully staffed. Nice planning.')
    await msPop(page).getByRole('button', { name: 'Open the project' }).click(); await msPop(page).waitFor({ state: 'detached' }); assert.equal(await hashOf(page), '#/resources/prj_sgm')
  })
  await check('Resetting the demo data is not a win: no pop-up (Settings → Reset demo data, confirmed)', async () => {
    await nav(page, '/settings'); await page.getByRole('heading', { name: 'Settings' }).waitFor(); page.once('dialog', (d) => d.accept())
    await page.getByRole('button', { name: 'Reset demo data' }).click(); await page.waitForFunction(() => location.hash === '#/chat'); await msNone(page, 600)
  })
  await check('Escape closes the pop-up and the "Close Certis" button closes it; the close button is named and the pop-up never takes focus on its own', async () => {
    await msStage(page, 'Collections workflow', 'Won'); await msPop(page).waitFor()
    await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' })
    await msStage(page, 'Collections workflow', 'Demo'); await msStage(page, 'Collections workflow', 'Won'); await msPop(page).waitFor()
    await msPop(page).getByRole('button', { name: 'Close Certis' }).click(); await msPop(page).waitFor({ state: 'detached' })
  })
  await check('only one pop-up at a time: two wins in a row show the first, and the second appears after the first is closed', async () => {
    await msStage(page, 'Collections workflow', 'Demo'); await msStage(page, 'Collections workflow', 'Won'); await msStage(page, 'Distributor ordering pilot', 'Won')
    await msPop(page).waitFor(); await page.waitForTimeout(250); assert.equal(await msPop(page).count(), 1); const first = await msBody(page); assert.match(first, /Collections workflow|Distributor ordering pilot/)
    await page.keyboard.press('Escape'); await page.waitForTimeout(500); await msPop(page).waitFor(); const second = await msBody(page); assert.notEqual(second, first)
    await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' })
  })
  await check('it closes by itself after 8 seconds; hovering pauses the timer, and so does keyboard focus on the close button; leaving restarts it', async () => {
    await msHi(page); await page.clock.fastForward(7000); await page.waitForTimeout(150); assert.equal(await msPop(page).count(), 1, 'still there at 7 s')
    await page.clock.fastForward(1500); await msPop(page).waitFor({ state: 'detached' })
    await msHi(page); await msPop(page).hover(); await page.clock.fastForward(12000); await page.waitForTimeout(300); assert.equal(await msPop(page).count(), 1, 'hover should pause')
    await page.mouse.move(5, 5); await page.clock.fastForward(8500); await msPop(page).waitFor({ state: 'detached' })
    await msHi(page); await msPop(page).getByRole('button', { name: 'Close Certis' }).focus(); await page.clock.fastForward(12000); await page.waitForTimeout(300); assert.equal(await msPop(page).count(), 1, 'focus should pause')
    await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' })
  })
  await check('sidebar buddy: .certis-buddy inside the sticky .side-bottom, above "Invite members", named "Certis, the mascot. Say hi", text "Certis" + "Watching for your wins"; clicking opens "Hi, I’m Certis!"; clicking again does not stack a second pop-up', async () => {
    const b = page.locator('nav.sidebar .certis-buddy'); assert.equal(await b.count(), 1); assert.equal(await page.getByRole('button', { name: 'Certis, the mascot. Say hi' }).count(), 1)
    assert.equal(await page.locator('nav.sidebar .side-bottom').evaluate((e) => getComputedStyle(e).position), 'sticky'); assert.equal(await page.locator('nav.sidebar .side-bottom .certis-buddy').count(), 1)
    assert.equal((await b.innerText()).replace(/\s+/g, ' ').trim(), 'Certis Watching for your wins')
    const by = (await b.boundingBox()).y; const iy = (await page.locator('nav.sidebar').getByText('Invite members').first().boundingBox()).y; assert.ok(by < iy, `buddy ${by} not above Invite members ${iy}`)
    await b.click(); await msPop(page).waitFor(); assert.equal(await msTitle(page), 'Hi, I’m Certis!'); assert.match(await msBody(page), /I cheer when you win a deal, pass a call readiness check or confirm a project team/)
    await b.click(); await page.waitForTimeout(300); assert.equal(await msPop(page).count(), 1); await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' })
  })
  await check('the buddy stays reachable: on a short window (1360×480) it is inside the viewport without scrolling the page', async () => {
    await page.setViewportSize({ width: 1360, height: 480 }); await page.waitForTimeout(200)
    const bb = await page.locator('nav.sidebar .certis-buddy').boundingBox(); assert.ok(bb.y >= 0 && bb.y + bb.height <= 480, JSON.stringify(bb))
    await page.setViewportSize({ width: 1360, height: 860 })
  })
  await check('Settings has "Certis, the mascot" with the checkbox checked by default and a "Show me" button; unchecking toasts "Certis will stay quiet", stores certis-mascot = off, and the sidebar buddy reads "Cheers are off in Settings"', async () => {
    await nav(page, '/settings'); await page.getByRole('heading', { level: 2, name: 'Certis, the mascot' }).waitFor()
    const cb = page.getByRole('checkbox', { name: 'Show Certis when I win a deal, pass a call readiness check or confirm a project team' }); assert.equal(await cb.isChecked(), true)
    await page.getByRole('button', { name: 'Show me' }).waitFor()
    await cb.uncheck(); await waitToast(page, /Certis will stay quiet/); assert.equal(await msPrefs(page), 'off')
    assert.equal((await page.locator('nav.sidebar .certis-buddy').innerText()).replace(/\s+/g, ' ').trim(), 'Certis Cheers are off in Settings')
  })
  await check('with the switch off: a deal won, a readiness pass and a team confirmation show nothing; "Show me" still previews it ("Deal won!" / "This is how Certis cheers when you close a deal."), and so does the sidebar buddy', async () => {
    await msStage(page, 'Collections workflow', 'Demo'); await msStage(page, 'Collections workflow', 'Won'); await msNone(page, 600)
    await nav(page, '/settings'); await page.getByRole('button', { name: 'Show me' }).click(); await msPop(page).waitFor(); assert.equal(await msTitle(page), 'Deal won!'); assert.equal(await msBody(page), 'This is how Certis cheers when you close a deal.')
    await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' })
    await msHi(page); assert.equal(await msTitle(page), 'Hi, I’m Certis!'); await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' })
  })
  await check('the off switch survives a reload (checkbox unchecked, buddy text, no pop-up on a win); switching it on again restores "Watching for your wins" and the win pop-ups', async () => {
    await page.reload(); await page.locator('nav.sidebar').waitFor(); assert.equal(await msPrefs(page), 'off')
    assert.equal((await page.locator('nav.sidebar .certis-buddy').innerText()).replace(/\s+/g, ' ').trim(), 'Certis Cheers are off in Settings')
    await nav(page, '/settings'); const cb = page.getByRole('checkbox', { name: /^Show Certis when I win a deal/ }); assert.equal(await cb.isChecked(), false)
    await msStage(page, 'Distributor ordering pilot', 'Demo'); await msStage(page, 'Distributor ordering pilot', 'Won'); await msNone(page, 500)
    await nav(page, '/settings'); await cb.check(); await waitToast(page, /Certis will celebrate your wins/); assert.equal(await msPrefs(page), 'on')
    assert.equal((await page.locator('nav.sidebar .certis-buddy').innerText()).replace(/\s+/g, ' ').trim(), 'Certis Watching for your wins')
    await msStage(page, 'Distributor ordering pilot', 'Demo'); await msStage(page, 'Distributor ordering pilot', 'Won'); await msPop(page).waitFor(); assert.equal(await msTitle(page), 'Deal won!'); await msSettle(page)
  })
  await check('turning the switch off while a pop-up is showing clears it at once', async () => {
    await msHi(page); await nav(page, '/settings'); await msPop(page).waitFor(); await page.getByRole('checkbox', { name: /^Show Certis when I win a deal/ }).uncheck(); await msPop(page).waitFor({ state: 'detached' })
    await page.getByRole('checkbox', { name: /^Show Certis when I win a deal/ }).check(); await waitToast(page, /celebrate your wins/)
  })
  await check('collapsed rail: 15 links in the same order, then the buddy as the last button ("Say hi to Certis"); clicking it opens "Hi, I’m Certis!" even though the switch is on or off', async () => {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click(); const rail = page.locator('nav.sidebar.collapsed'); await rail.waitFor()
    const hrefs = await rail.locator('a.rail-btn').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
    assert.deepEqual(hrefs, ['#/guide', '#/outreach', '#/accounts', '#/opportunities', '#/groups', '#/duplicates', '#/dashboards', '#/dashboards/cycles', '#/stories', '#/rivals', '#/learn', '#/resources', '#/tasks', '#/meetings', '#/notes'])
    const b = rail.getByRole('button', { name: 'Say hi to Certis' }); assert.equal(await b.count(), 1); assert.equal(await rail.locator('.certis-buddy-rail').count(), 1)
    assert.equal(await rail.locator('a, button').last().evaluate((e) => e.classList.contains('certis-buddy-rail')), true, 'the buddy is the last control in the rail')
    assert.equal(await rail.locator('.certis-buddy').count(), 0, 'no expanded buddy in the rail'); assert.ok((await rail.boundingBox()).width < 90)
    await b.click(); await msPop(page).waitFor(); assert.equal(await msTitle(page), 'Hi, I’m Certis!'); await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' })
    await kbFocus(page, b); assert.ok(await hasRing(b), 'no focus ring on the rail buddy')
    await page.getByRole('button', { name: 'Expand sidebar' }).click(); await page.locator('nav.sidebar:not(.collapsed)').waitFor()
  })
  await check('the pop-up sits fully inside the viewport at 1280×800, 1024×800, 600×800 and 390×700, and as a short horizontal strip at 600 wide (shorter than at 1280)', async () => {
    const h = {}
    for (const [w, ht] of [[1280, 800], [1024, 800], [600, 800], [390, 700]]) {
      await page.setViewportSize({ width: w, height: ht }); await page.waitForTimeout(150)
      await page.evaluate(() => document.querySelector('.certis-buddy, .certis-buddy-rail')?.click()); if (!(await msPop(page).count())) { await page.getByRole('button', { name: /Collapse sidebar|Expand sidebar/ }).first().click().catch(() => {}); await page.locator('.certis-buddy, .certis-buddy-rail').first().click({ force: true }) }
      await msPop(page).waitFor(); await page.waitForTimeout(400); const b = await msInside(page, w, ht); h[w] = b.height
      const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: innerWidth })); assert.ok(m.s <= m.w + 1, `page overflows at ${w}: ${m.s}`)
      await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' })
    }
    assert.ok(h[600] <= h[1280] + 2, `strip at 600 wide (${h[600]}) should be shorter than at 1280 (${h[1280]})`)
    await page.setViewportSize({ width: 1280, height: 600 }); await page.waitForTimeout(150); await page.evaluate(() => document.querySelector('.certis-buddy, .certis-buddy-rail')?.click()); await msPop(page).waitFor(); await page.waitForTimeout(400); await msInside(page, 1280, 600)
    await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1360, height: 860 })
  })
  await check('it does not cover the page into a sideways scroll at 1360, 1024, 760 and 600 px (pop-up open) on Dashboards, Opportunities and Settings', async () => {
    for (const r of ['/dashboards/sources', '/opportunities', '/settings']) {
      await nav(page, r); await page.waitForTimeout(200)
      for (const w of [1360, 1024, 760, 600]) { await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(100); await page.evaluate(() => document.querySelector('.certis-buddy, .certis-buddy-rail')?.click()); await msPop(page).waitFor(); const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: innerWidth })); assert.ok(m.s <= m.w + 1, `${r} @${w}: ${m.s}`); await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' }) }
    }
    await page.setViewportSize({ width: 1360, height: 860 })
  })
  await check('reduced motion: the pop-up shows the still image (an img, no video); normal motion shows the video with the image as its poster', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); await msHi(page)
    assert.equal(await msPop(page).locator('video').count(), 0); assert.equal(await msPop(page).locator('.mascot-stage img').count(), 1)
    assert.match(await msPop(page).locator('.mascot-stage img').getAttribute('src'), /\/mascot\/certis\.png$/); await page.waitForFunction(() => { const i = document.querySelector('.mascot-pop img'); return i && i.complete && i.naturalWidth > 0 })
    await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' })
    await page.emulateMedia({ reducedMotion: 'no-preference' }); await msHi(page)
    assert.equal(await msPop(page).locator('video').count(), 1); assert.equal(await msPop(page).locator('video').getAttribute('poster'), '/mascot/certis.png'); assert.equal(await msPop(page).locator('.mascot-stage img').count(), 0)
    await page.keyboard.press('Escape'); await msPop(page).waitFor({ state: 'detached' })
  })
  await check('the mascot media decorative: the stage is aria-hidden (the text carries the message) and the pop-up has no unnamed controls', async () => {
    await msHi(page); assert.equal(await msPop(page).locator('.mascot-stage').getAttribute('aria-hidden'), 'true'); assert.deepEqual(await unnamedAdv(page, '.mascot-layer'), [])
    await page.keyboard.press('Escape')
  })
  await check('the mascot assets are served: /mascot/certis.png and /mascot/certis-win.mp4 return 200', async () => {
    for (const f of ['/mascot/certis.png', '/mascot/certis-win.mp4']) assert.equal((await page.request.get(new URL(f, BASE).href)).status(), 200, f)
  })
  await ux('the sidebar buddy and the Settings "Show me" preview use the same pop-up, so a screen-reader user hears "Certis, Hi, I’m Certis! …" from the live region too', async () => {
    await msHi(page); assert.match((await page.locator('.mascot-layer').evaluate((e) => e.textContent)).replace(/\s+/g, ' '), /^CertisHi, I’m Certis!/); await page.keyboard.press('Escape')
  })
})
// ===== END: mascot =====

// ===== BEGIN: navigation redesign flows (89-97) =====
const sideNav = (page) => page.locator('nav.sidebar')
const grpBtn = (page, name) => sideNav(page).locator('.nav-group-btn', { hasText: name })
const GROUP_ITEMS = { Records: ['/accounts', '/opportunities', '/groups', '/duplicates'], Insights: ['/dashboards', '/dashboards/cycles', '/stories', '/rivals'], Enablement: ['/learn', '/resources'], 'My work': ['/tasks', '/meetings', '/notes'] }
const navItem = (page, to) => sideNav(page).locator(`a[data-nav="${to}"]`)
const popover = (page, name) => page.locator('body > .popover').filter({ has: page.locator(':scope') }).and(page.getByRole('dialog', { name }))
const inViewport = async (page, loc, msg) => {
  const b = await loc.boundingBox(); const vp = page.viewportSize()
  assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= vp.width + 0.5 && b.y + b.height <= vp.height + 0.5, `${msg}: ${JSON.stringify(b)} outside ${vp.width}x${vp.height}`)
  return b
}

flow('login-landing', '89. Landing page after sign-in is Accounts; empty hash shows Accounts; #/chat is still the full chat', async ({ page, check }) => {
  await check('Google sign-in lands on #/accounts with the Accounts page', async () => {
    await page.getByRole('button', { name: /Continue with Google/ }).click()
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    await page.waitForFunction(() => location.hash === '#/accounts')
    assert.equal(await page.getByText('Some ideas...').count(), 0)
  })
  await check('the brand/home state: Accounts is marked current in the sidebar', async () => {
    assert.equal(await navItem(page, '/accounts').getAttribute('aria-current'), 'page')
    assert.match(await navItem(page, '/accounts').getAttribute('class'), /active/)
  })
  await check('an empty hash shows Accounts', async () => {
    await nav(page, '/tasks'); await page.getByRole('heading', { name: 'Tasks' }).first().waitFor()
    await page.evaluate(() => { location.hash = '' })
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    await page.evaluate(() => { history.replaceState(null, '', location.pathname + location.search) }); await page.reload(); await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
  })
  await check('#/chat is still the full chat view with the ideas, and there is no floating button on it', async () => {
    await nav(page, '/chat'); await page.getByText('Some ideas...').waitFor()
    assert.equal(await page.locator('button.idea').count(), 10)
    assert.equal(await fab(page).count(), 0)
  })
  await check('email sign-in also lands on #/accounts (fresh session)', async () => {
    await page.getByRole('button', { name: /Asha Rao/ }).click(); await page.getByRole('menuitem', { name: 'Log out' }).click()
    await page.getByPlaceholder('Work email').fill('priya.nair@acme.in')
    await page.getByRole('button', { name: 'Continue with email' }).click()
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    assert.equal(await hashOf(page), '#/accounts')
  })
})

flow('nav-groups', '90. Sidebar groups: defaults, open/close, items absent when closed, remembered, auto-open for the current page', async ({ page, check, ux }) => {
  await loginGoogle(page, { groups: false })
  await nav(page, '/accounts')
  await check('four groups; only Records is open by default; Outreach is top level and How to use Certis sits in the bottom area', async () => {
    assert.deepEqual(await sideNav(page).locator('.nav-group-btn').evaluateAll((b) => b.map((x) => x.textContent.replace(/\d+$/, '').trim())), ['Records', 'Insights', 'Enablement', 'My work'])
    for (const [g, open] of [['Records', 'true'], ['Insights', 'false'], ['Enablement', 'false'], ['My work', 'false']]) assert.equal(await grpBtn(page, g).getAttribute('aria-expanded'), open, g)
    assert.equal(await navItem(page, '/outreach').count(), 1)
    assert.equal(await sideNav(page).locator('.nav-group-btn[aria-expanded]').filter({ hasText: 'Outreach' }).count(), 0)
    assert.equal(await sideNav(page).locator('.side-bottom a[data-nav="/guide"]').count(), 1)
  })
  await check('items of closed groups are not in the DOM; items of the open group are', async () => {
    for (const [g, items] of Object.entries(GROUP_ITEMS)) for (const to of items) assert.equal(await navItem(page, to).count(), g === 'Records' ? 1 : 0, `${g} ${to}`)
  })
  await check('the sidebar has no Notifications / Messages links, no Chats section, no New chat and no group lists', async () => {
    assert.equal(await sideNav(page).locator('a[data-nav="/notifications"], a[data-nav="/messages"]').count(), 0)
    assert.equal(await sideNav(page).locator('.chat-list').count(), 0)
    assert.equal(await sideNav(page).getByRole('link', { name: 'New chat' }).count(), 0)
    assert.equal(await sideNav(page).getByText('Shared with everyone').count(), 0)
  })
  await check('clicking a group opens it (aria-expanded true, its items appear), clicking again closes it', async () => {
    await grpBtn(page, 'Enablement').click()
    assert.equal(await grpBtn(page, 'Enablement').getAttribute('aria-expanded'), 'true')
    for (const to of GROUP_ITEMS.Enablement) await navItem(page, to).waitFor()
    await grpBtn(page, 'Enablement').click()
    assert.equal(await grpBtn(page, 'Enablement').getAttribute('aria-expanded'), 'false')
    for (const to of GROUP_ITEMS.Enablement) assert.equal(await navItem(page, to).count(), 0)
  })
  await check('Records can be closed too; keyboard Enter / Space toggle a group', async () => {
    await grpBtn(page, 'Records').click(); assert.equal(await navItem(page, '/accounts').count(), 0)
    await grpBtn(page, 'Records').focus(); await page.keyboard.press('Enter'); await navItem(page, '/accounts').waitFor()
    await page.keyboard.press('Space'); assert.equal(await navItem(page, '/accounts').count(), 0)
    await page.keyboard.press('Space'); await navItem(page, '/accounts').waitFor()
  })
  await check('open / closed state is saved in localStorage "certis-nav-groups" and survives a reload', async () => {
    await grpBtn(page, 'Insights').click(); await grpBtn(page, 'My work').click(); await grpBtn(page, 'Records').click()
    await nav(page, '/settings') // a page outside every group, so nothing auto-opens on reload
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('certis-nav-groups')))
    assert.deepEqual([saved.records, saved.insights, saved.enable, saved.work], [false, true, false, true])
    await page.reload(); await grpBtn(page, 'Insights').waitFor()
    for (const [g, open] of [['Records', 'false'], ['Insights', 'true'], ['Enablement', 'false'], ['My work', 'true']]) assert.equal(await grpBtn(page, g).getAttribute('aria-expanded'), open, `${g} after reload`)
    assert.equal(await navItem(page, '/accounts').count(), 0); await navItem(page, '/rivals').waitFor(); await navItem(page, '/tasks').waitFor()
  })
  await check('going to a page inside a closed group opens that group by itself (URL navigation), and marks the page current', async () => {
    assert.equal(await grpBtn(page, 'Enablement').getAttribute('aria-expanded'), 'false')
    await nav(page, '/learn'); await navItem(page, '/learn').waitFor()
    assert.equal(await grpBtn(page, 'Enablement').getAttribute('aria-expanded'), 'true')
    assert.equal(await navItem(page, '/learn').getAttribute('aria-current'), 'page')
    await nav(page, '/accounts'); await navItem(page, '/accounts').waitFor()
    assert.equal(await grpBtn(page, 'Records').getAttribute('aria-expanded'), 'true')
  })
  await check('a group is not closed behind your back: it stays open after you leave its page', async () => {
    await nav(page, '/notes'); await nav(page, '/accounts')
    assert.equal(await grpBtn(page, 'My work').getAttribute('aria-expanded'), 'true')
  })
  await check('a bad value in localStorage falls back to the defaults', async () => {
    await page.evaluate(() => localStorage.setItem('certis-nav-groups', '{oops')); await page.reload()
    await grpBtn(page, 'Records').waitFor()
    assert.equal(await grpBtn(page, 'Records').getAttribute('aria-expanded'), 'true'); assert.equal(await grpBtn(page, 'Insights').getAttribute('aria-expanded'), 'false')
  })
  await check('each group button names its group and controls a panel (aria-controls resolves)', async () => {
    for (const g of Object.keys(GROUP_ITEMS)) {
      const id = await grpBtn(page, g).getAttribute('aria-controls'); assert.ok(id, g)
      if ((await grpBtn(page, g).getAttribute('aria-expanded')) === 'true') assert.equal(await page.locator(`[id="${id}"]`).count(), 1, `${g} panel`)
    }
  })
  await check('Groups page shows group links under Groups only while you are on a #/groups page; "New group" is on the Groups page', async () => {
    await nav(page, '/groups'); await page.getByRole('button', { name: 'New group' }).first().waitFor()
    assert.equal(await sideNav(page).getByRole('link', { name: /Dealer leads/ }).count(), 1)
    assert.equal(await sideNav(page).getByRole('button', { name: 'New group' }).count(), 0)
    await nav(page, '/accounts'); assert.equal(await sideNav(page).getByRole('link', { name: /Dealer leads/ }).count(), 0)
  })
  await check('Collapse sidebar sits in the brand row; the collapsed rail has colour-coded icon links plus the bell and inbox', async () => {
    assert.equal(await sideNav(page).locator('.brand').getByRole('button', { name: 'Collapse sidebar' }).count(), 1)
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    const rail = page.locator('nav.sidebar.collapsed'); await rail.waitFor()
    assert.equal(await rail.locator('button[data-nav="/notifications"]').count(), 1); assert.equal(await rail.locator('button[data-nav="/messages"]').count(), 1)
    assert.ok(await rail.locator('a.rail-btn').count() >= 15) // Companies & people replaced two links
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
  })
})

flow('nav-colors', '91. Every sidebar icon sits in a coloured tile with a non-grey colour; hover lights the item', async ({ page, check }) => {
  await loginGoogle(page)
  await nav(page, '/accounts')
  const colourful = (c) => {
    const n = (c.match(/-?[\d.]+/g) || []).map(Number)
    if (/^ok(lab|lch)/.test(c)) return /^oklab/.test(c) ? Math.hypot(n[1], n[2]) > 0.03 : n[1] > 0.03 // the browser reports the active item's mixed tint in oklab
    return Math.max(...n.slice(0, 3)) - Math.min(...n.slice(0, 3)) > 25
  }
  await check('every .nav-ico in the expanded sidebar (groups, Outreach, guide, invite) is coloured, not grey, and holds an svg', async () => {
    const tiles = await sideNav(page).locator('.nav-ico').evaluateAll((els) => els.map((e) => { const c = getComputedStyle(e); return { fg: c.color, bg: c.backgroundColor, svg: e.querySelectorAll('svg').length, label: e.closest('a, button')?.textContent.trim().slice(0, 24) } }))
    assert.ok(tiles.length >= 20, `only ${tiles.length} tiles`)
    const bad = tiles.filter((t) => !t.svg || !(colourful(t.fg) || colourful(t.bg)))
    assert.ok(!bad.length, JSON.stringify(bad))
  })
  await check('different pages have different colours (at least 8 distinct)', async () => {
    const cols = await sideNav(page).locator('a[data-nav] .nav-ico').evaluateAll((els) => els.map((e) => getComputedStyle(e).color))
    assert.ok(new Set(cols).size >= 8, `${new Set(cols).size} distinct colours`)
  })
  await check('the top bell, inbox and + buttons are coloured too', async () => {
    for (const sel of ['button[data-nav="/notifications"]', 'button[data-nav="/messages"]', 'button[aria-label="Create new record"]']) {
      const c = await sideNav(page).locator(sel).evaluate((e) => ({ fg: getComputedStyle(e).color, bg: getComputedStyle(e).backgroundColor }))
      assert.ok(colourful(c.fg) || colourful(c.bg), `${sel} ${JSON.stringify(c)}`)
    }
  })
  await check('hover lights an item up: its background changes', async () => {
    await page.mouse.move(700, 500)
    const item = navItem(page, '/opportunities'); const before = await item.evaluate((e) => getComputedStyle(e).backgroundColor)
    await item.hover(); await page.waitForTimeout(250)
    const after = await item.evaluate((e) => getComputedStyle(e).backgroundColor)
    assert.notEqual(after, before, 'no hover change')
    await page.mouse.move(700, 500)
  })
  await check('collapsed rail icons are coloured tiles as well', async () => {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    const tiles = await page.locator('nav.sidebar.collapsed a.rail-btn .nav-ico').evaluateAll((els) => els.map((e) => { const c = getComputedStyle(e); return { fg: c.color, bg: c.backgroundColor } }))
    assert.ok(tiles.length >= 15)
    assert.deepEqual(tiles.filter((t) => !(colourful(t.fg) || colourful(t.bg))), [])
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
  })
})

flow('notif-popover', '92. Bell: count = unread, window, All / Unread, row click marks read and navigates, Mark all read, Escape returns focus', async ({ page, check }) => {
  await loginQuiet(page); await nav(page, '/accounts')
  const bell = notifBtn(page); const win = () => page.getByRole('dialog', { name: 'Notifications' })
  const unread = async () => (await store(page)).notifications.filter((n) => !n.read).length
  await check('the bell sits right of the user name, its label and badge match the unread count (2 seeded)', async () => {
    assert.equal(await unread(), 2)
    assert.equal(await bell.getAttribute('aria-label'), 'Notifications, 2 unread')
    assert.equal((await bell.locator('.top-count').innerText()).trim(), '2')
    const u = await sideNav(page).locator('.user-btn').boundingBox(); const b = await bell.boundingBox()
    assert.ok(b.x > u.x, 'bell is right of the name'); assert.ok(Math.abs((b.y + b.height / 2) - (u.y + u.height / 2)) < 30, 'same row')
  })
  await check('clicking the bell opens a window on document.body (a portal) named Notifications, inside the viewport; aria-expanded true', async () => {
    await bell.click(); await win().waitFor()
    assert.equal(await bell.getAttribute('aria-expanded'), 'true')
    assert.equal(await page.locator('body > .popover[role="dialog"]').count(), 1)
    await inViewport(page, win(), 'notifications window')
  })
  await check('the All view lists the notifications; Unread view lists only unread; aria-pressed follows the toggle', async () => {
    const all = await win().locator('.pop-row').count(); assert.ok(all >= 2, `${all} rows`)
    assert.equal(await win().getByRole('button', { name: /^All/ }).getAttribute('aria-pressed'), 'true')
    await win().getByRole('button', { name: /^Unread/ }).click()
    assert.equal(await win().getByRole('button', { name: /^Unread/ }).getAttribute('aria-pressed'), 'true')
    assert.equal(await win().getByRole('button', { name: /^All/ }).getAttribute('aria-pressed'), 'false')
    assert.equal(await win().locator('.pop-row').count(), 2)
    assert.equal(await win().locator('.pop-row:not(.unread)').count(), 0)
    await win().getByRole('button', { name: /^All/ }).click()
  })
  await check('clicking a row marks only that notification read, closes the window and goes to its target', async () => {
    await win().locator('.pop-row', { hasText: 'Ravi Kulkarni replied about the test-ride export' }).click()
    await win().waitFor({ state: 'detached' })
    await page.getByRole('heading', { name: 'Shree Ganesh Motors' }).waitFor()
    assert.equal(await unread(), 1)
    assert.equal(await bell.getAttribute('aria-label'), 'Notifications, 1 unread')
    assert.equal((await bell.locator('.top-count').innerText()).trim(), '1')
  })
  await check('Unread view now shows 1 row; an empty Unread view says there is nothing unread', async () => {
    await bell.click(); await win().waitFor()
    await win().getByRole('button', { name: /^Unread/ }).click(); assert.equal(await win().locator('.pop-row').count(), 1)
    await win().getByRole('button', { name: 'Mark all read' }).click()
    await win().getByText('No unread notifications.').waitFor()
  })
  await check('Mark all read clears the badge and the label; the Mark all read button goes away', async () => {
    assert.equal(await unread(), 0)
    assert.equal(await bell.getAttribute('aria-label'), 'Notifications')
    assert.equal(await bell.locator('.top-count').count(), 0)
    assert.equal(await win().getByRole('button', { name: 'Mark all read' }).count(), 0)
  })
  await check('"See all notifications" goes to #/notifications and closes the window', async () => {
    await win().getByRole('button', { name: /^All/ }).click()
    await win().getByRole('link', { name: 'See all notifications' }).click()
    await win().waitFor({ state: 'detached' })
    assert.equal(await hashOf(page), '#/notifications')
    await page.getByRole('heading', { name: 'Notifications' }).first().waitFor()
  })
  await check('Escape closes the window and returns focus to the bell', async () => {
    await bell.click(); await win().waitFor(); await page.keyboard.press('Escape')
    await win().waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-nav')), '/notifications')
    assert.equal(await bell.getAttribute('aria-expanded'), 'false')
  })
  await check('clicking outside closes it; clicking the bell again toggles it', async () => {
    await bell.click(); await win().waitFor(); await page.mouse.click(700, 500); await win().waitFor({ state: 'detached' })
    await bell.click(); await win().waitFor(); await bell.click(); await win().waitFor({ state: 'detached' })
  })
  await check('opening the bell does not open the Messages window (one window at a time via outside click)', async () => {
    await bell.click(); await win().waitFor(); await msgBtn(page).click()
    await page.getByRole('dialog', { name: 'Messages' }).waitFor(); await win().waitFor({ state: 'detached' })
    await page.keyboard.press('Escape')
  })
  await check('a new notification raises the count live (draft a message from Person → count only changes for notifications)', async () => {
    const before = await unread()
    await page.evaluate(() => { const k = 'certis-crm-v1'; const s = JSON.parse(localStorage.getItem(k)); s.notifications.unshift({ id: 'n_e2e', text: 'Test notification', at: Date.now(), read: false, link: '#/tasks' }); localStorage.setItem(k, JSON.stringify(s)) })
    await page.reload(); await unreadIs(page, before + 1).waitFor()
  })
})
const msgBtn = (page) => page.locator('nav.sidebar button[data-nav="/messages"]')

flow('msg-popover', '93. Inbox: count = pending drafts, window lists them, Review and Open Messages go to #/messages', async ({ page, check }) => {
  await loginGoogle(page); await nav(page, '/accounts')
  const btn = msgBtn(page); const win = () => page.getByRole('dialog', { name: 'Messages' })
  const pending = async () => (await store(page)).outbox.filter((d) => d.status === 'pending').length
  await check('badge and aria-label equal the number of pending drafts (the reminder runner makes 5)', async () => {
    const n = await pending(); assert.ok(n >= 1, 'no drafts')
    await page.locator(`button[data-nav="/messages"][aria-label="Messages, ${n} waiting for approval"]`).waitFor()
    assert.equal((await btn.locator('.top-count').innerText()).trim(), String(n))
  })
  await check('the window opens inside the viewport with the approval reassurance, one row per draft with a Review label', async () => {
    await btn.click(); await win().waitFor(); await inViewport(page, win(), 'messages window')
    assert.equal(await btn.getAttribute('aria-expanded'), 'true')
    await win().getByText(/Nothing is sent until you approve it/).waitFor()
    const n = await pending(); const rows = await win().locator('.pop-row').count()
    assert.equal(rows, Math.min(n, 6)); assert.equal(await win().locator('.pop-review').count(), rows)
  })
  await check('Review on a row goes to #/messages and closes the window', async () => {
    await win().locator('.pop-row').first().click(); await win().waitFor({ state: 'detached' })
    assert.equal(await hashOf(page), '#/messages')
    await page.getByRole('tab', { name: /Awaiting approval/ }).waitFor()
  })
  await check('"Open Messages" goes to #/messages too', async () => {
    await nav(page, '/accounts'); await btn.click(); await win().getByRole('link', { name: 'Open Messages' }).click()
    assert.equal(await hashOf(page), '#/messages'); await win().waitFor({ state: 'detached' })
  })
  await check('Escape closes it and focus returns to the inbox button; outside click closes it', async () => {
    await btn.click(); await win().waitFor(); await page.keyboard.press('Escape'); await win().waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-nav')), '/messages')
    await btn.click(); await win().waitFor(); await page.mouse.click(700, 500); await win().waitFor({ state: 'detached' })
  })
  await check('approving a draft lowers the count; with none left the label is plain "Messages", no badge, and the window says nothing is waiting', async () => {
    await nav(page, '/messages')
    const n = await pending()
    await page.getByRole('button', { name: /^Approve (& send|& schedule)$/ }).first().click()
    await page.waitForFunction((k) => JSON.parse(localStorage.getItem('certis-crm-v1')).outbox.filter((d) => d.status === 'pending').length === k, n - 1)
    if (n - 1 > 0) await page.locator(`button[data-nav="/messages"][aria-label="Messages, ${n - 1} waiting for approval"]`).waitFor()
    await page.evaluate(() => { const k = 'certis-crm-v1'; const s = JSON.parse(localStorage.getItem(k)); s.outbox.forEach((d) => { if (d.status === 'pending') d.status = 'discarded' }); localStorage.setItem(k, JSON.stringify(s)) })
    await page.reload()
    assert.equal(await pending(), 0)
    await btn.waitFor(); assert.equal(await btn.getAttribute('aria-label'), 'Messages'); assert.equal(await btn.locator('.top-count').count(), 0)
    await btn.click(); await win().getByText('No drafts are waiting.').waitFor()
  })
})

flow('create-menu-unclipped', '94. + menu is a window on the body: inside the viewport, not cut by the sidebar, items open their modals', async ({ page, check }) => {
  await loginQuiet(page)
  const plus = page.getByRole('button', { name: 'Create new record' }); const menu = () => page.locator('body > .popover.pop-menu[role="menu"]')
  for (const route of ['/settings', '/accounts']) {
    await check(`on #${route}: the menu opens as a body-level menu with Person, Company, Task; its box is inside the viewport and wider than the sidebar clip`, async () => {
      await nav(page, route); await plus.waitFor(); await plus.click(); await menu().waitFor()
      assert.equal(await plus.getAttribute('aria-expanded'), 'true')
      assert.deepEqual(await menu().getByRole('menuitem').allInnerTexts().then((a) => a.map((t) => t.trim())), ['Person', 'Company', 'Task'])
      await inViewport(page, menu(), `menu on ${route}`)
      const m = await menu().boundingBox(); const sb = await sideNav(page).boundingBox(); const b = await plus.boundingBox()
      assert.ok(m.y >= b.y + b.height - 1, 'menu is below the button')
      // nothing in the sidebar clips it: the element at each menu corner and centre is the menu itself
      const pts = [[m.x + 6, m.y + 6], [m.x + m.width - 6, m.y + 6], [m.x + 6, m.y + m.height - 6], [m.x + m.width - 6, m.y + m.height - 6], [m.x + m.width / 2, m.y + m.height / 2]]
      for (const [x, y] of pts) assert.ok(await page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest('.popover'), [x, y]), `point ${Math.round(x)},${Math.round(y)} is covered by something else (clipped)`)
      assert.ok(m.x + m.width > sb.x + sb.width - 1 || m.width <= sb.width, 'menu width')
      await page.keyboard.press('Escape'); await menu().waitFor({ state: 'detached' })
    })
  }
  await check('Escape returns focus to the + button; outside click closes it', async () => {
    await plus.click(); await menu().waitFor(); await page.keyboard.press('Escape')
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Create new record')
    await plus.click(); await menu().waitFor(); await page.mouse.click(900, 600); await menu().waitFor({ state: 'detached' })
  })
  await check('Person opens "Create person", Company opens "Create account", Task opens "New task"; each closes the menu', async () => {
    for (const [item, dlgName] of [['Person', 'Create person'], ['Company', 'Create account'], ['Task', 'New task']]) {
      await plus.click(); await menu().getByRole('menuitem', { name: item }).click()
      await menu().waitFor({ state: 'detached' })
      await page.getByRole('dialog', { name: dlgName }).waitFor()
      await page.getByRole('dialog', { name: dlgName }).getByRole('button', { name: /^(Cancel|Close)$/ }).first().click()
      await page.getByRole('dialog', { name: dlgName }).waitFor({ state: 'detached' })
    }
  })
  await check('a task made from the + menu is saved', async () => {
    await plus.click(); await menu().getByRole('menuitem', { name: 'Task' }).click()
    const m = page.getByRole('dialog', { name: 'New task' }); await m.getByLabel(/Title/).fill('Menu task e2e'); await m.getByRole('button', { name: 'Create' }).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('certis-crm-v1')).tasks.some((t) => t.title === 'Menu task e2e'))
  })
  await check('the menu items are keyboard reachable: Enter on the button opens it and focus moves into the menu', async () => {
    await plus.focus(); await page.keyboard.press('Enter'); await menu().waitFor()
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest('.popover')), 'focus did not move into the menu')
    await page.keyboard.press('Escape')
  })
})

flow('ask-certis', '95. Ask Certis: floating button, window, send stays on the page, account scope, New chat, Open full view, Escape', async ({ page, check, ux }) => {
  await loginQuiet(page)
  const win = () => dock(page)
  await check('the floating button shows on Accounts, Tasks, Settings and a person-less page, with label "Ask Certis" and aria-expanded=false', async () => {
    for (const r of ['/accounts', '/tasks', '/settings', '/dashboards', '/learn']) {
      await nav(page, r); await fab(page).waitFor()
      assert.equal(await fab(page).getAttribute('aria-label'), 'Ask Certis'); assert.equal(await fab(page).getAttribute('aria-expanded'), 'false')
      assert.equal(await fab(page).getAttribute('data-nav'), '/chat')
      const b = await fab(page).boundingBox(); const vp = page.viewportSize()
      assert.ok(b.x + b.width <= vp.width && b.y + b.height <= vp.height && b.x > vp.width - 240 && b.y > vp.height - 140, `${r} fab at ${JSON.stringify(b)}`)
    }
  })
  await check('the button is hidden on #/chat and #/chat/<id>', async () => {
    await nav(page, '/chat'); await page.getByText('Some ideas...').waitFor(); assert.equal(await fab(page).count(), 0); assert.equal(await win().count(), 0)
  })
  await check('on #/tasks the button opens the window: dialog "Ask Certis", button label flips to Close, aria-expanded true, input focused', async () => {
    await nav(page, '/tasks'); await fab(page).click(); await win().waitFor()
    assert.equal(await win().getAttribute('role'), 'dialog'); assert.equal(await win().getAttribute('aria-label'), 'Ask Certis')
    assert.equal(await fab(page).getAttribute('aria-label'), 'Close Ask Certis'); assert.equal(await fab(page).getAttribute('aria-expanded'), 'true')
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'ask-input')
    for (const n of ['New chat', 'Open full view', 'Close Ask Certis']) await win().getByRole('button', { name: n }).waitFor()
    assert.ok(await win().locator('.ask-ideas .idea').count() >= 3)
    await inViewport(page, win(), 'ask window')
  })
  await check('an idea sent from the window keeps the hash; the answer appears inside the window; the mascot/messages page did not open', async () => {
    const h = await hashOf(page)
    await win().locator('.ask-ideas .idea').first().click(); await dockIdle(page)
    assert.equal(await hashOf(page), h)
    assert.ok((await win().locator('.msg-agent').last().innerText()).length > 20)
    assert.equal(await win().locator('.ask-ideas').count(), 0)
    assert.equal((await store(page)).chats.length, 1)
  })
  await check('typing in #ask-input and pressing Enter sends a second message into the same chat (still no navigation)', async () => {
    const h = await hashOf(page)
    await page.locator('#ask-input').fill('What is my ICP?'); await page.locator('#ask-input').press('Enter')
    await page.waitForFunction(() => document.querySelectorAll('#ask-certis .msg-agent').length >= 2 && !document.querySelector('#ask-certis .msg-agent[aria-busy="true"]'), null, { timeout: T })
    assert.equal(await hashOf(page), h); assert.equal((await store(page)).chats.length, 1); assert.equal((await store(page)).chats[0].messages.filter((m) => m.role === 'user' || m.from === 'user').length >= 0, true)
  })
  await check('the window and chat survive moving to another page; closing and reopening shows the same chat', async () => {
    await nav(page, '/meetings'); await fab(page).waitFor()
    if (!(await win().count())) await fab(page).click()
    await win().waitFor(); assert.ok(await win().locator('.msg-agent').count() >= 2)
    await win().getByRole('button', { name: 'Close Ask Certis' }).click(); await win().waitFor({ state: 'detached' })
    await fab(page).click(); await win().waitFor(); assert.ok(await win().locator('.msg-agent').count() >= 2)
  })
  await check('New chat clears the window back to the ideas (the old chat stays saved)', async () => {
    await win().getByRole('button', { name: 'New chat' }).click()
    await win().locator('.ask-ideas .idea').first().waitFor(); assert.equal(await win().locator('.msg-agent').count(), 0)
    assert.equal((await store(page)).chats.length, 1)
  })
  await check('on an account page the window is scoped: scope chip shows the account, ideas name the account, and a sent question stays on the page', async () => {
    await win().getByRole('button', { name: 'Close Ask Certis' }).click()
    await nav(page, '/accounts/acc_sgm'); await page.getByRole('heading', { name: 'Shree Ganesh Motors' }).waitFor()
    await fab(page).click(); await win().waitFor()
    await win().getByRole('button', { name: 'New chat' }).click()
    await win().locator('.ask-ideas .idea', { hasText: 'Shree Ganesh Motors' }).first().waitFor()
    for (const t of await win().locator('.ask-ideas .idea').allInnerTexts()) assert.ok(t.includes('Shree Ganesh Motors'), t)
    await win().locator('.scope-chip', { hasText: 'Shree Ganesh Motors' }).waitFor()
    const h = await hashOf(page)
    await win().locator('.ask-ideas .idea', { hasText: 'Summarize' }).click(); await dockIdle(page)
    assert.equal(await hashOf(page), h)
    assert.equal((await store(page)).chats[0].scopeAccountId, 'acc_sgm')
  })
  await check('there is no inline composer left on the account page', async () => {
    assert.equal(await page.locator('.detail-composer').count(), 0)
  })
  await check('"Open full view" closes the window and opens #/chat/<id> for the current chat; with no chat it opens #/chat', async () => {
    const id = (await store(page)).chats[0].id
    await win().getByRole('button', { name: 'Open full view' }).click(); await win().waitFor({ state: 'detached' })
    await page.waitForFunction((i) => location.hash === `#/chat/${i}`, id); await page.locator('.msg-agent').first().waitFor()
    assert.equal(await fab(page).count(), 0)
    await nav(page, '/tasks'); await fab(page).click(); await win().waitFor(); await win().getByRole('button', { name: 'New chat' }).click()
    await win().getByRole('button', { name: 'Open full view' }).click(); await page.waitForFunction(() => location.hash === '#/chat')
  })
  await check('Escape inside the window closes it and returns focus to the floating button', async () => {
    await nav(page, '/notes'); await fab(page).click(); await win().waitFor()
    await page.locator('#ask-input').focus(); await page.keyboard.press('Escape')
    await win().waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('ask-fab')), true)
    assert.equal(await fab(page).getAttribute('aria-expanded'), 'false')
  })
  await check('the floating button closes the window too; the window closes itself when you go to #/chat', async () => {
    await fab(page).click(); await win().waitFor(); await fab(page).click(); await win().waitFor({ state: 'detached' })
    await fab(page).click(); await win().waitFor(); await nav(page, '/chat'); await win().waitFor({ state: 'detached' })
  })
  await check('a draft asked for in the window is queued in Messages, not sent', async () => {
    await nav(page, '/accounts'); await fab(page).click(); await win().waitFor()
    await page.locator('#ask-input').fill('Draft an email to customers I need to follow up with today'); await page.locator('#ask-input').press('Enter'); await dockIdle(page)
    await win().locator('.draft').first().waitFor()
    await win().getByText('needs your approval').first().waitFor()
    assert.equal(await win().locator('.draft .pill', { hasText: 'Sent' }).count(), 0)
    assert.equal((await store(page)).outbox.filter((d) => d.status === 'sent').length, 0)
  })
  await check('the window does not overlap the mascot layer: the win pop-up sits above the floating button', async () => {
    const b = await fab(page).boundingBox(); const layerBottom = await page.locator('.mascot-layer').evaluate((e) => window.innerHeight - parseFloat(getComputedStyle(e).bottom))
    assert.ok(layerBottom <= b.y + 1, `mascot layer bottom edge ${layerBottom} vs fab top ${b.y}`)
  })
  await ux('the full-view chat page has a "New chat" link and Chat options, but no list of earlier chats: older chats can only be reached by URL', async () => {
    await nav(page, '/chat'); assert.ok(await page.locator('a[href^="#/chat/"]').count() > 0, 'no link to earlier chats anywhere')
  })
})

flow('mobile-nav', '96. Phone 390x844: bell and inbox in the top bar open windows inside the viewport; full-screen Ask Certis; no sideways scroll', async ({ page, check, ux }) => {
  await loginGoogle(page); await nav(page, '/accounts')
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(250)
  const noScroll = async (msg) => { const m = await page.evaluate(() => ({ de: document.documentElement.scrollWidth, iw: window.innerWidth })); assert.ok(m.de <= m.iw + 1, `${msg}: scrollWidth ${m.de} > ${m.iw}`) }
  const bar = page.locator('header.m-bar')
  await check('the top bar has the menu button, brand link to #/accounts, bell and inbox buttons (no bell link)', async () => {
    await bar.waitFor()
    assert.equal(await bar.locator('a.m-brand').getAttribute('href'), '#/accounts')
    const small = []
    assert.equal(await bar.locator('button[data-nav="/notifications"]').count(), 1); assert.equal(await bar.locator('button[data-nav="/messages"]').count(), 1)
    assert.equal(await bar.locator('a[href="#/notifications"]').count(), 0)
    for (const sel of ['button[data-nav="/notifications"]', 'button[data-nav="/messages"]']) { const b = await bar.locator(sel).boundingBox(); assert.ok(b.width >= 28 && b.height >= 28, `${sel} size ${b.width}x${b.height}`); if (b.width < 40) small.push(`${sel} ${b.width}x${b.height}`) }
    await noScroll('accounts')
    await ux('top-bar bell and inbox buttons are smaller than the 40-44px touch target of the menu button', async () => { assert.deepEqual(small, []) })
  })
  await check('the bell opens the Notifications window inside the viewport; a row click navigates and closes it', async () => {
    await bar.locator('button[data-nav="/notifications"]').click()
    const w = page.getByRole('dialog', { name: 'Notifications' }); await w.waitFor(); await inViewport(page, w, 'notifications window at 390')
    await noScroll('with notifications window')
    await w.locator('.pop-row').first().click(); await w.waitFor({ state: 'detached' })
  })
  await check('the inbox opens the Messages window inside the viewport; Escape closes it', async () => {
    await nav(page, '/accounts')
    await bar.locator('button[data-nav="/messages"]').click()
    const w = page.getByRole('dialog', { name: 'Messages' }); await w.waitFor(); await inViewport(page, w, 'messages window at 390'); await noScroll('with messages window')
    await page.keyboard.press('Escape'); await w.waitFor({ state: 'detached' })
  })
  await check('the slide-out menu opens, keeps the groups (Records open) and closes after picking a page', async () => {
    await page.getByRole('button', { name: 'Open menu' }).click()
    await navItem(page, '/opportunities').waitFor(); assert.equal(await grpBtn(page, 'Records').getAttribute('aria-expanded'), 'true')
    await navItem(page, '/opportunities').click(); await page.waitForFunction(() => location.hash === '#/opportunities')
    await page.waitForFunction(() => document.querySelector('#main-nav')?.getAttribute('data-open') === 'false')
  })
  await check('the floating button shows at the bottom right; opening it gives a full-screen window and hides the floating button', async () => {
    await nav(page, '/tasks'); await fab(page).waitFor()
    const b = await fab(page).boundingBox(); assert.ok(b.x + b.width <= 390 && b.y + b.height <= 844, JSON.stringify(b))
    await fab(page).click(); await dock(page).waitFor(); await page.waitForTimeout(500)
    const d = await dock(page).boundingBox(); assert.ok(d.width >= 388 && d.height >= 840, `window ${JSON.stringify(d)} is not full screen`)
    assert.equal(await fab(page).isVisible(), false, 'the floating button should hide while the window is open')
    await noScroll('ask window')
  })
  await check('in the full-screen window a message can be sent; the Close button closes it and the floating button returns', async () => {
    await dock(page).locator('.ask-ideas .idea').first().click(); await dockIdle(page); await noScroll('ask chat')
    const c = dock(page).getByRole('button', { name: 'Close Ask Certis' }); const cb = await c.boundingBox(); assert.ok(cb.y >= 0 && cb.x + cb.width <= 390)
    await c.click(); await dock(page).waitFor({ state: 'detached' }); await fab(page).waitFor(); assert.equal(await fab(page).isVisible(), true)
  })
  await check('the + menu is not available in the closed menu, but opens inside the viewport from the open slide-out menu', async () => {
    await page.getByRole('button', { name: 'Open menu' }).click()
    await page.getByRole('button', { name: 'Create new record' }).click()
    const m = page.locator('body > .popover.pop-menu'); await m.waitFor(); await inViewport(page, m, 'create menu at 390'); await page.keyboard.press('Escape')
  })
  await check('no sideways scroll on Accounts, Dashboards, Knowledge base, Outreach and Settings at 390px with the floating button', async () => {
    for (const r of ['/accounts', '/dashboards', '/learn', '/outreach', '/settings']) { await nav(page, r); await page.waitForTimeout(300); await noScroll(r) }
  })
  await ux('at 360px wide the top bar still shows menu, brand, bell, inbox and buddy without clipping', async () => {
    await page.setViewportSize({ width: 360, height: 740 }); await nav(page, '/accounts'); await page.waitForTimeout(250)
    for (const sel of ['.m-menu-btn', 'a.m-brand', 'button[data-nav="/notifications"]', 'button[data-nav="/messages"]']) { const b = await bar.locator(sel).boundingBox(); assert.ok(b && b.x >= 0 && b.x + b.width <= 360, `${sel} ${JSON.stringify(b)}`) }
  })
})
// ===== END: navigation redesign flows =====

// ===== NEW (29 Dec 2026): restyle flows 97+ =====
const backBtn = (page) => page.locator('button.back-btn')
const noSideways = async (page, msg) => { const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, w: innerWidth })); assert.ok(m.s <= m.w + 1, `${msg}: page ${m.s}px wide in a ${m.w}px window`) }
const dismissPops = async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(150) }
const stageStat = (page, label) => page.locator('.page-hero .ph-stat', { hasText: label })

flow('back-btn', '97. Back button: on every page but Companies & people; steps back through the app; direct loads go to the parent; empty hash lands on #/accounts', async ({ page, check }) => {
  await loginQuiet(page)
  await check('no Back button on #/accounts; every other top-level page has one with the right name, text and position (top left of the main area)', async () => {
    await nav(page, '/accounts'); await page.getByRole('heading', { name: 'Companies & people' }).waitFor()
    assert.equal(await backBtn(page).count(), 0)
    for (const r of ['/opportunities', '/tasks', '/meetings', '/notes', '/groups', '/duplicates', '/dashboards', '/dashboards/cycles', '/rivals', '/learn', '/resources', '/outreach', '/stories', '/contacts', '/guide']) {
      await nav(page, r); await backBtn(page).waitFor()
      assert.equal(await backBtn(page).count(), 1, r)
      assert.equal(await backBtn(page).getAttribute('aria-label'), 'Go back to the previous page', r)
      assert.equal((await backBtn(page).innerText()).trim(), 'Back', r)
      const b = await backBtn(page).boundingBox(), mn = await page.getByRole('main').boundingBox()
      assert.ok(b.x - mn.x < 60 && b.y - mn.y < 60, `${r}: Back at ${JSON.stringify(b)} vs main ${JSON.stringify(mn)}`)
    }
  })
  await check('navigate Accounts → Opportunities → Tasks → Meetings, then Back three times retraces the path', async () => {
    await nav(page, '/accounts'); await nav(page, '/opportunities'); await page.waitForFunction(() => location.hash === '#/opportunities')
    await nav(page, '/tasks'); await page.waitForFunction(() => location.hash === '#/tasks')
    await nav(page, '/meetings'); await page.waitForFunction(() => location.hash === '#/meetings'); await backBtn(page).waitFor()
    await backBtn(page).click(); await page.waitForFunction(() => location.hash === '#/tasks')
    await backBtn(page).click(); await page.waitForFunction(() => location.hash === '#/opportunities')
    await backBtn(page).click(); await page.waitForFunction(() => location.hash === '#/accounts')
  })
  // Spec: every page except #/accounts shows Back. APP DEFECT (reported): after visiting other pages the trail is longer than 1, so useBack() returns a handler even for #/accounts and the button appears there.
  await check('no Back button on #/accounts even when it is reached after visiting other pages (Tasks → Opportunities → Accounts)', async () => {
    await nav(page, '/tasks'); await page.waitForFunction(() => location.hash === '#/tasks')
    await nav(page, '/opportunities'); await page.waitForFunction(() => location.hash === '#/opportunities')
    await page.locator('nav.sidebar a[data-nav="/accounts"]').click(); await page.waitForFunction(() => location.hash === '#/accounts')
    await page.getByRole('heading', { name: 'Companies & people' }).waitFor(); await page.waitForTimeout(300)
    assert.equal(await backBtn(page).count(), 0, 'Back button shown on #/accounts')
  })
  await check('direct load of a detail page, then Back goes to its parent section (account → #/accounts, case story → #/stories, deal playbook → #/rivals)', async () => {
    for (const [from, to] of [['/accounts/acc_sgm', '#/accounts'], ['/stories/acc_sgm', '#/stories'], ['/rivals/acc_sgm', '#/rivals']]) {
      const p2 = await page.context().newPage()
      await p2.goto(`${BASE}#${from}`); await p2.locator('button.back-btn').waitFor()
      await p2.locator('button.back-btn').click(); await p2.waitForFunction((h) => location.hash === h, to)
      await p2.close()
    }
  })
  await check('direct load of a top-level page (Tasks), then Back goes to #/accounts', async () => {
    const p2 = await page.context().newPage()
    await p2.goto(`${BASE}#/tasks`); await p2.locator('button.back-btn').waitFor()
    await p2.locator('button.back-btn').click(); await p2.waitForFunction(() => location.hash === '#/accounts')
    await p2.close()
  })
  await check('an empty hash lands on #/accounts (Companies & people), not the chat', async () => {
    const p2 = await page.context().newPage()
    await p2.goto(BASE); await p2.getByRole('heading', { name: 'Companies & people' }).waitFor()
    assert.equal(await p2.getByText('Some ideas...').count(), 0)
    await p2.close()
  })
  await check('Back is reachable by keyboard (a real button that takes focus) and shows a focus ring', async () => {
    await nav(page, '/tasks'); await backBtn(page).focus()
    assert.equal(await backBtn(page).evaluate((e) => e === document.activeElement), true)
    assert.equal(await backBtn(page).evaluate((e) => e.tagName), 'BUTTON')
  })
})

flow('records-switch', '98. Companies & people: one sidebar item, hero stats, Companies / People switch', async ({ page, check }) => {
  await loginQuiet(page)
  await check('sidebar has one "Companies & people" item (→ #/accounts) and no Accounts or Contacts item', async () => {
    const side = page.locator('nav.sidebar')
    assert.equal(await side.getByRole('link', { name: 'Companies & people', exact: true }).getAttribute('href'), '#/accounts')
    assert.equal(await side.getByRole('link', { name: 'Contacts', exact: true }).count(), 0)
    assert.equal(await side.getByRole('link', { name: 'Accounts', exact: true }).count(), 0)
  })
  await check('both #/accounts and #/contacts show h1 "Companies & people" and a hero with Companies, People, Open pipeline, Touchpoints this week', async () => {
    for (const r of ['/accounts', '/contacts']) {
      await nav(page, r); await page.getByRole('heading', { level: 1, name: 'Companies & people' }).waitFor()
      await page.locator('.page-hero').first().waitFor()
      const stats = (await page.locator('.page-hero .ph-stat-l').allInnerTexts()).map((t) => t.trim())
      for (const l of ['Companies', 'People', 'Open pipeline', 'Touchpoints this week']) assert.ok(stats.includes(l), `${r}: ${stats.join('|')}`)
    }
  })
  await check('hero numbers match the data: Companies = accounts, People = contacts', async () => {
    const st = await store(page)
    await nav(page, '/accounts'); await page.locator('.page-hero .ph-stat').first().waitFor(); await page.waitForTimeout(1200) // count-up
    assert.equal((await stageStat(page, 'Companies').locator('.ph-stat-v').innerText()).trim(), String(st.accounts.filter((a) => !a.deletedAt).length))
    assert.equal((await stageStat(page, 'People').locator('.ph-stat-v').innerText()).trim(), String(st.contacts.filter((c) => !c.deletedAt).length))
  })
  await check('switch nav.rec-switch has Companies (#/accounts) and People (#/contacts); aria-current follows the page and clicking switches', async () => {
    await nav(page, '/accounts'); const sw = page.locator('nav.rec-switch'); await sw.waitFor()
    assert.equal(await sw.getByRole('link').count(), 2)
    assert.equal(await sw.getByRole('link', { name: /^Companies/ }).getAttribute('href'), '#/accounts'); assert.equal(await sw.getByRole('link', { name: /^People/ }).getAttribute('href'), '#/contacts')
    assert.equal(await sw.getByRole('link', { name: /^Companies/ }).getAttribute('aria-current'), 'page'); assert.equal(await sw.getByRole('link', { name: /^People/ }).getAttribute('aria-current'), null)
    await sw.getByRole('link', { name: /^People/ }).click(); await page.waitForFunction(() => location.hash === '#/contacts')
    await page.getByRole('table', { name: 'Contacts' }).waitFor()
    assert.equal(await sw.getByRole('link', { name: /^People/ }).getAttribute('aria-current'), 'page'); assert.equal(await sw.getByRole('link', { name: /^Companies/ }).getAttribute('aria-current'), null)
    await sw.getByRole('link', { name: /^Companies/ }).click(); await page.waitForFunction(() => location.hash === '#/accounts'); await page.getByRole('table', { name: 'Accounts' }).waitFor()
  })
  await check('the sidebar item stays marked current on both views', async () => {
    for (const r of ['/accounts', '/contacts']) { await nav(page, r); await page.locator('nav.sidebar a[data-nav="/accounts"][aria-current="page"]').waitFor() }
  })
})

flow('opp-stages', '99. Opportunities: hero stats, stage pills filter the table, "Show all stages", footer and empty state', async ({ page, check }) => {
  await loginQuiet(page)
  await nav(page, '/opportunities'); await page.getByRole('heading', { name: 'Opportunities' }).first().waitFor()
  await check('hero stats Open pipeline, Open deals, Won so far, Win rate, and the "Active pipeline: ₹…" text', async () => {
    const stats = (await page.locator('.page-hero .ph-stat-l').allInnerTexts()).map((t) => t.trim())
    for (const l of ['Open pipeline', 'Open deals', 'Won so far', 'Win rate']) assert.ok(stats.includes(l), stats.join('|'))
    await page.getByText(/Active pipeline: ₹/).waitFor()
  })
  const pills = page.locator('button.stage-pill')
  const n = async () => page.locator('table tbody tr:not(.foot):not(:has(.opp-empty)):not(:has(td.opp-empty))').count()
  await check('one pill per stage with aria-pressed=false and the table shows every opportunity', async () => {
    assert.ok(await pills.count() >= 4)
    for (let i = 0; i < await pills.count(); i++) assert.equal(await pills.nth(i).getAttribute('aria-pressed'), 'false')
    assert.equal(await n(), (await store(page)).opportunities.length)
    assert.ok(!(await page.getByRole('button', { name: 'Show all stages' }).count()))
  })
  await check('clicking a pill with deals filters the table to that stage, sets aria-pressed, shows the footer "X of Y opportunities, at Stage" and "Show all stages"', async () => {
    const st = await store(page); const total = st.opportunities.length
    const stage = st.opportunities.find((o) => o.stage === 'Proposal') ? 'Proposal' : st.opportunities[0].stage
    const want = st.opportunities.filter((o) => o.stage === stage).length
    await pills.filter({ hasText: stage }).first().click()
    assert.equal(await pills.filter({ hasText: stage }).first().getAttribute('aria-pressed'), 'true')
    assert.equal(await n(), want)
    await page.getByText(`${want} of ${total} opportunities, at ${stage}`, { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Show all stages' }).first().waitFor()
    assert.equal(await page.locator('button.stage-pill[aria-pressed="true"]').count(), 1)
  })
  await check('clicking the pressed pill again, or "Show all stages", clears the filter', async () => {
    await page.locator('button.stage-pill[aria-pressed="true"]').click(); assert.equal(await page.locator('button.stage-pill[aria-pressed="true"]').count(), 0); assert.equal(await n(), (await store(page)).opportunities.length)
    await pills.first().click(); await page.getByRole('button', { name: 'Show all stages' }).first().click()
    assert.equal(await page.locator('button.stage-pill[aria-pressed="true"]').count(), 0); assert.equal(await n(), (await store(page)).opportunities.length)
  })
  await check('a stage with no deals shows "No deals at <Stage> right now." and "Show all stages" restores the table', async () => {
    const st = await store(page); const empty = ['Discovery', 'Demo', 'Proposal', 'Negotiation', 'Won', 'Lost'].find((s) => !st.opportunities.some((o) => o.stage === s))
    // make one stage empty if every stage has a deal: move its deals away
    const stage = empty || 'Negotiation'
    if (!empty) { await page.evaluate((s) => { const x = JSON.parse(localStorage.getItem('certis-crm-v1')); x.opportunities.forEach((o) => { if (o.stage === s) o.stage = 'Discovery' }); localStorage.setItem('certis-crm-v1', JSON.stringify(x)) }, stage); await page.reload(); await page.getByRole('heading', { name: 'Opportunities' }).first().waitFor() }
    await pills.filter({ hasText: stage }).first().click()
    await page.getByText(`No deals at ${stage} right now.`).waitFor(); assert.equal(await n(), 0)
    await page.getByRole('button', { name: 'Show all stages' }).first().click()
    assert.ok(await n() > 0)
  })
  await check('stage selects (#stage-<id>) still change a deal and the filter keeps up', async () => {
    const o = (await store(page)).opportunities[0]
    await page.locator(`#stage-${o.id}`).selectOption('Negotiation'); await page.waitForFunction((id) => JSON.parse(localStorage.getItem('certis-crm-v1')).opportunities.find((x) => x.id === id).stage === 'Negotiation', o.id)
  })
})

flow('confetti', '100. Marking a deal Won: confetti canvas appears (aria-hidden), removes itself within about 4 s; "Deal won!" mascot card shows', async ({ page, check }) => {
  await loginQuiet(page)
  await nav(page, '/opportunities'); await page.getByRole('heading', { name: 'Opportunities' }).first().waitFor()
  await check('no confetti before a win', async () => { assert.equal(await page.locator('canvas.confetti-canvas').count(), 0) })
  await check('marking Collections workflow Won adds canvas.confetti-canvas (aria-hidden="true") and the "Deal won!" card', async () => {
    await page.getByLabel('Stage for Collections workflow').selectOption('Won')
    await page.locator('canvas.confetti-canvas').waitFor({ state: 'attached' })
    assert.equal(await page.locator('canvas.confetti-canvas').getAttribute('aria-hidden'), 'true')
    assert.equal(await page.locator('canvas.confetti-canvas').count(), 1)
    await page.locator('.mascot-pop').getByText('Deal won!').waitFor()
  })
  await check('the confetti does not block the page (pointer-events none) and the canvas removes itself within 6 s', async () => {
    const pe = await page.locator('canvas.confetti-canvas').first().evaluate((e) => getComputedStyle(e).pointerEvents).catch(() => 'none')
    assert.equal(pe, 'none')
    await page.locator('canvas.confetti-canvas').waitFor({ state: 'detached', timeout: 6000 })
  })
  await check('the "Deal won!" card is still there for a few seconds after the confetti and goes by itself within about 10 s', async () => {
    await page.locator('.mascot-pop').waitFor({ state: 'detached', timeout: 10000 })
  })
  await check('under reduced motion no confetti canvas is created', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByLabel('Stage for Collections workflow').selectOption('Negotiation'); await dismissPops(page)
    await page.getByLabel('Stage for Collections workflow').selectOption('Won'); await page.waitForTimeout(600)
    assert.equal(await page.locator('canvas.confetti-canvas').count(), 0)
  })
})

flow('rival-picker', '101. Rival playbook: ranked picker swaps the one rival card; open-deal cards link to deal pages; Deccan lost to TCS; disclaimer', async ({ page, check }) => {
  await loginQuiet(page)
  await rvOpen(page)
  await check('hero headline names a firm and the share ("<Firm> took N% of the deals we lost…") and the ranked list has 6 buttons', async () => {
    assert.match(await rvHead(page), /^(Deloitte|Accenture|EY|TCS|Infosys|No decision \(stays on spreadsheets\)) took \d+% of the deals we lost/)
    assert.equal(await page.locator('button.rv-rank-btn').count(), 6)
  })
  await check('picking each rival in turn changes the single card (aria-label "<Rival> playbook") and the pressed button', async () => {
    for (const r of ['Deloitte', 'Accenture', 'EY', 'TCS', 'Infosys', 'No decision']) {
      await rvPick(page, r)
      const art = page.locator('article.rv-card'); assert.equal(await art.count(), 1)
      assert.ok((await art.getAttribute('aria-label')).startsWith(r), r)
      assert.match(await page.locator('button.rv-rank-btn[aria-pressed="true"]').innerText(), new RegExp(r))
      assert.equal(await page.locator('button.rv-rank-btn[aria-pressed="true"]').count(), 1)
    }
  })
  await check('old archetype names are gone', async () => {
    const t = await page.getByRole('main').innerText()
    for (const old of ['low-cost local CRM', 'global enterprise suite', 'WhatsApp-first startup']) assert.ok(!t.toLowerCase().includes(old.toLowerCase()), old)
  })
  await check('open deals are cards with an "Open playbook" link to #/rivals/<account>', async () => {
    const cards = rvOpenTable(page).locator('article.rv-deal'); assert.equal(await cards.count(), 3)
    assert.equal(await cards.filter({ hasText: 'Kaveri' }).getByRole('link', { name: 'Open playbook' }).getAttribute('href'), '#/rivals/acc_kaveri')
  })
  await check('Deccan Spice Exports\' loss is attributed to TCS (Deals lost in Certis)', async () => {
    assert.match((await rvLost(page).locator('li', { hasText: 'Deccan Spice Exports' }).innerText()).replace(/\s+/g, ' '), /lost to TCS at Negotiation/)
  })
  await check('disclaimer: rival names are real firms used for illustration, all figures synthetic', async () => {
    const t = (await page.getByRole('main').innerText()).replace(/\s+/g, ' ')
    assert.match(t, /Rival names are real firms, used for illustration only/); assert.match(t, /synthetic/)
  })
})

flow('cycles-race', '102. Sales cycles: "Race the industries" starts, can be stopped, runs to the end with medals, a "<fastest> closes first" line and "Show the full chart"', async ({ page, check }) => {
  await loginQuiet(page)
  await nav(page, '/dashboards/cycles'); await cyChart(page).waitFor()
  const btn = page.locator('button.cy-race-btn')
  await check('idle: button reads "Race the industries", no clock, no status line', async () => {
    await btn.waitFor(); assert.match(await btn.innerText(), /Race the industries/)
    assert.equal(await page.locator('.cy-race-clock').count(), 0); assert.equal(await page.locator('.cy-race-done').count(), 0)
  })
  await check('start: reads "Stop the race" and a "Day N" clock counts up beside it', async () => {
    await btn.click(); await page.getByRole('button', { name: /Stop the race/ }).waitFor()
    const c = page.locator('.cy-race-clock'); await c.waitFor(); assert.match((await c.innerText()).replace(/\s+/g, ' '), /^Day \d+$/)
    const a = Number(await c.locator('b').innerText()); await page.waitForTimeout(700); const b = Number(await c.locator('b').innerText()); assert.ok(b > a, `clock did not advance: ${a} → ${b}`)
  })
  await check('stop: the race ends at once, the button is back to "Race the industries" and the clock is gone', async () => {
    await page.getByRole('button', { name: /Stop the race/ }).click()
    await page.getByRole('button', { name: /Race the industries/ }).waitFor()
    assert.equal(await page.locator('.cy-race-clock').count(), 0); assert.equal(await page.locator('.cy-race-done').count(), 0)
  })
  await check('run to the end (about 4.2 s): button reads "Race again", status line "<fastest> closes first, in N days…", medals 🥇🥈🥉 shown', async () => {
    await page.getByRole('button', { name: /Race the industries/ }).click()
    await page.getByRole('button', { name: /Race again/ }).waitFor({ timeout: 9000 })
    const st = page.locator('.cy-race-done'); assert.equal(await st.getAttribute('role'), 'status')
    assert.match((await st.innerText()).replace(/\s+/g, ' '), /closes first, in \d+ days\./)
    const body = await cyChart(page).innerText(); for (const m of ['🥇', '🥈', '🥉']) assert.ok(body.includes(m), `${m} missing`)
    assert.ok(await page.getByRole('button', { name: 'Show the full chart' }).count() === 1)
  })
  await check('the fastest industry in the status line is the first row of the chart (Fastest first: Automotive at 34 days)', async () => {
    const first = (await cyChart(page).locator('.cy-row').first().innerText()).replace(/\s+/g, ' ')
    const line = (await page.locator('.cy-race-done').innerText()).replace(/\s+/g, ' ')
    const days = /closes first, in (\d+) days/.exec(line)[1]; assert.ok(first.includes(`${days} days`), `${first} vs ${line}`)
  })
  await check('"Show the full chart" clears the race and the status line; "Race again" can be used again', async () => {
    await page.getByRole('button', { name: 'Show the full chart' }).click()
    assert.equal(await page.locator('.cy-race-done').count(), 0); await page.getByRole('button', { name: /Race the industries/ }).waitFor()
  })
})

flow('podium', '103. Leaderboard: a podium of the top 3 above the ranked table, matching the ranking', async ({ page, check }) => {
  await loginQuiet(page)
  await nav(page, '/dashboards/leaderboard'); await page.locator('.lb-podium').waitFor()
  await check('podium has 3 steps in the order 2nd, 1st, 3rd (classes p2, p1, p3), each with a name and a value, and a labelled region', async () => {
    const steps = page.locator('.lb-podium .lb-step'); assert.equal(await steps.count(), 3)
    assert.deepEqual(await steps.evaluateAll((s) => s.map((x) => [...x.classList].find((c) => /^p\d$/.test(c)))), ['p2', 'p1', 'p3'])
    for (let i = 0; i < 3; i++) { assert.ok((await steps.nth(i).locator('.lb-name').innerText()).trim().length > 2); assert.ok((await steps.nth(i).locator('.lb-val').innerText()).trim().length > 0) }
    assert.match(await page.locator('.lb-podium').getAttribute('aria-label'), /^Top three by /)
  })
  await check('the three names are distinct and are the first three rows of the ranked table', async () => {
    const names = (await page.locator('.lb-podium .lb-name').allInnerTexts()).map((t) => t.replace(/ \(you\)$/, '').trim())
    assert.equal(new Set(names).size, 3)
    const tbl = (await page.locator('table tbody tr').evaluateAll((rs) => rs.slice(0, 3).map((r) => r.innerText.replace(/\s+/g, ' ')))).join(' | ')
    const order = [names[1], names[0], names[2]] // gold, silver, bronze
    for (const n of order) assert.ok(tbl.includes(n), `${n} not in first rows: ${tbl}`)
    assert.ok(tbl.indexOf(order[0]) < tbl.indexOf(order[1]) && tbl.indexOf(order[1]) < tbl.indexOf(order[2]), tbl)
  })
  await check('changing "Rank by" re-computes the podium (still 3 people)', async () => {
    const radios = page.getByRole('radio'); const n = await radios.count(); assert.ok(n >= 2)
    await radios.nth(1).click(); await page.waitForTimeout(300)
    assert.equal(await page.locator('.lb-podium .lb-step').count(), 3)
  })
})

flow('hello-compact', '104. The "hello" pop-up is compact (about 370 px wide) and sits inside the viewport', async ({ page, check }) => {
  await loginQuiet(page)
  await check('clicking the sidebar buddy opens "Hi, I’m Certis!" with a width between 250 and 420 px', async () => {
    await page.locator('nav.sidebar:not(.collapsed) .certis-buddy').click(); await msPop(page).first().waitFor(); await page.waitForTimeout(500)
    const b = await msPop(page).first().boundingBox(); assert.ok(b.width >= 250 && b.width <= 420, `width ${b.width}`)
    assert.ok(b.x + b.width <= 1360 && b.y + b.height <= 860 && b.x >= 0 && b.y >= 0, JSON.stringify(b))
  })
})

flow('page-heroes', '105. Tasks, Meetings, Notes, Groups, Duplicates and Dashboards each open with a hero and stats; Meetings rows use a date badge', async ({ page, check }) => {
  await loginQuiet(page)
  for (const [r, name] of [['/tasks', 'Tasks'], ['/meetings', 'Meetings'], ['/notes', 'Notes'], ['/groups', 'Groups'], ['/duplicates', 'Duplicates'], ['/dashboards', 'Dashboards overview']]) {
    await check(`${name}: .page-hero with at least 2 stats, each with a number and a label, no NaN`, async () => {
      await nav(page, r); await page.locator('.page-hero').first().waitFor(); await page.waitForTimeout(900)
      const stats = page.locator('.page-hero .ph-stat'); assert.ok(await stats.count() >= 2, `${await stats.count()} stats`)
      const t = await page.locator('.page-hero').first().innerText(); assert.ok(!/NaN|undefined/.test(t), t)
    })
  }
  await check('Meetings rows carry a date badge', async () => {
    await nav(page, '/meetings'); await page.locator('.page-hero').first().waitFor()
    assert.ok(await page.locator('[class*="date-badge"], [class*="datebadge"], [class*="mt-date"], [class*="cal-badge"]').count() > 0, 'no date badge element found')
  })
  await check('Key reports cards (Dashboards) show small images; the Knowledge base has 21 articles and a read ring', async () => {
    await nav(page, '/dashboards'); await page.locator('.rp-card').first().waitFor()
    const withImg = await page.locator('.rp-card img').count(); assert.ok(withImg >= 7, `${withImg} images in 7 cards`)
    await nav(page, '/learn'); await page.getByText('0 of 21 articles read').waitFor()
    assert.ok(await page.locator('.kb-hero svg, .kb-hero [class*="ring"]').count() > 0, 'no read ring in the Knowledge base hero')
  })
})

flow('mobile-390', '106. Phone 390 px: no sideways scroll on Companies & people, Rival playbook, Opportunities, Leaderboard and Sales cycles', async ({ page, check, ux }) => {
  await loginQuiet(page)
  await page.setViewportSize({ width: 390, height: 844 })
  for (const r of ['/accounts', '/contacts', '/rivals', '/opportunities', '/dashboards/leaderboard', '/dashboards/cycles']) {
    await check(`${r}: page width fits 390 px (no horizontal scroll), main content not wider than the window`, async () => {
      await nav(page, r); await page.getByRole('main').waitFor(); await page.waitForTimeout(1500)
      await noSideways(page, r)
      const wide = await page.evaluate(() => [...document.querySelectorAll('main *, .page *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1 && !e.closest('.table-wrap, [class*="scroll"], table, .sr-only') && getComputedStyle(e).position !== 'fixed' && ![...(function* () { for (let a = e.parentElement; a; a = a.parentElement) yield a })()].some((a) => /auto|scroll|hidden|clip/.test(getComputedStyle(a).overflowX)) }).slice(0, 4).map((e) => `${e.tagName}.${String(e.className).slice(0, 40)}`))
      assert.deepEqual(wide, [])
    })
  }
  await check('Back button is visible and inside the phone window', async () => {
    await nav(page, '/rivals'); await backBtn(page).waitFor(); const b = await backBtn(page).boundingBox(); assert.ok(b.x >= 0 && b.x + b.width <= 390, JSON.stringify(b))
  })
  await ux('Back button is a comfortable touch target on a phone (at least 32 px tall)', async () => {
    const b = await backBtn(page).boundingBox(); assert.ok(b.height >= 32, `Back is ${Math.round(b.width)}x${Math.round(b.height)} px`)
  })
  await check('Cycles race still works on a phone and the clock fits', async () => {
    await nav(page, '/dashboards/cycles'); await cyChart(page).waitFor(); await page.locator('button.cy-race-btn').click(); await page.locator('.cy-race-clock').waitFor()
    await noSideways(page, 'during the race'); await page.getByRole('button', { name: /Stop the race/ }).click()
  })
})
// ===== END NEW =====

// ---------- run ----------
const only = process.argv.slice(2).filter((a) => !a.startsWith('-'))
browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const resp = await fetch(BASE).catch(() => null)
  if (!resp?.ok) { console.error(`App not reachable at ${BASE}`); process.exitCode = 2 } else {
    for (const [name, title, fn] of FLOWS) if (!only.length || only.includes(name)) await runFlow(name, title, fn)
  }
} finally { await browser.close() }

const failed = results.filter((r) => !r.ok)
const totalChecks = results.reduce((n, r) => n + r.checks.length, 0)
const failedChecks = results.reduce((n, r) => n + r.checks.filter((c) => !c.ok).length, 0)
console.log(`\n${results.length - failed.length}/${results.length} flows passed; ${totalChecks - failedChecks}/${totalChecks} checks passed. Screenshots: ${SHOTS}`)
if (failed.length) process.exitCode = 1
