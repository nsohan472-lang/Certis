// Case story: a storyboard of one client's journey, from first contact to the current status,
// across Gmail, Slack, WhatsApp, calls, meetings, notes and deal-stage changes. It can be played
// scene by scene. Illustrations were generated with Higgsfield (public/story/).
import { useEffect, useMemo, useRef, useState } from 'react'
import { go, openPerson, toast, useNow, useStore } from './hooks.js'
import { Icon } from './icons.jsx'
import { formatINR, relTime } from './lib/store.js'
import { cycleHint } from './Cycles.jsx'
import { rivalHint } from './Rivals.jsx'
import { PlanResources } from './Resources.jsx'
import { CHANNEL_LABEL, CHAPTER_META, STAGE_PATH, STORY_CHANNELS, buildStory, matchesEvent, storyText } from './lib/story.js'

const CH_ICON = Object.fromEntries(STORY_CHANNELS.map((c) => [c.key, c.icon]))
const OUTCOME_LABEL = { open: 'In progress', won: 'Won', lost: 'Lost' }
const day = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const shortDay = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t)
const talk = (st) => st.events.filter((e) => e.channel !== 'stage').length
const cardImage = (st) => (st.outcome === 'open' ? st.chapters[st.chapters.length - 1].image : finalImage(st))
const finalImage = (st) => (st.outcome === 'won' ? CHAPTER_META.Won.image : st.outcome === 'lost' ? CHAPTER_META.Lost.image : CHAPTER_META.Open.image)

// Remember list filters while moving around the app.
const EMPTY_FILTERS = { q: '', outcome: 'all', stage: '', channel: '', owner: '', period: '' }
let rememberedFilters = EMPTY_FILTERS

function StagePath({ story, compact }) {
  const reached = new Set(story.chapters.map((c) => c.stage))
  const end = story.outcome === 'won' ? 'Won' : story.outcome === 'lost' ? 'Lost' : null
  const steps = [...STAGE_PATH, end || 'Closed']
  const current = end || story.stage
  return (
    <ol className={`stage-path ${compact ? 'compact' : ''}`} aria-label={`Deal stage: ${current}`}>
      {steps.map((s, n) => {
        const on = reached.has(s) || s === current
        return <li key={s} style={{ '--i': n }} className={`${on ? 'on' : ''} ${s === current ? 'now' : ''} ${s === 'Lost' ? 'lost' : ''}`}><span>{s}</span></li>
      })}
    </ol>
  )
}

export function OutcomePill({ outcome }) {
  return <span className={`outcome ${outcome}`}>{OUTCOME_LABEL[outcome]}</span>
}

// ---------- list ----------
export function StoriesPage() {
  const state = useStore()
  const now = useNow()
  const [f, setF] = useState(rememberedFilters)
  const set = (patch) => { const next = { ...f, ...patch }; rememberedFilters = next; setF(next) }
  const stories = useMemo(() => state.accounts.map((a) => buildStory(state, a.id, Math.max(now, Date.now()))).filter((s) => s && s.events.length), [state, now])
  const owners = [...new Set(stories.map((s) => s.account.owner))]
  const list = stories.filter((s) => {
    if (f.q && !s.account.name.toLowerCase().includes(f.q.trim().toLowerCase()) && !s.people.some((p) => p.toLowerCase().includes(f.q.trim().toLowerCase()))) return false
    if (f.outcome !== 'all' && s.outcome !== f.outcome) return false
    if (f.stage && s.stage !== f.stage) return false
    if (f.channel && !s.byChannel[f.channel]) return false
    if (f.owner && s.account.owner !== f.owner) return false
    if (f.period && s.lastAt < now - Number(f.period) * 24 * 3600 * 1000) return false
    return true
  }).sort((a, b) => b.lastAt - a.lastAt)
  const counts = { all: stories.length, open: 0, won: 0, lost: 0 }
  for (const s of stories) counts[s.outcome] += 1
  const active = JSON.stringify({ ...f, q: f.q.trim() }) !== JSON.stringify(EMPTY_FILTERS)

  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap"><Icon name="film" /> <h1 className="title-sm">Case story</h1></div>
        <span className="muted fine-inline">Every client's journey across Gmail, Slack, WhatsApp, calls and meetings</span>
      </header>
      <div className="story-filters" role="search" aria-label="Filter client stories">
        <div className="search mini wide"><Icon name="search" size={12} />
          <input aria-label="Client or person name" placeholder="Client or person name" value={f.q} onChange={(e) => set({ q: e.target.value })} />
        </div>
        <div className="seg" role="radiogroup" aria-label="Outcome" onKeyDown={(e) => {
          const order = ['all', 'open', 'won', 'lost']
          const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
          if (!d) return
          e.preventDefault()
          const next = order[(order.indexOf(f.outcome) + d + 4) % 4]
          set({ outcome: next })
          e.currentTarget.querySelector(`[data-o="${next}"]`)?.focus()
        }}>
          {['all', 'open', 'won', 'lost'].map((o) => (
            <button key={o} data-o={o} role="radio" aria-checked={f.outcome === o} tabIndex={f.outcome === o ? 0 : -1} className={f.outcome === o ? 'on' : ''} onClick={() => set({ outcome: o })}>
              {o === 'all' ? 'All' : OUTCOME_LABEL[o]} <span className="muted">{counts[o]}</span>
            </button>
          ))}
        </div>
        <select className="inline-select" aria-label="Stage" value={f.stage} onChange={(e) => set({ stage: e.target.value })}>
          <option value="">Any stage</option>{[...STAGE_PATH, 'Won', 'Lost'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="inline-select" aria-label="Channel" value={f.channel} onChange={(e) => set({ channel: e.target.value })}>
          <option value="">Any channel</option>{STORY_CHANNELS.filter((c) => c.key !== 'stage').map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <select className="inline-select" aria-label="Owner" value={f.owner} onChange={(e) => set({ owner: e.target.value })}>
          <option value="">Any owner</option>{owners.map((o) => <option key={o}>{o}</option>)}
        </select>
        <select className="inline-select" aria-label="Last activity" value={f.period} onChange={(e) => set({ period: e.target.value })}>
          <option value="">Any time</option><option value="30">Active in last 30 days</option><option value="90">Last 90 days</option><option value="180">Last 180 days</option>
        </select>
        {active && <button className="btn btn-ghost btn-sm" onClick={() => set(EMPTY_FILTERS)}>Clear filters</button>}
      </div>
      <div className="pad story-grid-wrap">
        <section className="story-list-hero" aria-label="Summary">
          <img src={CHAPTER_META.Open.image} alt="" aria-hidden="true" className="slh-art" />
          <div className="slh-text">
            <p className="slh-kicker">Case stories</p>
            <p className="slh-title">Every client’s journey, told scene by scene</p>
            <div className="slh-counts">
              <span className="slh-count open"><strong>{counts.open}</strong> in progress</span>
              <span className="slh-count won"><strong>{counts.won}</strong> won</span>
              <span className="slh-count lost"><strong>{counts.lost}</strong> lost</span>
            </div>
          </div>
        </section>
        {list.length ? (
          <div className="story-grid">
            {list.map((s, n) => (
              <article key={s.account.id} className={`story-card ${s.outcome}`} style={{ '--i': n }} aria-label={`${s.account.name} story`}>
                <button className="story-card-img" onClick={() => go(`/stories/${s.account.id}`)} aria-label={`Open ${s.account.name} story`}>
                  <img src={cardImage(s)} alt="" loading="lazy" />
                  <span className="story-card-shade" aria-hidden="true" />
                  <OutcomePill outcome={s.outcome} />
                  <span className="story-card-result" aria-hidden="true">{s.opp ? <strong>{formatINR(s.opp.value)}</strong> : null}<span>{plural(s.days, 'day')}</span></span>
                  <span className="story-card-play" aria-hidden="true"><Icon name="play" size={12} /></span>
                </button>
                <div className="story-card-body">
                  <h2><a href={`#/stories/${s.account.id}`}>{s.account.name}</a></h2>
                  <p className="story-card-head">{s.headline}</p>
                  <StagePath story={s} compact />
                  <p className="muted fine-inline">{s.opp ? `${formatINR(s.opp.value)} · ` : ''}{plural(s.days, 'day')} · {plural(talk(s), 'moment')} · {plural(s.signals.filter((x) => x.kind === 'risk').length, 'warning sign')}</p>
                  <div className="row gap-sm wrap story-chans">
                    {STORY_CHANNELS.filter((c) => c.key !== 'stage' && s.byChannel[c.key]).map((c) => (
                      <span key={c.key} className={`chan-chip ch-${c.key}`} title={c.label}><Icon name={c.icon} size={11} /> {s.byChannel[c.key]}</span>
                    ))}
                  </div>
                  <div className="row gap">
                    <a className="btn btn-sm" href={`#/stories/${s.account.id}`}>Open story</a>
                    <a className="btn btn-sm btn-primary" href={`#/stories/${s.account.id}/play`}><Icon name="play" size={11} /> Run the story</a>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-block"><Icon name="film" size={24} /><strong>No client stories match these filters</strong><button className="btn btn-sm" onClick={() => set(EMPTY_FILTERS)}>Clear filters</button></div>
        )}
        <p className="fine">Sample clients and messages are synthetic. Gmail, Slack and WhatsApp history is simulated as if synced; anything you do in Certis (approved messages, calls, meetings, notes, stage changes) joins the story live.</p>
      </div>
    </div>
  )
}

// ---------- storyboard ----------
export function StoryBoard({ id, autoplay }) {
  const state = useStore()
  const now = useNow()
  const story = useMemo(() => buildStory(state, id, Math.max(now, Date.now())), [state, id, now])
  const [channels, setChannels] = useState([])
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)
  const [player, setPlayer] = useState(autoplay ? 0 : null)
  // A /play URL always opens the player, even if it comes back before the route has re-rendered.
  useEffect(() => {
    const onHash = () => { if (window.location.hash === `#/stories/${id}/play`) setPlayer((p) => p ?? 0) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [id])
  if (!story) return <div className="center-empty"><p>This client was deleted or doesn't exist.</p><a className="btn" href="#/stories">Back to Case story</a></div>
  const filters = { channels, q: q.trim() }
  const shown = (c) => c.events.filter((e) => e.channel !== 'stage' && matchesEvent(e, filters))
  const total = story.events.filter((e) => e.channel !== 'stage' && matchesEvent(e, filters)).length
  const toggle = (k) => setChannels(channels.includes(k) ? channels.filter((x) => x !== k) : [...channels, k])
  const signalFor = (e) => story.signals.find((s) => s.eventId === e.id)
  const copy = async () => {
    try { await navigator.clipboard.writeText(storyText(story)) } catch { /* blocked */ }
    toast('Story copied as text')
  }
  const risks = story.signals.filter((s) => s.kind === 'risk')
  const helps = story.signals.filter((s) => s.kind === 'positive')
  const nextMeeting = story.upcoming.find((e) => e.channel === 'meeting')

  return (
    <div className="page story-page">
      <header className="topbar">
        <div className="row gap"><a href="#/stories" className="muted row gap-sm"><Icon name="film" /> Case story</a> <span className="muted">/</span> <h1 className="title-sm">{story.account.name}</h1></div>
        <div className="row gap">
          <button className="btn btn-sm" onClick={copy}><Icon name="doc" size={12} /> Copy story</button>
          <a className="btn btn-sm" href={`#/accounts/${id}`}><Icon name="building" size={12} /> Account</a>
          <button className="btn btn-sm btn-primary" onClick={() => setPlayer(0)}><Icon name="play" size={11} /> Run the story</button>
        </div>
      </header>
      <div className="story-scroll">
        <section className={`story-hero ${story.outcome}`}>
          <img className="story-hero-img" src={finalImage(story)} alt="" />
          <span className="story-hero-shade" aria-hidden="true" />
          <div className="story-hero-text">
            <OutcomePill outcome={story.outcome} />
            <h2 className="story-title">{story.headline}</h2>
            <p className="muted">{story.opp ? `${story.opp.name} · ${formatINR(story.opp.value)} · ` : ''}owner {story.account.owner} · {day(story.first)} to {story.outcome === 'open' ? 'today' : day(story.lastAt)}</p>
            <div className="story-figs">
              <div style={{ '--i': 0 }}><strong>{story.days}</strong><span>days</span></div>
              <div style={{ '--i': 1 }}><strong>{talk(story)}</strong><span>moments</span></div>
              <div style={{ '--i': 2 }}><strong>{story.people.length}</strong><span>people</span></div>
              <div style={{ '--i': 3 }} className={risks.length ? 'warn' : ''}><strong>{risks.length}</strong><span>warning signs</span></div>
            </div>
            <StagePath story={story} />
          </div>
        </section>

        <div className="story-filters inline" aria-label="Filter this story">
          {STORY_CHANNELS.filter((c) => c.key !== 'stage').map((c) => (
            <button key={c.key} className={`chan-toggle ch-${c.key} ${channels.includes(c.key) ? 'on' : ''}`} aria-pressed={channels.includes(c.key)} disabled={!story.byChannel[c.key]} onClick={() => toggle(c.key)}>
              <Icon name={c.icon} size={12} /> {c.label} <span className="muted">{story.byChannel[c.key]}</span>
            </button>
          ))}
          <div className="search mini"><Icon name="search" size={12} /><input aria-label="Search this story" placeholder="Search this story…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {(channels.length > 0 || q.trim()) && <button className="btn btn-ghost btn-sm" onClick={() => { setChannels([]); setQ('') }}>Show everything</button>}
          <span className="muted fine-inline">{total} moment{total === 1 ? '' : 's'} shown</span>
        </div>

        <ol className="frames" aria-label="Storyboard">
          {story.chapters.map((c, ci) => {
            const evs = shown(c)
            return (
              <li key={ci} className={`frame stage-${c.stage.toLowerCase()}`} style={{ '--i': ci }}>
                <span className="frame-node" aria-hidden="true">{c.index}</span>
                <button className="frame-img" onClick={() => setPlayer(ci)} aria-label={`Play from scene ${c.index}: ${c.title}`}>
                  <img src={c.image} alt="" loading="lazy" />
                  <span className="frame-play"><Icon name="play" size={12} /></span>
                </button>
                <div className="frame-head">
                  <span className="scene">Scene {c.index}</span>
                  <h3>{c.title}</h3>
                  <span className="muted fine-inline">{shortDay(c.start)}{c.end > c.start + 86400000 ? ` to ${shortDay(c.end)}` : ''}</span>
                </div>
                <p className="frame-caption">{c.caption}</p>
                <ul className="moments">
                  {evs.length ? evs.map((e) => {
                    const sig = signalFor(e)
                    const isOpen = open === e.id
                    return (
                      <li key={e.id} className={`moment ${sig ? `sig-${sig.kind}` : ''}`}>
                        <button className="moment-btn" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : e.id)}>
                          <span className={`chan-dot ch-${e.channel}`}><Icon name={CH_ICON[e.channel] || 'chat'} size={11} /></span>
                          <span className="grow">
                            <span className="moment-title">{cap(e.title)}</span>
                            <span className="muted fine-inline">{shortDay(e.at)} · {CHANNEL_LABEL[e.channel]}{e.thread ? ` ${e.thread}` : ''}{e.direction === 'in' ? ` · from ${e.from}` : e.from ? ` · ${e.from}` : ''}</span>
                          </span>
                          {sig && <span className={`sig-tag ${sig.kind}`}>{sig.kind === 'risk' ? 'Warning' : 'Helped'}</span>}
                        </button>
                        {isOpen && (
                          <div className="moment-body">
                            {e.to && <div className="muted fine-inline">{e.direction === 'internal' ? 'Internal' : `To ${e.to}`}</div>}
                            {e.body && <p>{e.body}</p>}
                            {sig && <p className={`sig-note ${sig.kind}`}>{sig.text}</p>}
                          </div>
                        )}
                      </li>
                    )
                  }) : <li className="muted fine-inline">{c.events.some((e) => e.channel !== 'stage') ? 'No moments match the filters in this scene' : 'No conversations recorded yet'}</li>}
                </ul>
              </li>
            )
          })}
        </ol>

        <section className={`ending ${story.outcome}`} aria-label={story.outcome === 'lost' ? 'Why we lost' : story.outcome === 'won' ? 'What made it work' : 'Where things stand'}>
          <div className="ending-art" aria-hidden="true">
            <img src={finalImage(story)} alt="" loading="lazy" />
            {story.outcome === 'won' && <span className="confetti">{Array.from({ length: 14 }, (_, k) => <i key={k} style={{ '--k': k }} />)}</span>}
          </div>
          {story.outcome === 'lost' && (
            <>
              <h2>Why we lost</h2>
              <p className="ending-lead">{story.opp?.lostReason || 'No reason recorded.'}</p>
              <h3 className="h-sm">Warning signs, in order</h3>
              <ol className="signs">{risks.map((s, i) => <li key={i}><span className="muted">{shortDay(s.at)}</span> {s.text}</li>)}</ol>
              {helps.length > 0 && <><h3 className="h-sm">What was going well</h3><ul className="signs good">{helps.map((s, i) => <li key={i}><span className="muted">{shortDay(s.at)}</span> {s.text}</li>)}</ul></>}
            </>
          )}
          {story.outcome === 'won' && (
            <>
              <h2>What made it work</h2>
              <p className="ending-lead">{story.opp?.wonReason || 'No reason recorded.'}</p>
              <ul className="signs good">{helps.map((s, i) => <li key={i}><span className="muted">{shortDay(s.at)}</span> {s.text}</li>)}</ul>
              {risks.length > 0 && <><h3 className="h-sm">Watch-outs along the way</h3><ul className="signs">{risks.map((s, i) => <li key={i}><span className="muted">{shortDay(s.at)}</span> {s.text}</li>)}</ul></>}
              <p className="cy-hint">Next: staff the delivery. <PlanResources opp={story.opp} className="link-btn" /></p>
            </>
          )}
          {story.outcome === 'open' && (
            <>
              <h2>Where things stand</h2>
              <div className="stand-grid">
                <div><span className="muted">Stage</span><strong>{story.stage}</strong></div>
                <div><span className="muted">Last touch</span><strong>{story.lastTouch ? relTime(story.lastTouch.at, now) : 'None'}</strong>{story.lastTouch && <span className="muted fine-inline">{CHANNEL_LABEL[story.lastTouch.channel]}: {story.lastTouch.title}</span>}</div>
                <div><span className="muted">Next meeting</span><strong>{nextMeeting ? relTime(nextMeeting.at, now) : 'None booked'}</strong>{nextMeeting && <span className="muted fine-inline">{nextMeeting.title}</span>}</div>
                <div><span className="muted">Open tasks</span><strong>{story.openTasks.length}</strong>{story.openTasks[0] && <span className="muted fine-inline">{story.openTasks[0].title}</span>}</div>
              </div>
              {(() => {
                const h = cycleHint(state, id, Math.max(now, Date.now()))
                return h ? (
                  <p className="cy-hint">
                    <Icon name="clock" size={12} /> {h.domain} deals take about <strong>{h.median} days</strong> to close. This one is on day {h.daysOpen}; likely close {day(h.likely)}.{' '}
                    <a href="#/dashboards/cycles">See sales cycles</a>
                  </p>
                ) : null
              })()}
              {(() => {
                const r = rivalHint(state, id, Math.max(now, Date.now()))
                return r ? (
                  <p className="cy-hint">
                    <Icon name="target" size={12} /> Likely rival: <strong>{r.label}</strong>, which won {r.n} of {r.lost} similar deals we lost.{r.seen ? ` ${r.seen} warning sign${r.seen === 1 ? '' : 's'} already showing.` : ''}{' '}
                    <a href={`#/rivals/${id}`}>Open the rival playbook</a>
                  </p>
                ) : null
              })()}
              {risks.length > 0 && <><h3 className="h-sm">Watch out</h3><ul className="signs">{risks.map((s, i) => <li key={i}><span className="muted">{shortDay(s.at)}</span> {s.text}</li>)}</ul></>}
              {story.opp?.contactId && <button className="btn btn-sm stand-btn" onClick={() => openPerson(story.opp.contactId)}><Icon name="person" size={12} /> Open {state.contacts.find((c) => c.id === story.opp.contactId)?.name || 'main contact'}</button>}
            </>
          )}
        </section>
        <p className="fine pad-x">Gmail, Slack and WhatsApp history is simulated for this prototype; Certis activity joins live. Sample data is synthetic.</p>
      </div>
      {player !== null && <StoryPlayer story={story} filters={filters} startChapter={player} onClose={() => { setPlayer(null); if (autoplay) go(`/stories/${id}`) }} />}
    </div>
  )
}

// ---------- player ----------
function StoryPlayer({ story, filters, startChapter, onClose }) {
  // A flat list of steps: a title card for each scene, then each of its moments, then the ending.
  const steps = useMemo(() => {
    const out = []
    story.chapters.forEach((c, ci) => {
      out.push({ type: 'scene', ci })
      for (const e of c.events) if (e.channel !== 'stage' && matchesEvent(e, filters)) out.push({ type: 'moment', ci, e })
    })
    out.push({ type: 'end', ci: story.chapters.length })
    return out
  }, [story, filters])
  const [i, setI] = useState(() => Math.max(0, steps.findIndex((s) => s.ci === startChapter)))
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(1)
  const ref = useRef(null)
  const step = steps[i]
  const last = i === steps.length - 1
  useEffect(() => {
    if (!playing || last) return undefined
    const t = setTimeout(() => setI((x) => Math.min(steps.length - 1, x + 1)), (step.type === 'scene' ? 2000 : 2800) / speed)
    return () => clearTimeout(t)
  }, [i, playing, speed, last, step.type, steps.length])
  useEffect(() => { if (last) setPlaying(false) }, [last])
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const before = document.activeElement
    ref.current?.focus()
    const key = (e) => {
      if (e.key === 'Escape') closeRef.current()
      else if (e.key === 'ArrowRight') { setPlaying(false); setI((x) => Math.min(steps.length - 1, x + 1)) }
      else if (e.key === 'ArrowLeft') { setPlaying(false); setI((x) => Math.max(0, x - 1)) }
      else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); setPlaying((p) => !p) }
      else if (e.key === 'Tab' && ref.current) {
        const els = [...ref.current.querySelectorAll('button:not([disabled])')]
        if (!els.length) return
        const first = els[0], lastEl = els[els.length - 1]
        if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); lastEl.focus() }
        else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus() }
        else if (!ref.current.contains(document.activeElement)) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('keydown', key); if (before instanceof HTMLElement) before.focus() }
  }, [steps.length])

  const chapter = story.chapters[Math.min(step.ci, story.chapters.length - 1)]
  const sceneMoments = steps.filter((s) => s.type === 'moment' && s.ci === step.ci)
  const shownUpTo = steps.slice(0, i + 1).filter((s) => s.type === 'moment' && s.ci === step.ci).length
  const image = step.type === 'end' ? finalImage(story) : chapter.image
  const sig = step.type === 'moment' ? story.signals.find((s) => s.eventId === step.e.id) : null
  const jump = (ci) => { setPlaying(false); setI(steps.findIndex((s) => s.ci === ci)) }

  return (
    <div className="player" role="dialog" aria-modal="true" aria-label={`Story player: ${story.account.name}`} ref={ref} tabIndex={-1}>
      <div className="player-top">
        <strong>{story.account.name}</strong> <OutcomePill outcome={story.outcome} />
        <div className="player-progress" role="tablist" aria-label="Scenes">
          {story.chapters.map((c, ci) => (
            <button key={ci} role="tab" aria-selected={step.ci === ci} className={`seg-bar ${step.ci > ci ? 'done' : ''} ${step.ci === ci ? 'now' : ''}`} onClick={() => jump(ci)} aria-label={`Scene ${c.index}: ${c.title}`}><span>{c.title}</span></button>
          ))}
          <button role="tab" aria-selected={step.type === 'end'} className={`seg-bar ${step.type === 'end' ? 'now' : ''}`} onClick={() => jump(story.chapters.length)} aria-label="Ending"><span>{story.outcome === 'open' ? 'Now' : 'Ending'}</span></button>
        </div>
        <button className="icon-btn" aria-label="Close story player" onClick={onClose}><Icon name="x" /></button>
      </div>
      <img className="player-backdrop" src={image} alt="" aria-hidden="true" key={`bg-${image}`} />
      <div className="player-stage">
        <div className="player-visual">
          <img src={image} alt="" key={image} />
          <div className="player-scene" key={step.type === 'end' ? 't-end' : `t-${step.ci}`}>
            {step.type === 'end'
              ? <><span className="scene">The ending</span><h2>{story.headline}</h2></>
              : <><span className="scene">Scene {chapter.index} of {story.chapters.length}</span><h2>{chapter.title}</h2><span className="muted">{day(chapter.start)}</span></>}
          </div>
        </div>
        <div className="player-feed" aria-live="polite">
          {step.type === 'end' ? (
            <div className="player-end">
              <p className="ending-lead">{story.outcome === 'lost' ? story.opp?.lostReason : story.outcome === 'won' ? story.opp?.wonReason : `Currently at ${story.stage}.`}</p>
              <ol className="signs">{story.signals.map((s, n) => <li key={n} className={s.kind === 'positive' ? 'good' : ''}><span className="muted">{shortDay(s.at)}</span> {s.text}</li>)}</ol>
              <div className="row gap"><button className="btn" onClick={() => { setI(0); setPlaying(true) }}><Icon name="history" size={12} /> Play again</button><button className="btn btn-primary" onClick={onClose}>Back to storyboard</button></div>
            </div>
          ) : (
            <>
              <p className="frame-caption">{chapter.caption}</p>
              {sceneMoments.length === 0 && <p className="muted">No moments in this scene match your filters.</p>}
              <ul className="moments">
                {sceneMoments.slice(0, shownUpTo).map((s) => (
                  <li key={s.e.id} className={`moment player-moment ${step.e?.id === s.e.id ? 'current' : ''}`}>
                    <span className={`chan-dot ch-${s.e.channel}`}><Icon name={CH_ICON[s.e.channel]} size={11} /></span>
                    <span className="grow">
                      <span className="moment-title">{cap(s.e.title)}</span>
                      <span className="muted fine-inline">{shortDay(s.e.at)} · {CHANNEL_LABEL[s.e.channel]}{s.e.thread ? ` ${s.e.thread}` : ''} · {s.e.from}</span>
                      {step.e?.id === s.e.id && s.e.body && <span className="player-body">{s.e.body}</span>}
                      {step.e?.id === s.e.id && sig && <span className={`sig-note ${sig.kind}`}>{sig.kind === 'risk' ? 'Warning sign: ' : 'Helped: '}{sig.text}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      <div className="player-controls">
        <button className="icon-btn big" aria-label="Previous" disabled={i === 0} onClick={() => { setPlaying(false); setI((x) => Math.max(0, x - 1)) }}><Icon name="prev" /></button>
        <button className="play-btn" aria-label={playing ? 'Pause' : 'Play'} onClick={() => { if (last) setI(0); setPlaying((p) => !p || last) }}><Icon name={playing ? 'pause' : 'play'} /></button>
        <button className="icon-btn big" aria-label="Next" disabled={last} onClick={() => { setPlaying(false); setI((x) => Math.min(steps.length - 1, x + 1)) }}><Icon name="next" /></button>
        <button className="btn btn-sm" aria-label={`Speed ${speed}x`} onClick={() => setSpeed(speed === 1 ? 2 : 1)}>{speed}×</button>
        <span className="muted fine-inline">Step {i + 1} of {steps.length} · ← → to step, space to pause</span>
      </div>
    </div>
  )
}
