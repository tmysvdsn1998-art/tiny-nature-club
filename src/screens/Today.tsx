import { useEffect, useState } from 'react'
import { Camera, Check, Coins, Flame, Footprints, MapPin, Navigation, Shuffle } from 'lucide-react'
import { Btn, CategoryIcon, Panel, PhotoFrame, Scene, ScreenHeader, SectionLabel, Sheet, StatTile, Tag } from '../components'
import { CATEGORIES, DEMO_PLACES, categoryName, seasonOf, todaysWeather } from '../data'
import { go } from '../router'
import { outfitOf, useApp, weekStats } from '../state'
import { LocationPlanner, fmtDistance } from '../LocationPlanner'
import { PixelMap } from '../PixelMap'
import type { CategoryId } from '../types'

function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms)
    return () => window.clearInterval(t)
  }, [ms])
  return now
}

export function Today() {
  const { state, actions, server } = useApp()
  const now = useNow()
  const [nearby, setNearby] = useState(false)
  const [planning, setPlanning] = useState(false)
  // Location quests need a range and a spot first, so they open the planner.
  const choose = (c: CategoryId | 'surprise') => {
    const pool = CATEGORIES.map((x) => x.id).filter((id) => id !== 'pets' || state.hasPet)
    const cat = c === 'surprise' ? pool[Math.floor(Math.random() * pool.length)] : c
    if (cat === 'location') setPlanning(true)
    else actions.startQuest(cat)
  }
  const weather = todaysWeather()
  const stats = weekStats(state)
  const quest = state.quest
  const friendsById = Object.fromEntries(state.friends.map((f) => [f.id, f]))
  const friendPosts = state.posts
    .filter((p) => friendsById[p.userId]?.status === 'approved')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 3)

  const left = quest ? Math.max(0, quest.expiresAt - now) : 0
  const h = Math.floor(left / 3_600_000)
  const m = Math.floor((left % 3_600_000) / 60_000)

  return (
    <div className="screen">
      <ScreenHeader title="Today" />
      <div className="screen-body no-pad">
        <Scene
          sky={weather.sky}
          bubbleTag="Demo weather"
          bubble={weather.text}
          season={weather.kind === 'snow' || seasonOf(now) === 'winter' ? 'winter' : seasonOf(now)}
          kind={state.companion.kind}
          outfit={outfitOf(state)}
        />
        <div className="pad stack">
          <div className="grid-3">
            <StatTile icon={<Flame size={14} className="ic-rust" />} value={stats.streak} label="day streak" />
            <StatTile icon={<Footprints size={14} className="ic-moss" />} value={stats.minutes} label="min outside" />
            <StatTile icon={<Coins size={14} className="ic-rust" />} value={state.tokens} label="tokens" />
          </div>

          <SectionLabel>Today’s quest</SectionLabel>

          {!quest || quest.status === 'closed' ? (
            <Panel className="quest-card">
              {quest?.status === 'closed' && <p className="muted small">Your last prompt closed after 24 hours. No worries — pick a new one.</p>}
              <p className="body strong">Pick a category. You’ll get one prompt, locked for 24 hours.</p>
              <div className="category-grid">
                {CATEGORIES.filter((c) => c.id !== 'pets' || state.hasPet).map((c) => (
                  <button key={c.id} className="panel category-btn" onClick={() => choose(c.id)}>
                    <CategoryIcon id={c.id} size={18} />
                    <span className="cat-name">{c.name}</span>
                    <span className="cat-blurb">{c.blurb}</span>
                  </button>
                ))}
              </div>
              <Btn variant="primary" icon={<Shuffle size={14} />} onClick={() => choose('surprise')}>
                Surprise me
              </Btn>
            </Panel>
          ) : quest.status === 'completed' ? (
            <Panel className="quest-card">
              <div className="quest-top">
                <span className="cat-line">
                  <CategoryIcon id={quest.category} /> {categoryName(quest.category)}
                </span>
                <Tag tone="yellow">
                  <Check size={10} /> Done
                </Tag>
              </div>
              <h2 className="quest-title">{quest.prompt}</h2>
              <p className="muted small">Nice work. Start another whenever you like — there’s only ever one at a time.</p>
              <Btn variant="primary" onClick={() => actions.clearQuest()}>
                Choose another prompt
              </Btn>
            </Panel>
          ) : (
            <Panel className="quest-card">
              <div className="quest-top">
                <span className="cat-line">
                  <CategoryIcon id={quest.category} /> {categoryName(quest.category)}
                </span>
                <Tag tone="yellow">Locked</Tag>
              </div>
              <h2 className="quest-title">{quest.prompt}</h2>
              {quest.destination && quest.origin && (
                <>
                  <PixelMap
                    origin={quest.origin}
                    destination={quest.destination}
                    kind={state.companion.kind}
                    outfit={outfitOf(state)}
                    live={server?.maps === 'google' && !quest.destination.demo}
                  />
                  <p className="small muted">
                    {state.companion.name} is waiting at <b>{quest.destination.name}</b> · about {quest.destination.walkMin} min walk ({fmtDistance(quest.destination.distanceM)})
                  </p>
                </>
              )}
              <hr className="rule" />
              <div className="mini-label">Journal</div>
              <p className="body">{quest.journalPrompt}</p>
              <div className="countdown">
                <span className="big-num">
                  {h}h {String(m).padStart(2, '0')}m
                </span>
                <span className="muted small">left of 24h</span>
              </div>
              {quest.destination?.demo ? (
                <p className="small muted">This is a demo spot, so there are no walking directions. Any nearby outdoor place works.</p>
              ) : quest.destination ? (
                <a className="btn btn-secondary btn-full" href={quest.destination.directionsUrl} target="_blank" rel="noreferrer">
                  <Navigation size={14} />
                  <span>Walking directions</span>
                </a>
              ) : (
                <Btn icon={<MapPin size={14} />} onClick={() => setNearby(true)}>
                  Find a nearby spot
                </Btn>
              )}
            </Panel>
          )}

          <SectionLabel>From your friends</SectionLabel>
          <div className="friend-strip">
            {friendPosts.map((p) => (
              <button key={p.id} className="strip-item" onClick={() => go(`post/${p.id}`)}>
                <PhotoFrame src={p.photo} ratio="1 / 1" />
                <span className="small">{friendsById[p.userId]?.name.split(' ')[0]}</span>
              </button>
            ))}
            <button className="panel strip-end" onClick={() => go('friends')}>
              See all
            </button>
          </div>
        </div>
      </div>

      {quest?.status === 'active' && (
        <div className="screen-footer">
          <Btn variant="primary" icon={<Camera size={16} />} onClick={() => go('reflect')}>
            Take photo
          </Btn>
        </div>
      )}

      {planning && <LocationPlanner onClose={() => setPlanning(false)} />}

      {nearby && (
        <Sheet title="Nearby spots" onClose={() => setNearby(false)}>
          <Tag>Demo places</Tag>
          <p className="muted small">Public places near you. Location is only used while the app is open, and never added to a post unless you choose.</p>
          {DEMO_PLACES.map((p) => (
            <Panel key={p.name} className="place-row">
              <MapPin size={16} />
              <span className="strong">{p.name}</span>
              <span className="muted small">{p.distance}</span>
            </Panel>
          ))}
        </Sheet>
      )}
    </div>
  )
}
