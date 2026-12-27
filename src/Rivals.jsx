// Rival playbook: how rival types closed deals like ours, and what could still go wrong in each open deal.
// Rivals are archetypes, not real companies; the history is synthetic sample data.
import { useMemo, useState } from 'react'
import { dispatch, getState, go, toast, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { formatINR } from './lib/store.js'
import { DOMAINS, DOMAIN_LABEL, SIZE_BANDS } from './lib/cycles.js'
import { EDGE_CASES, RIVAL, counterDraft, dealPlaybook, liveLossRows, liveLosses, openPlaybooks, pendingCounter, rivalDeals, rivalHeadline, rivalSummary } from './lib/rivals.js'

const EDGE_TITLE = Object.fromEntries(EDGE_CASES.map((e) => [e.key, e.title]))
const pct = (x) => `${Math.round(x * 100)}%`
const day = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const bandLabel = (k) => SIZE_BANDS.find((b) => b.key === k)?.label || ''
const gapText = (g) => (g == null ? 'No rival price' : g < 0 ? `About ${-g}% cheaper` : `About ${g}% dearer`)

function DealPicker({ open, current }) {
  return (
    <select className="inline-select" aria-label="Open deal" value={current || ''} onChange={(e) => go(e.target.value ? `/rivals/${e.target.value}` : '/rivals')}>
      <option value="">All rivals</option>
      {open.map((p) => <option key={p.account.id} value={p.account.id}>{p.account.name} ({p.stage})</option>)}
    </select>
  )
}

// ---------- overview ----------
export function RivalsPage() {
  const state = useStore()
  const now = useNow()
  const [domain, setDomain] = useState('')
  const history = useMemo(() => rivalDeals(now), [now])
  const liveRows = liveLossRows(state, now)
  const rows = rivalSummary([...history, ...liveRows], domain)
  const open = useMemo(() => openPlaybooks(state, Math.max(now, Date.now())), [state, now])
  const shownOpen = domain ? open.filter((p) => p.domain === domain) : open
  const live = liveLosses(state, now)
  const liveHere = liveRows.filter((d) => !domain || d.domain === domain).length
  const max = Math.max(1, ...rows.map((r) => r.beatUs))
  const lostTotal = rows.reduce((n, r) => n + r.beatUs, 0)
  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap"><Icon name="target" /> <h1 className="title-sm">Rival playbook</h1></div>
        <span className="muted fine-inline">How rivals closed deals like yours, and what could still go wrong</span>
      </header>
      <div className="story-filters" role="search" aria-label="Filter the rival playbook">
        <DealPicker open={open} />
        <select className="inline-select" aria-label="Domain" value={domain} onChange={(e) => setDomain(e.target.value)}>
          <option value="">Every domain</option>{DOMAINS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
        </select>
      </div>
      <div className="pad cy-page">
        <section className="cy-hero">
          <h2 className="cy-title">{rivalHeadline(rows)}</h2>
          <p className="muted">Who beat us in {lostTotal} lost deals{domain ? ` in ${DOMAIN_LABEL[domain]}` : ''}{liveHere ? ` (including ${liveHere} lost in Certis)` : ''}, where in the deal they struck, and what worked when we beat them.</p>
        </section>
        <section className="panel" aria-label="Who beats us">
          <h2 className="cy-h">Who beats us, and how often</h2>
          {rows.map((r) => (
            <div key={r.key} className="rv-bar">
              <span className="rv-bar-name">{r.label}</span>
              <span className="bar-track" aria-hidden="true"><span className="bar-fill" style={{ width: `${Math.round((r.beatUs / max) * 100)}%` }} /></span>
              <span className="rv-bar-val"><strong>{pct(r.shareOfLosses)}</strong> <span className="muted">of losses · we win {pct(r.ourWinRate)} against them</span></span>
            </div>
          ))}
        </section>
        <div className="rv-cards">
          {rows.map((r) => (
            <article key={r.key} className="panel rv-card" aria-label={`${r.label} playbook`}>
              <h3 className="cy-h">{r.label}</h3>
              <div className="cy-facts rv-facts">
                <div><span className="muted">Strikes at</span><strong>{r.where}</strong></div>
                <div><span className="muted">Closes after joining</span><strong>{r.closeAfterEntry} days</strong></div>
                <div><span className="muted">Price vs ours</span><strong>{gapText(r.medianGap)}</strong></div>
              </div>
              <h4 className="h-sm">How they close</h4>
              <ol className="rv-moves">{r.how.map((m) => <li key={m.text}>{m.text}</li>)}</ol>
              <h4 className="h-sm">Signs they are in the deal</h4>
              <ul className="cy-delays">{r.signals.map((s) => <li key={s}>{s}</li>)}</ul>
              <p className="rv-counter"><strong>What worked against them:</strong> {r.counter}</p>
              {r.topDomains.length > 0 && <p className="muted fine-inline">Beat us most in {r.topDomains.map((d) => `${d.label} (${d.n})`).join(', ')}</p>}
            </article>
          ))}
        </div>
        {open.length > 0 && (
          <section className="panel" aria-label="Open deals and their likely rival">
            <h2 className="cy-h">Your open deals and their likely rival{domain ? ` in ${DOMAIN_LABEL[domain]}` : ''}</h2>
            {shownOpen.length === 0 ? (
              <p className="muted">No open deals in {DOMAIN_LABEL[domain]}. <button className="link-btn" onClick={() => setDomain('')}>Show every domain</button></p>
            ) : (
            <div className="table-wrap">
              <table className="cy-table">
                <thead><tr><th>Deal</th><th>Stage</th><th>Likely rival</th><th>Warning signs already showing</th><th /></tr></thead>
                <tbody>
                  {shownOpen.map((p) => {
                    const seen = p.edges.filter((e) => e.seen)
                    return (
                      <tr key={p.account.id}>
                        <td><a href={`#/rivals/${p.account.id}`}>{p.account.name}</a><div className="muted fine-inline">{p.domainLabel} · {formatINR(p.opp.value)}</div></td>
                        <td>{p.stage}</td>
                        <td>{p.likely ? p.likely.label : 'No pattern yet'}{p.likely && <div className="muted fine-inline">{p.lostTo[0].n} of {p.lost} similar losses</div>}</td>
                        <td>{seen.length ? seen.slice(0, 2).map((e) => e.title).join('; ') + (seen.length > 2 ? `; +${seen.length - 2} more` : '') : 'None'}</td>
                        <td><a className="btn btn-sm" href={`#/rivals/${p.account.id}`}>Open playbook</a></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            )}
          </section>
        )}
        {live.length > 0 && (
          <section className="panel" aria-label="Deals lost in Certis">
            <h2 className="cy-h">Deals lost in Certis</h2>
            <ul className="cy-delays">
              {live.map((l) => <li key={l.accountId}><a href={`#/stories/${l.accountId}`}>{l.name}</a>: {l.rival ? `lost to ${RIVAL[l.rival].phrase} at ${l.lostStage}, counted above` : 'rival not recorded, so not counted above'}. <span className="muted">{l.reason || 'No reason recorded.'}</span></li>)}
            </ul>
          </section>
        )}
        <p className="fine">Sample data: rivals are types of competitor, not real companies, and the past deals are synthetic, generated for this prototype. Drafted messages wait in Messages until you approve them.</p>
      </div>
    </div>
  )
}

// ---------- one deal ----------
export function RivalDeal({ id }) {
  const state = useStore()
  const now = useNow()
  const pb = useMemo(() => dealPlaybook(state, id, Math.max(now, Date.now())), [state, id, now])
  const open = useMemo(() => openPlaybooks(state, Math.max(now, Date.now())), [state, now])
  const [openEdge, setOpenEdge] = useState(null)
  const account = state.accounts.find((a) => a.id === id)
  const bar = (title) => (
    <header className="topbar">
      <div className="row gap"><a href="#/rivals" className="muted row gap-sm"><Icon name="target" /> Rival playbook</a> <span className="muted">/</span> <h1 className="title-sm">{title}</h1></div>
      <div className="row gap"><DealPicker open={open} current={pb?.open ? id : ''} />{account && <a className="btn btn-sm" href={`#/stories/${id}`}><Icon name="film" size={12} /> Case story</a>}</div>
    </header>
  )
  if (!pb) {
    return (
      <div className="page">
        {bar(account ? account.name : 'Deal not found')}
        <div className="center-empty">
          {account ? (
            <>
              <p>{account.name} has no deal yet. Add an opportunity to see who it is likely to compete with.</p>
              <div className="row gap"><a className="btn" href={`#/accounts/${id}`}>Open the account</a><a className="btn" href="#/rivals">Back to the rival playbook</a></div>
            </>
          ) : (
            <>
              <p>This deal was deleted or doesn't exist.</p>
              <a className="btn" href="#/rivals">Back to the rival playbook</a>
            </>
          )}
        </div>
      </div>
    )
  }
  if (!pb.open) {
    return (
      <div className="page">
        {bar(pb.account.name)}
        <div className="center-empty">
          <p>{pb.account.name}'s deal is {pb.stage.toLowerCase()}. The playbook is for open deals; its case story shows what happened.</p>
          <div className="row gap"><a className="btn" href={`#/stories/${id}`}>Open the case story</a><a className="btn" href="#/rivals">Back to the rival playbook</a></div>
        </div>
      </div>
    )
  }
  const L = pb.likely
  const steps = [...pb.replay, { now: true, day: pb.daysOpen }].sort((a, b) => a.day - b.day || (a.now ? 1 : -1))
  const isNone = L?.key === 'none'
  const review = { label: 'Review', onClick: () => go('/messages') }
  const draft = (e) => {
    const fresh = getState() // read the store directly, so a fast double click cannot queue two drafts
    if (pendingCounter(fresh, id, e.key)) { toast('This draft is already waiting in Messages', review); return }
    const d = counterDraft(fresh, pb, e)
    if (!d) return
    dispatch({ type: 'queueDrafts', drafts: [d], actor: fresh.user?.name })
    toast('Draft waiting in Messages for your approval', review)
  }
  const contact = state.contacts.find((c) => c.id === pb.opp.contactId)
  const noEmail = !contact?.email
  const seen = pb.edges.filter((e) => e.seen)
  const watching = pb.edges.filter((e) => e.watchWhy)
  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap"><a href="#/rivals" className="muted row gap-sm"><Icon name="target" /> Rival playbook</a> <span className="muted">/</span> <h1 className="title-sm">{pb.account.name}</h1></div>
        <div className="row gap"><DealPicker open={open} current={id} /><a className="btn btn-sm" href={`#/stories/${id}`}><Icon name="film" size={12} /> Case story</a></div>
      </header>
      <div className="pad cy-page">
        <section className="cy-hero">
          <h2 className="cy-title">{!L ? 'No rival pattern in similar deals yet' : isNone ? `The biggest risk is no decision: ${pb.lostTo[0].n} of ${pb.lost} similar deals we lost ended with the buyer staying on spreadsheets` : `${L.label} is the likely rival: it won ${pb.lostTo[0].n} of ${pb.lost} similar deals we lost`}</h2>
          <p className="muted">{pb.similar} similar past deals ({pb.domainLabel}{pb.basis === 'domain and size' ? `, ${bandLabel(pb.band)}` : ', every size'}): we won {pb.won} and lost {pb.lost}. This deal is on day {pb.daysOpen}, at {pb.stage}{pb.est ? `, likely to close ${day(pb.est.likely)}` : ''}.</p>
        </section>

        {L && (
          <section className="panel" aria-label="How the rival closed similar deals">
            <div className="row between wrap gap"><h2 className="cy-h">{isNone ? 'How similar deals faded away' : 'How this rival closed similar deals'}</h2><span className="muted fine-inline">Median day of each step in {pb.lostTo[0].n} similar losses, counted from first contact</span></div>
            <ol className="rv-steps" aria-label="The rival's moves in similar losses, with where this deal is now">
              {steps.map((m, i) => m.now ? (
                <li key="now" className="rv-step now"><span className="rv-day">Day {m.day}</span><span><strong>This deal is here</strong> <span className="muted">({pb.stage})</span></span></li>
              ) : (
                <li key={i} className={`rv-step ${m.day <= pb.daysOpen ? 'past' : ''}`}><span className="rv-day">Day {m.day}</span><span>{m.text}</span></li>
              ))}
            </ol>
            <p className="rv-verdict">
              {pb.doneByNow.length === 0 && `Their first move usually comes on day ${pb.replay[0]?.day}. You have ${Math.max(0, (pb.replay[0]?.day || 0) - pb.daysOpen)} days to get ahead of it.`}
              {pb.doneByNow.length > 0 && pb.doneByNow.length < pb.replay.length && `By day ${pb.daysOpen}, in similar losses they had already made ${pb.doneByNow.length} of ${pb.replay.length} moves. Next: ${pb.replay[pb.doneByNow.length].text.toLowerCase()} (around day ${pb.replay[pb.doneByNow.length].day}).`}
              {pb.doneByNow.length === pb.replay.length && `In similar losses they had closed by day ${pb.replay.at(-1).day}. This deal is on day ${pb.daysOpen}, so if they are in it, they are already pushing for a signature.`}
            </p>
            <div className="rv-two">
              <div><h3 className="h-sm">{isNone ? 'Signs the deal is fading' : 'Signs they are in this deal'}</h3><ul className="cy-delays">{L.signals.map((s) => <li key={s}>{s}</li>)}</ul></div>
              <div><h3 className="h-sm">What worked against them</h3><p className="rv-counter">{L.counter}</p><p className="muted fine-inline">{isNone ? `We still won ${pct(pb.ourWin)} of ${pb.vsThem} similar deals where the buyer wavered.` : `We won ${pct(pb.ourWin)} of ${pb.vsThem} similar deals where they competed.`}</p></div>
            </div>
          </section>
        )}

        <section className="panel" aria-label="Who won similar deals">
          <h2 className="cy-h">Who won the {pb.lost} similar deals we lost</h2>
          {pb.lostTo.map((r) => (
            <div key={r.key} className="rv-bar">
              <span className="rv-bar-name">{r.label}</span>
              <span className="bar-track" aria-hidden="true"><span className="bar-fill" style={{ width: `${pb.lost ? Math.round((r.n / pb.lost) * 100) : 0}%` }} /></span>
              <span className="rv-bar-val"><strong>{r.n}</strong> <span className="muted">deal{r.n === 1 ? '' : 's'}</span></span>
            </div>
          ))}
        </section>

        <section className="panel" aria-label="Edge cases for this deal">
          <div className="row between wrap gap"><h2 className="cy-h">What could still go wrong</h2><span className="muted fine-inline">{seen.length ? `${seen.length} warning sign${seen.length === 1 ? '' : 's'} already showing in this deal` : 'No warning signs showing yet'}{watching.length ? `, ${watching.length} to watch` : ''}</span></div>
          <ul className="rv-edges">
            {pb.edges.map((e) => (
              <li key={e.key} className={`rv-edge ${e.seen ? 'seen' : e.watchWhy ? 'watch' : ''}`}>
                <button className="moment-btn" aria-expanded={openEdge === e.key} onClick={() => setOpenEdge(openEdge === e.key ? null : e.key)}>
                  <span className={`cy-status ${e.seen ? 'long' : e.watchWhy ? 'watch' : 'unknown'}`}><Icon name={e.seen ? 'clock' : e.watchWhy ? 'eye' : 'check'} size={11} /> {e.seen ? 'Showing now' : e.watchWhy ? 'Watch' : 'Not seen'}</span>
                  <span className="grow"><span className="moment-title">{e.title}</span><span className="muted fine-inline">{e.stage} · in {e.n} of {pb.similar} similar deals; we lost {Math.round(e.lossRate * e.n)} of those</span></span>
                </button>
                {openEdge === e.key && (
                  <div className="moment-body">
                    {e.watchWhy && <p><strong>Why to watch:</strong> {e.watchWhy}. Nothing in the case story shows it yet.</p>}
                    <p><strong>Early sign:</strong> {e.signal}</p>
                    <p><strong>What to do:</strong> {e.response}</p>
                    {(() => {
                      const waiting = pendingCounter(state, id, e.key)
                      if (waiting) return <p className="rv-drafted"><Icon name="check" size={12} /> Draft waiting in Messages for your approval. <a href="#/messages" ref={(el) => { if (el && document.activeElement === document.body) el.focus() }}>Review it</a></p>
                      return (
                        <>
                          <button className="btn btn-sm" disabled={noEmail} aria-describedby={noEmail ? `noemail-${e.key}` : undefined} onClick={() => draft(e)}><Icon name="mail" size={12} /> Draft a counter-move email</button>
                          {noEmail
                            ? <span id={`noemail-${e.key}`} className="muted fine-inline"> {contact ? `Add an email address for ${contact.name} to draft this.` : 'Add a contact with an email address to this deal to draft this.'}</span>
                            : <span className="muted fine-inline"> It waits in Messages until you approve it.</span>}
                        </>
                      )
                    })()}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        {pb.examples.length > 0 && (
          <section className="panel" aria-label="Similar deals they won">
            <h2 className="cy-h">{isNone ? 'Similar deals that ended in no decision' : `Similar deals ${L.label} won`}</h2>
            <div className="table-wrap">
              <table className="cy-table">
                <thead><tr><th>Deal</th><th>Size</th><th>Lost at</th><th>Rival joined</th><th>Closed after</th><th>Their price</th><th>Also happened</th></tr></thead>
                <tbody>
                  {pb.examples.map((d, i) => (
                    <tr key={d.id}><td>Sample deal {i + 1}<div className="muted fine-inline">closed {day(d.closedAt)}</div></td><td>{formatINR(d.value)}</td><td>{d.lostStage}</td><td>Day {d.enteredDay}</td><td>{d.total} days</td><td>{gapText(d.gap)}</td><td>{d.edges.length ? d.edges.map((k) => EDGE_TITLE[k]).join('; ') : 'Nothing else recorded'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <p className="fine">Sample data: rivals are types of competitor, not real companies, and the past deals are synthetic. Warning signs are read from this deal's case story. Drafts never send on their own.</p>
      </div>
    </div>
  )
}

// One line for an open deal's case story.
export function rivalHint(state, accountId, now) {
  const pb = dealPlaybook(state, accountId, now)
  if (!pb?.open || !pb.likely) return null
  return { label: pb.likely.label, n: pb.lostTo[0].n, lost: pb.lost, seen: pb.edges.filter((e) => e.seen).length }
}
