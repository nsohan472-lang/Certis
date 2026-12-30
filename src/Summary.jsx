// A deal's summary: opened from the Summary button on a deal (table row or card), and shown at the top of the
// deal's case story. Built from Certis's own data (lib/summary.js); "Rewrite with Sarvam" is optional.
import { useEffect, useState } from 'react'
import { track } from './lib/track.js'
import { useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { Modal } from './Accounts.jsx'
import { cycleHint } from './Cycles.jsx'
import { dealSummary, factsText } from './lib/summary.js'
import { callApi } from './Voice.jsx'

const day = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const CH_ICON = { gmail: 'mail', whatsapp: 'whatsapp', telegram: 'plane', slack: 'slack', call: 'phone', meeting: 'calendar', stage: 'rings' }

export function useDealSummary(oppId) {
  const state = useStore()
  const now = useNow()
  const opp = state.opportunities.find((o) => o.id === oppId)
  let cycle = null
  try { cycle = opp?.accountId ? cycleHint(state, opp.accountId, now) : null } catch { cycle = null }
  return dealSummary(state, oppId, now, cycle)
}

export function SummaryBody({ s, compact = false }) {
  const [ai, setAi] = useState({ busy: false, text: '', error: '' })
  if (!s) return <p className="muted">This deal no longer exists.</p>
  const rewrite = async () => {
    setAi({ busy: true, text: '', error: '' })
    try { const { text } = await callApi('voice', { action: 'summary', facts: factsText(s) }); setAi({ busy: false, text, error: text ? '' : 'Sarvam returned nothing. Try again.' }) } catch (e) { setAi({ busy: false, text: '', error: e.message }) }
  }
  return (
    <div className={`sum${compact ? ' compact' : ''}`}>
      <p className="sum-head">{s.headline}</p>
      <div className="sum-grid">
        <section>
          <h3>What happened</h3>
          {s.happened.length ? (
            <ul className="sum-events">
              {s.happened.map((h, i) => (
                <li key={i}><Icon name={CH_ICON[h.channel] || 'note'} size={12} /><span><strong>{h.title}</strong><span className="muted fine-inline">{day(h.at)} · {h.label}{h.direction === 'in' ? ` · from ${h.from}` : ''}{h.imported ? ' · imported' : ''}</span></span></li>
              ))}
            </ul>
          ) : <p className="muted">Nothing logged yet.</p>}
        </section>
        <section>
          <h3>Open items</h3>
          {s.open.length ? (
            <ul className="sum-open">
              {s.open.map((o, i) => <li key={i} className={o.overdue ? 'overdue' : ''}><Icon name={o.kind === 'meeting' ? 'calendar' : 'check'} size={12} /><span>{o.title}{o.at ? <span className="muted fine-inline">{o.overdue ? 'Overdue · ' : ''}{day(o.at)}</span> : null}</span></li>)}
            </ul>
          ) : <p className="muted">No open tasks or meetings.</p>}
          {s.watch.length > 0 && (
            <>
              <h3>Watch</h3>
              <ul className="sum-watch">{s.watch.map((w) => <li key={w}><Icon name="alert" size={14} /><span className="sum-w">{w}</span></li>)}</ul>
            </>
          )}
        </section>
      </div>
      <p className="sum-next"><Icon name="arrowRight" size={13} /> <span><strong>Next step:</strong> {s.next}</span></p>
      <div className="sum-ai">
        {ai.text ? <p className="sum-ai-text"><span className="sum-ai-tag">Written by Sarvam</span> {ai.text}</p> : null}
        {ai.error && <p className="error" role="alert">{ai.error}</p>}
        <button type="button" className="btn btn-sm" onClick={rewrite} disabled={ai.busy}><Icon name="spark" size={12} /> {ai.busy ? 'Writing…' : ai.text ? 'Rewrite again' : 'Rewrite with Sarvam'}</button>
        <span className="muted fine-inline">Sends only this deal’s summary to Sarvam AI.</span>
      </div>
    </div>
  )
}

export function DealSummaryModal({ oppId, onClose }) {
  const s = useDealSummary(oppId)
  useEffect(() => { track('Deal summary opened') }, [])
  return (
    <Modal title={s ? `Summary: ${s.opp.name}` : 'Summary'} icon="doc" onClose={onClose}>
      <div className="sum-modal">
        {s?.account && <p className="muted fine sum-company"><Icon name="building" size={12} /> {s.account.name} · <a href={`#/stories/${s.account.id}`} onClick={onClose}>Open the case story</a></p>}
        <SummaryBody s={s} />
      </div>
    </Modal>
  )
}

export function SummaryButton({ oppId, className = '' }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={`btn btn-sm sum-btn ${className}`} onClick={() => setOpen(true)} aria-haspopup="dialog"><Icon name="doc" size={12} /> Summary</button>
      {open && <DealSummaryModal oppId={oppId} onClose={() => setOpen(false)} />}
    </>
  )
}
