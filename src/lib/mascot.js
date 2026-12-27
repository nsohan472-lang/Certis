// Which state changes count as a win worth a Certis celebration. Pure, so it can be tested.
const lakh = (v) => `₹${(v / 100000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} L`

export function winsBetween(prev, next) {
  if (!prev || !next || prev === next || !prev.user || !next.user) return []
  const out = []
  const before = new Map((prev.opportunities || []).map((o) => [o.id, o]))
  for (const o of next.opportunities || []) {
    const was = before.get(o.id)
    if (was && was.stage !== 'Won' && o.stage === 'Won') {
      const acc = (next.accounts || []).find((a) => a.id === o.accountId)
      out.push({ key: `won:${o.id}`, kind: 'won', title: 'Deal won!', body: `${acc ? `${acc.name}: ` : ''}${o.name}, ${lakh(o.value)}. That is a winning call.`, oppId: o.id })
    }
  }
  const seen = new Set((prev.activity || []).map((e) => e.id))
  for (const e of next.activity || []) {
    if (seen.has(e.id)) continue
    if (/passed the call readiness check/.test(e.text || '')) {
      const acc = (next.accounts || []).find((a) => a.id === e.accountId)
      out.push({ key: `ready:${e.accountId}`, kind: 'ready', title: 'Ready for the call', body: `You passed the readiness check${acc ? ` for ${acc.name}` : ''}. Go in certain.`, href: acc ? `/learn/prep/${acc.id}` : null })
    }
  }
  const projBefore = new Map((prev.projects || []).map((p) => [p.id, p]))
  for (const p of next.projects || []) {
    const was = projBefore.get(p.id)
    if (was && was.status !== 'confirmed' && p.status === 'confirmed') {
      out.push({ key: `team:${p.id}`, kind: 'team', title: 'Team confirmed', body: `${p.name} is fully staffed. Nice planning.`, href: `/resources/${p.id}` })
    }
  }
  return out
}

