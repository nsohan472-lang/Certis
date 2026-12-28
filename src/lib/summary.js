// A deal's summary, built from what Certis already knows: the stage and value, the latest emails, chats, calls
// and meetings (imported Gmail, Telegram and Slack messages included), open tasks and meetings, and warning signs.
// It is free and instant. "Rewrite with Sarvam" can turn the same facts into a paragraph, if the person asks.

import { CHANNEL_LABEL, CUSTOMER_FACING, storyEventsFor } from './story.js'
import { DAY, formatINR } from './store.js'

const NEXT_BY_STAGE = {
  Discovery: 'Book a demo with the people who will use it.',
  Demo: 'Send the proposal while the demo is fresh.',
  Proposal: 'Follow up on the proposal and ask what is holding it.',
  Negotiation: 'Agree the final terms and send the contract.',
  Won: 'Check in after 30 days and plan the rollout.',
  Lost: 'Note why it was lost, and check back next quarter.',
}
const day = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

// cycle: optional { domain, median, daysOpen, status } from the Sales cycles report (cycleHint).
export function dealSummary(state, oppId, now = Date.now(), cycle = null) {
  const opp = state.opportunities.find((o) => o.id === oppId)
  if (!opp) return null
  const account = state.accounts.find((a) => a.id === opp.accountId) || null
  const contact = state.contacts.find((c) => c.id === opp.contactId) || state.contacts.find((c) => c.accountId === opp.accountId) || null
  const events = opp.accountId ? storyEventsFor(state, opp.accountId).filter((e) => e.at <= now) : []
  const touches = events.filter((e) => CUSTOMER_FACING.includes(e.channel) || e.channel === 'slack')
  const last = touches[touches.length - 1] || null
  const closed = opp.stage === 'Won' || opp.stage === 'Lost'
  const started = Math.min(...[account?.createdAt, opp.createdAt, events[0]?.at].filter(Boolean), now)
  const daysOpen = Math.max(0, Math.round((now - started) / DAY))
  const quietDays = last ? Math.floor((now - last.at) / DAY) : null

  const happened = [...events].reverse().slice(0, 4).map((e) => ({
    at: e.at, channel: e.channel, label: CHANNEL_LABEL[e.channel] || 'Note', title: e.title, direction: e.direction, from: e.from, imported: !!e.imported,
  }))
  const tasks = state.tasks.filter((t) => t.accountId === opp.accountId && !t.done).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity))
  const meetings = state.meetings.filter((m) => m.accountId === opp.accountId && m.start > now).sort((a, b) => a.start - b.start)
  const open = [
    ...meetings.slice(0, 2).map((m) => ({ kind: 'meeting', title: m.title, at: m.start })),
    ...tasks.slice(0, 3).map((t) => ({ kind: 'task', title: t.title, at: t.due, overdue: t.due != null && t.due < now })),
  ]

  const watch = []
  if (!closed && last?.direction === 'in') watch.push(`${last.from || contact?.name || 'They'} wrote last, on ${day(last.at)} (${CHANNEL_LABEL[last.channel]}). Reply soon.`)
  if (!closed && quietDays != null && quietDays >= 7) watch.push(`No contact for ${plural(quietDays, 'day')}.`)
  if (!closed && !last) watch.push('No emails, chats, calls or meetings logged yet.')
  if (!closed && cycle?.status === 'long') watch.push(`Running long: ${cycle.domain} deals usually close in about ${cycle.median} days; this one has been open ${cycle.daysOpen}.`)
  if (!closed && cycle?.status === 'stuck') watch.push(`Stuck at ${opp.stage} for longer than usual for ${cycle.domain}.`)
  const overdue = open.filter((o) => o.overdue)
  if (overdue.length) watch.push(`${plural(overdue.length, 'task')} overdue.`)

  let next
  if (!closed && last?.direction === 'in') next = `Reply to ${last.from || contact?.name || 'them'}: “${String(last.title).replace(/^["“]+|["”]+$/g, '')}”.`
  else if (meetings[0]) next = `Prepare for “${meetings[0].title}” on ${day(meetings[0].start)}.`
  else if (overdue[0]) next = `Finish the overdue task: ${overdue[0].title}.`
  else next = NEXT_BY_STAGE[opp.stage] || 'Plan the next conversation.'

  const headline = `${opp.stage} · ${formatINR(opp.value)}${contact ? ` · with ${contact.name}${contact.title ? `, ${contact.title}` : ''}` : ''}${closed ? '' : ` · open ${plural(daysOpen, 'day')}`}`
  return { opp, account, contact, headline, happened, open, watch, next, quietDays, daysOpen, lastTouch: last }
}

// The same facts as plain text, for "Rewrite with Sarvam". Only this deal's facts are sent.
export function factsText(s) {
  if (!s) return ''
  const lines = [
    `Deal: ${s.opp.name} for ${s.account?.name || 'an unknown company'}.`,
    `Status: ${s.headline}.`,
    s.happened.length ? `Latest: ${s.happened.map((h) => `${day(h.at)} ${h.label}${h.direction === 'in' ? ' from customer' : ''}: ${h.title}`).join('; ')}.` : 'No activity logged yet.',
    s.open.length ? `Open: ${s.open.map((o) => `${o.kind} "${o.title}"${o.at ? ` (${day(o.at)})` : ''}${o.overdue ? ' overdue' : ''}`).join('; ')}.` : '',
    s.watch.length ? `Watch: ${s.watch.join(' ')}` : '',
    `Suggested next step: ${s.next}`,
  ]
  return lines.filter(Boolean).join('\n').slice(0, 3000)
}
