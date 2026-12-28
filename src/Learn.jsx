import { useMemo, useState } from 'react'
import { dispatch, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { HeroArt, ReadRing } from './Flair.jsx'
import { formatINR, relTime } from './lib/store.js'
import { COLLECTIONS, PASS, STATUS_LABEL, articles, grade, learningOf, prepList, prepPlan, searchArticles } from './lib/learn.js'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const time = (ts) => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })

export function callWhen(m, now) {
  if (!m) return null
  if (m.start <= now) return 'Call in progress now'
  const d = new Date(m.start), t = new Date(now)
  const sameDay = d.toDateString() === t.toDateString()
  const tomorrow = new Date(now + 24 * 3600 * 1000).toDateString() === d.toDateString()
  if (sameDay) return `Call today at ${time(m.start)}`
  if (tomorrow) return `Call tomorrow at ${time(m.start)}`
  return `Call on ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} at ${time(m.start)}`
}

function StatusPill({ status }) {
  const icon = status === 'ready' ? 'check' : status === 'progress' ? 'clock' : 'book'
  return <span className={`kb-status ${status}`}><Icon name={icon} size={12} /> {STATUS_LABEL[status]}</span>
}

function useArticles() {
  const state = useStore()
  const now = useNow()
  // The synthetic history only changes when a deal closes, so build the library once per deal set.
  const key = state.opportunities.map((o) => `${o.id}:${o.stage}`).join('|')
  return useMemo(() => articles(state, now), [key]) // eslint-disable-line react-hooks/exhaustive-deps
}

function verdict(p) {
  if (p.status === 'ready') return `You have read everything for this deal and passed the readiness check (${p.ready.score} of ${p.ready.total}).`
  const parts = []
  if (p.left) parts.push(`read ${plural(p.left, 'article')} (about ${p.minutesLeft} minutes)`)
  if (!p.passed) parts.push(p.ready ? `pass the readiness check (last score ${p.ready.score} of ${p.ready.total})` : 'pass the readiness check')
  return `Before the call, ${parts.join(' and ')}.`
}

// ---------- #/learn ----------
export function LearnPage() {
  const state = useStore()
  const now = useNow()
  const list = useArticles()
  const L = learningOf(state)
  const plans = prepList(state, now)
  const [q, setQ] = useState('')
  const [col, setCol] = useState('all')
  const shown = searchArticles(list, q).filter((a) => col === 'all' || a.collection === col)
  const need = plans.filter((p) => p.status !== 'ready')
  const booked = plans.filter((p) => p.meeting)
  const read = list.filter((a) => L.read[a.id]).length
  const headline = !plans.length ? 'No open deals to prepare for'
    : need.length === 0 ? `You are ready for all ${plural(plans.length, 'open deal')}`
      : need.length === plans.length && plans.length > 1 ? `All ${plans.length} open deals need training before the next call`
      : `${need.length} of your ${plural(plans.length, 'open deal')} need${need.length === 1 ? 's' : ''} training before the next call`
  const order = ['all', ...COLLECTIONS.map((c) => c.key)]

  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap"><Icon name="book" /> <h1 className="title-sm">Knowledge base</h1></div>
        <span className="muted fine-inline">{read} of {list.length} articles read</span>
      </header>
      <div className="pad kb-page">
        <section className="kb-hero fl-hero" style={{ '--hc': '#0d9488' }} aria-labelledby="kb-h">
          <HeroArt art="books" />
          <h2 id="kb-h" className="kb-h">{headline}</h2>
          <ReadRing done={read} total={list.length} />
          <p className="muted">Each deal has a short training plan: the articles that matter for its stage, industry and likely rival, then a readiness check. {booked.length ? `${plural(booked.length, 'call')} ${booked.length === 1 ? 'is' : 'are'} booked.` : ''}</p>
        </section>

        <section aria-labelledby="prep-h">
          <h2 id="prep-h" className="h-sm">Prepare for your next calls</h2>
          {plans.length ? (
            <ul className="kb-preps">
              {plans.map((p) => {
                const done = p.path.filter((s) => s.done).length
                return (
                  <li key={p.account.id} className="kb-prep" aria-labelledby={`prep-${p.account.id}`}>
                    <div className="row between">
                      <h3 id={`prep-${p.account.id}`} className="kb-prep-name">{p.account.name}</h3>
                      <StatusPill status={p.status} />
                    </div>
                    <p className="muted">{p.opp.name} · {formatINR(p.opp.value)} · {p.stage}{p.next ? ` → ${p.next}` : ''}</p>
                    <p className="kb-when"><Icon name="calendar" size={12} /> {callWhen(p.meeting, now) || `No call booked. Next round: ${p.next || 'closing'}`}</p>
                    <div className="kb-progress" role="img" aria-label={`${done} of ${p.path.length} articles read`}><span style={{ width: `${(done / p.path.length) * 100}%` }} /></div>
                    <p className="muted fine-inline">{done} of {p.path.length} read{p.minutesLeft ? ` · about ${p.minutesLeft} min left` : ''}{p.ready ? ` · check ${p.ready.score}/${p.ready.total}` : ''}</p>
                    <a className={`btn btn-sm ${p.status === 'ready' ? '' : 'btn-primary'}`} href={`#/learn/prep/${p.account.id}`}>
                      {p.status === 'ready' ? 'Review the plan' : p.status === 'progress' ? 'Continue training' : 'Start training'} <span className="sr-only">for {p.account.name}</span>
                    </a>
                  </li>
                )
              })}
            </ul>
          ) : <div className="empty-block">No open deals. Won and lost deals do not need call prep.</div>}
        </section>

        <section aria-labelledby="lib-h">
          <h2 id="lib-h" className="h-sm">Library</h2>
          <div className="story-filters inline" role="search" aria-label="Filter the library">
            <div className="search kb-search">
              <Icon name="search" />
              <input aria-label="Search the knowledge base" placeholder="Search articles, such as “pilot” or “pharma”" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQ('') }} />
            </div>
            <div className="seg" role="radiogroup" aria-label="Collection" onKeyDown={(e) => {
              const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
              if (!d) return
              e.preventDefault()
              const next = order[(order.indexOf(col) + d + order.length) % order.length]
              setCol(next)
              e.currentTarget.querySelector(`[data-c="${next}"]`)?.focus()
            }}>
              {[{ key: 'all', label: 'All' }, ...COLLECTIONS].map((c) => (
                <button key={c.key} data-c={c.key} role="radio" aria-checked={col === c.key} tabIndex={col === c.key ? 0 : -1} className={col === c.key ? 'on' : ''} onClick={() => setCol(c.key)}>
                  {c.label} <span className="muted">{(c.key === 'all' ? list : list.filter((a) => a.collection === c.key)).length}</span>
                </button>
              ))}
            </div>
          </div>
          {shown.length ? COLLECTIONS.filter((c) => shown.some((a) => a.collection === c.key)).map((c) => (
            <div key={c.key} className="kb-col">
              <h3 className="kb-col-h">{c.label} <span className="muted">· {c.blurb}</span></h3>
              <ul className="kb-cards">
                {shown.filter((a) => a.collection === c.key).map((a) => (
                  <li key={a.id}>
                    <a className="kb-card" href={`#/learn/${a.id}`}>
                      <strong>{a.title}</strong>
                      <span className="muted">{a.summary}</span>
                      <span className="kb-meta">
                        <span>{a.minutes} min read</span>
                        {L.read[a.id] && <span className="kb-read"><Icon name="check" size={11} /> Read</span>}
                        {L.quiz[a.id] && <span>Quiz {L.quiz[a.id].score}/{L.quiz[a.id].total}</span>}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )) : (
            <div className="empty-block">
              <strong>No articles match “{q.trim()}”</strong>
              <span>Try another word, or <button className="link-btn" onClick={() => { setQ(''); setCol('all') }}>clear the search</button>.</span>
            </div>
          )}
        </section>
        <p className="muted fine-print">An internal playbook written for this prototype. Industry and rival figures come from the same synthetic deal history as Sales cycles and the Rival playbook.</p>
      </div>
    </div>
  )
}

// ---------- quiz (article self-check and the readiness check) ----------
function Quiz({ id, questions, onGraded, passText, failText, after, submitLabel = 'Check my answers' }) {
  const [answers, setAnswers] = useState({})
  const [result, setResult] = useState(null)
  const all = questions.every((_, i) => answers[i] != null)
  const submit = (e) => {
    e.preventDefault()
    const r = grade(questions, questions.map((_, i) => answers[i]))
    setResult(r)
    onGraded?.(r)
  }
  return (
    <form className="kb-quiz" onSubmit={submit} aria-describedby={result ? `${id}-result` : undefined}>
      {questions.map((q, i) => {
        const r = result?.results[i]
        return (
          <fieldset key={i} className={`kb-q ${r ? (r.correct ? 'right' : 'wrong') : ''}`}>
            <legend><span className="kb-qn">{i + 1}</span> {q.q}{q.fromTitle && <span className="muted kb-from"> · from “{q.fromTitle}”</span>}</legend>
            {q.options.map((o, j) => (
              <label key={o} className={`kb-opt ${r && j === q.answer ? 'is-answer' : ''} ${r && j === r.chosen && !r.correct ? 'is-wrong' : ''}`}>
                <input type="radio" name={`${id}-${i}`} checked={answers[i] === j} disabled={!!result} onChange={() => setAnswers({ ...answers, [i]: j })} /> {o}
              </label>
            ))}
            {r && <p className="kb-why"><strong>{r.correct ? 'Correct.' : 'Not quite.'}</strong> {q.why}</p>}
          </fieldset>
        )
      })}
      {result ? (
        <div id={`${id}-result`} className={`kb-result ${result.passed ? 'pass' : 'fail'}`} role="status" tabIndex={-1} ref={(el) => { if (el && !el.dataset.focused) { el.dataset.focused = '1'; el.focus() } }}>
          <strong>{result.score} of {result.total} correct.</strong> {result.passed ? passText : failText}
          <button type="button" className="btn btn-sm" onClick={() => { setResult(null); setAnswers({}) }}>Try again</button>
          {after?.(result)}
        </div>
      ) : (
        <div className="row gap">
          <button type="submit" className="btn btn-primary btn-sm" disabled={!all}>{submitLabel}</button>
          {!all && <span className="muted fine-inline">Answer all {questions.length} questions to check.</span>}
        </div>
      )}
    </form>
  )
}

// ---------- #/learn/<article>[/<account>] ----------
export function ArticlePage({ id, from }) {
  const state = useStore()
  const now = useNow()
  const list = useArticles()
  const L = learningOf(state)
  const a = list.find((x) => x.id === id)
  const plan = from ? prepPlan(state, from, now, list) : null
  if (!a) {
    return (
      <div className="page">
        <header className="topbar"><div className="row gap"><Icon name="book" /> <a className="link-btn plain" href="#/learn">Knowledge base</a></div></header>
        <div className="empty-block"><strong>This article does not exist</strong><a className="btn btn-sm" href="#/learn">Back to the knowledge base</a></div>
      </div>
    )
  }
  const col = COLLECTIONS.find((c) => c.key === a.collection)
  const idx = plan ? plan.path.findIndex((s) => s.article.id === a.id) : -1
  const nextInPlan = idx >= 0 ? plan.path.slice(idx + 1).find((s) => !s.done && !L.read[s.article.id]) || plan.path[idx + 1] : null
  const related = a.domain ? ['/dashboards/cycles', 'See it in Sales cycles'] : a.rival ? ['/rivals', 'Open the Rival playbook'] : a.id === 'edge-cases' ? ['/rivals', 'See which deals show these signs'] : null
  const isRead = !!L.read[a.id]
  return (
    <div className="page">
      <header className="topbar">
        <nav className="row gap" aria-label="Breadcrumb">
          <Icon name="book" /> <a className="link-btn plain" href="#/learn">Knowledge base</a> <span className="muted">/</span> <span className="muted">{col?.label}</span>
        </nav>
        {plan && <a className="btn btn-sm" href={`#/learn/prep/${plan.account.id}`}><Icon name="arrowRight" size={12} className="flip" /> Back to call prep for {plan.account.name}</a>}
      </header>
      <div className="pad kb-article">
        <article aria-labelledby="art-h">
          <p className="muted kb-meta">{a.minutes} min read{isRead ? ' · ' : ''}{isRead && <span className="kb-read"><Icon name="check" size={11} /> Read</span>}</p>
          <h1 id="art-h" className="kb-art-h">{a.title}</h1>
          <p className="kb-lead">{a.summary}</p>
          {plan && idx >= 0 && <p className="kb-why-box"><strong>Why this matters for {plan.account.name}:</strong> {plan.path[idx].why}</p>}
          {a.sections.map((s) => (
            <section key={s.h} className="kb-sec">
              <h2 className="kb-sec-h">{s.h}</h2>
              <ul>{s.items.map((t) => <li key={t}>{t}</li>)}</ul>
            </section>
          ))}
          {related && <p><a className="link-btn" href={`#${related[0]}`}>{related[1]} →</a></p>}
        </article>
        <section className="kb-check" aria-labelledby="chk-h">
          <h2 id="chk-h" className="kb-sec-h">Check yourself</h2>
          <p className="muted">Get every answer right and the article is marked as read.</p>
          <Quiz key={a.id} id={`q-${a.id}`} questions={a.quiz}
            onGraded={(r) => dispatch({ type: 'learnQuiz', id: a.id, score: r.score, total: r.total })}
            passText="Well done." failText="Read the explanations, then try again." />
        </section>
        <div className="row gap kb-foot">
          {isRead
            ? <span className="kb-read"><Icon name="check" size={12} /> You have read this</span>
            : <button className="btn btn-sm" onClick={() => dispatch({ type: 'learnRead', id: a.id })}>Mark as read</button>}
          {nextInPlan && <a className="btn btn-primary btn-sm" href={`#/learn/${nextInPlan.article.id}/${plan.account.id}`}>Next in your plan: {nextInPlan.article.title} <Icon name="arrowRight" size={12} /></a>}
          {plan && !nextInPlan && <a className="btn btn-primary btn-sm" href={`#/learn/prep/${plan.account.id}#check`}>Take the readiness check <Icon name="arrowRight" size={12} /></a>}
        </div>
      </div>
    </div>
  )
}

// ---------- #/learn/prep/<account> ----------
export function PrepPage({ accountId }) {
  const state = useStore()
  const now = useNow()
  const list = useArticles()
  const p = prepPlan(state, accountId, now, list)
  const account = state.accounts.find((a) => a.id === accountId)
  if (!p) {
    return (
      <div className="page">
        <header className="topbar"><div className="row gap"><Icon name="book" /> <a className="link-btn plain" href="#/learn">Knowledge base</a></div></header>
        <div className="empty-block">
          <strong>{account ? `${account.name} has no open deal to prepare for` : 'This account does not exist'}</strong>
          <span>{account ? 'Call prep is for deals in Discovery, Demo, Proposal or Negotiation.' : 'It may have been deleted.'}</span>
          <a className="btn btn-sm" href="#/learn">Back to the knowledge base</a>
        </div>
      </div>
    )
  }
  const st = p.story
  const signs = st?.signals?.slice(0, 3) || []
  const done = p.path.filter((s) => s.done).length
  return (
    <div className="page">
      <header className="topbar">
        <nav className="row gap" aria-label="Breadcrumb"><Icon name="book" /> <a className="link-btn plain" href="#/learn">Knowledge base</a> <span className="muted">/</span> <span className="muted">Call prep</span></nav>
        <div className="row gap">
          <a className="btn btn-sm" href={`#/stories/${accountId}`}><Icon name="film" size={12} /> Case story</a>
          <a className="btn btn-sm" href={`#/rivals/${accountId}`}><Icon name="target" size={12} /> Rival playbook</a>
        </div>
      </header>
      <div className="pad kb-prep-page">
        <section className={`kb-verdict ${p.status}`} aria-labelledby="v-h">
          <div className="row between">
            <h1 id="v-h" className="kb-art-h">{p.status === 'ready' ? `You are ready for the call with ${p.account.name}` : `Train before the call with ${p.account.name}`}</h1>
            <StatusPill status={p.status} />
          </div>
          <p>{verdict(p)}</p>
          <p className="muted"><Icon name="calendar" size={12} /> {callWhen(p.meeting, now) ? `${callWhen(p.meeting, now)}: ${p.meeting.title}` : `No call booked yet. The next round is ${p.next || 'closing the deal'}.`}</p>
        </section>

        <section className="panel" aria-labelledby="brief-h">
          <h2 id="brief-h" className="kb-sec-h">What has happened so far</h2>
          <dl className="kb-brief">
            <div><dt>Deal</dt><dd>{p.opp.name} · {formatINR(p.opp.value)}</dd></div>
            <div><dt>Stage</dt><dd>{p.stage}{p.next ? `, next: ${p.next}` : ''}</dd></div>
            <div><dt>Industry</dt><dd>{p.domainLabel || 'Not set'}</dd></div>
            <div><dt>Open for</dt><dd>{st ? plural(st.days, 'day') : '—'}</dd></div>
            <div><dt>Last touch</dt><dd>{st?.lastTouch ? `${relTime(st.lastTouch.at, now)}: ${st.lastTouch.title}` : 'None yet'}</dd></div>
            <div><dt>Likely rival</dt><dd>{p.likely ? p.likely.label : 'Not enough similar deals'}</dd></div>
          </dl>
          {signs.length > 0 && (
            <>
              <h3 className="h-sm">Warning signs to raise on the call</h3>
              <ul className="kb-signs">{signs.map((s) => <li key={s.text}>{s.text}</li>)}</ul>
            </>
          )}
        </section>

        <section aria-labelledby="plan-h">
          <h2 id="plan-h" className="kb-sec-h">Your training plan <span className="muted">· {done} of {p.path.length} read{p.minutesLeft ? `, about ${p.minutesLeft} minutes left` : ''}</span></h2>
          <ol className="kb-plan">
            {p.path.map((s, i) => (
              <li key={s.article.id} className={s.done ? 'done' : ''}>
                <span className="kb-plan-n" aria-hidden="true">{s.done ? <Icon name="check" size={12} /> : i + 1}</span>
                <div className="kb-plan-body">
                  <a className="kb-plan-title" href={`#/learn/${s.article.id}/${accountId}`}>{s.article.title}</a>
                  <span className="muted">{s.why}</span>
                </div>
                <span className="kb-plan-meta">{s.done ? <span className="kb-read">Read</span> : `${s.article.minutes} min`}</span>
              </li>
            ))}
          </ol>
        </section>

        <section id="check" className="kb-check" aria-labelledby="ready-h">
          <h2 id="ready-h" className="kb-sec-h">Readiness check</h2>
          <p className="muted">One question from each article in your plan. Score {Math.round(PASS * 100)}% or more to be marked ready.{p.ready ? ` Last attempt: ${p.ready.score} of ${p.ready.total}, ${relTime(p.ready.at, now)}.` : ''}</p>
          <Quiz key={`${accountId}-${p.check.length}`} id={`rc-${accountId}`} questions={p.check} submitLabel="Submit the readiness check"
            onGraded={(r) => dispatch({ type: 'learnReady', accountId, score: r.score, total: r.total })}
            passText={p.left ? `You passed. Read the ${plural(p.left, 'article')} still open to be fully ready.` : 'You are ready for the call.'}
            failText="Read the articles behind the questions you missed, then try again."
            after={(r) => {
              const missed = [...new Set(p.check.filter((_, i) => !r.results[i].correct).map((q) => q.from))]
              if (!missed.length) return null
              return (
                <div className="kb-review">
                  <span>Review:</span>
                  {missed.map((m) => { const s = p.path.find((x) => x.article.id === m); return s && <a key={m} className="link-btn" href={`#/learn/${m}/${accountId}`}>{s.article.title}</a> })}
                </div>
              )
            }} />
        </section>
      </div>
    </div>
  )
}
