// Turns a spoken deal ("Dealer CRM for Shree Ganesh Motors, 6 lakh, proposal stage, contact Ravi, ravi at sgm dot in")
// into Create opportunity fields. Used as a check on Sarvam's answer, and on its own when Sarvam cannot be reached.
// The result only fills the form: a person still checks it and presses Create.

import { STAGES } from './store.js'

const WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, 'twenty five': 25, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  half: 0.5, 'one and a half': 1.5, 'two and a half': 2.5,
}
const UNIT = { lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, l: 1e5, crore: 1e7, crores: 1e7, cr: 1e7, k: 1e3, thousand: 1e3, million: 1e6 }
const STAGE_WORDS = [
  [/\b(negotiat\w*)\b/i, 'Negotiation'], [/\bproposal\b/i, 'Proposal'], [/\bdemo\b/i, 'Demo'],
  [/\bdiscovery\b|\bfirst (call|meeting)\b|\bnew lead\b/i, 'Discovery'], [/\b(won|closed won|signed)\b/i, 'Won'], [/\b(lost|closed lost)\b/i, 'Lost'],
]
export const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim()

// "6 lakh", "₹4,80,000", "2.5 crore", "fifty thousand", "half a crore" → rupees.
export function parseAmount(text) {
  const t = String(text).toLowerCase().replace(/,(?=\d)/g, '')
  const unit = '(lakhs?|lacs?|crores?|cr|thousand|million|k|l)\\b'
  let m = new RegExp(`(?:₹|rs\\.?|inr)?\\s*(\\d+(?:\\.\\d+)?)\\s*${unit}`).exec(t)
  if (m) return Math.round(Number(m[1]) * UNIT[m[2]])
  const words = Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')
  m = new RegExp(`\\b(${words})(?:\\s+a)?\\s+${unit}`).exec(t)
  if (m) return Math.round(WORDS[m[1]] * UNIT[m[2]])
  m = /(?:₹|rs\.?|inr|rupees|worth|value(?: of)?|for)\s*(\d{4,})/.exec(t) || /(\d{5,})\s*(?:rupees|rs\b|inr)/.exec(t)
  if (m) return Number(m[1])
  return null
}

export function parseStage(text) {
  for (const [re, stage] of STAGE_WORDS) if (re.test(text)) return stage
  return null
}

// Email and phone, including the spoken forms "ravi at example dot in".
export function parseEmail(text) {
  const direct = EMAIL_RE.exec(text)
  if (direct) return direct[0].toLowerCase()
  const spoken = String(text).replace(/\s+(?:at the rate|at)\s+/gi, '@').replace(/\s+dot\s+/gi, '.')
  const m = EMAIL_RE.exec(spoken)
  return m ? m[0].toLowerCase() : ''
}
export function parsePhone(text) {
  const m = /(\+?\d[\d\s-]{8,}\d)/.exec(String(text).replace(EMAIL_RE, ''))
  if (!m) return ''
  const digits = m[1].replace(/\D/g, '')
  return digits.length >= 10 ? m[1].replace(/\s+/g, ' ').trim() : ''
}

// The existing company the text names, if any: the full name, or its first distinctive word ("Shree Ganesh").
export function matchAccount(text, accounts) {
  const t = ` ${norm(text)} `
  let best = null
  for (const a of accounts) {
    const n = norm(a.name)
    if (!n) continue
    if (t.includes(` ${n} `)) return a
    const first = n.split(' ').filter((w) => w.length > 3 && !['the', 'and', 'company', 'limited', 'private'].includes(w))
    const two = first.slice(0, 2).join(' ')
    if (two && first.length >= 2 && t.includes(` ${two} `)) best = best || a
    else if (first[0] && first[0].length >= 5 && t.includes(` ${first[0]} `)) best = best || a
  }
  return best
}

const cap = (s) => s.replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, '')

export function parseDeal(text, accounts = []) {
  const raw = String(text || '').trim()
  const out = { name: '', company: '', accountId: '', stage: parseStage(raw), value: parseAmount(raw), contact: { name: '', email: parseEmail(raw), phone: parsePhone(raw), title: '' } }
  const acc = matchAccount(raw, accounts)
  if (acc) { out.accountId = acc.id; out.company = acc.name }
  else {
    const m = /\b(?:for|with|at|from|company(?: is| called)?)\s+([A-Z][\w&.'-]*(?:\s+(?:&\s+)?[A-Z][\w&.'-]*){0,4})/.exec(raw)
    if (m) out.company = cap(m[1])
  }
  const c = /\bcontact(?: person)?(?: is| name is|:)?\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/.exec(raw) || /\b(?:speak(?:ing)? (?:to|with)|talk(?:ing)? to)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/.exec(raw)
  if (c) out.contact.name = cap(c[1])
  const role = /\b(?:who is|is the|as the|role(?: is)?)\s+(?:the\s+)?([a-z][a-z ]{2,30}?(?:head|manager|director|owner|officer|lead|founder|ceo|cfo|cto|coo|partner))\b/i.exec(raw)
  if (role) out.contact.title = cap(role[1]).replace(/\b\w/g, (x) => x.toUpperCase())
  const named = /\b(?:deal|opportunity)(?:\s+(?:called|named|is|for))?\s+["“']?([^,."”']{3,60})/i.exec(raw)
  if (named) out.name = cap(named[1].replace(/\s+(?:for|with|at)\s+[A-Z].*$/, ''))
  else {
    const first = raw.split(/[,.;]/)[0] || ''
    const lead = first.replace(/\s+(?:for|with|at|from)\s+[A-Z].*$/, '').replace(/^(?:create|add|new|log|make)\s+(?:an?\s+)?(?:opportunity|deal)?\s*/i, '')
    if (lead && lead.length >= 3 && !/^(?:contact|stage|value)\b/i.test(lead)) out.name = cap(lead)
  }
  if (out.name && out.company && norm(out.name) === norm(out.company)) out.name = ''
  if (out.name) out.name = out.name[0].toUpperCase() + out.name.slice(1)
  return out
}

// Merges Sarvam's answer with the local reading: Sarvam first, the local parser fills the gaps, and an exact
// company match from the local parser always wins (so the deal links to the right existing company).
export function mergeDeal(ai, local, accounts = []) {
  const a = ai || {}
  const pickStage = STAGES.includes(a.stage) ? a.stage : local.stage
  const company = a.company || local.company
  const acc = local.accountId ? accounts.find((x) => x.id === local.accountId) : matchAccount(company || '', accounts)
  const value = Number.isFinite(Number(a.value)) && Number(a.value) > 0 ? Math.round(Number(a.value)) : local.value
  const ac = a.contact || {}
  return {
    name: a.name || local.name, company: acc ? acc.name : company, accountId: acc ? acc.id : '', stage: pickStage || null, value: value || null,
    contact: { name: ac.name || local.contact.name, email: (ac.email || local.contact.email || '').toLowerCase(), phone: ac.phone || local.contact.phone, title: ac.title || local.contact.title },
  }
}
