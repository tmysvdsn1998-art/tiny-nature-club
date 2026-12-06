import { useState } from 'react'
import { Camera, Flame, Footprints, NotebookPen, Pencil } from 'lucide-react'
import { Panel, PhotoFrame, PhotoImg, ScreenHeader, SectionLabel, StatTile, Tabs, Tag, longDate, shortDate } from '../components'
import { categoryName, seasonOf } from '../data'
import { go } from '../router'
import { PixelTree } from '../sprites'
import { myPosts, useApp, weekStats } from '../state'
import type { Season } from '../types'

type Tab = 'notebook' | 'trees' | 'gratitude'

export function Journal() {
  const { state } = useApp()
  const [tab, setTab] = useState<Tab>('notebook')
  const stats = weekStats(state)
  const mine = myPosts(state)

  return (
    <div className="screen">
      <ScreenHeader title="Journal" />
      <div className="screen-body stack">
        <SectionLabel>This week</SectionLabel>
        <div className="grid-2">
          <StatTile icon={<Flame size={14} className="ic-rust" />} value={stats.streak} label="day streak" />
          <StatTile icon={<Footprints size={14} className="ic-moss" />} value={stats.minutes} label="minutes outside" />
          <StatTile icon={<Camera size={14} className="ic-blue" />} value={stats.quests} label="quests done" />
          <StatTile icon={<NotebookPen size={14} className="ic-pink" />} value={stats.journal} label="journal entries" />
        </div>

        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'notebook', label: 'Notebook' },
            { id: 'trees', label: 'Trees' },
            { id: 'gratitude', label: 'Gratitude' },
          ]}
        />

        {tab === 'notebook' && (
          <Panel className="notebook">
            {mine.length === 0 && <p className="small muted">Your moments will collect here after your first quest.</p>}
            {mine.map((p) => (
              <button key={p.id} className="note-row" onClick={() => go(`post/${p.id}`)}>
                <div className="note-thumb">
                  <PhotoFrame src={p.photo} ratio="1 / 1" />
                </div>
                <div className="note-text">
                  <div className="date-stamp">{shortDate(p.createdAt)}</div>
                  <div className="tiny muted">{categoryName(p.category)}</div>
                  <div className="strong">{p.questPrompt}</div>
                  {p.journal && <div className="small">{p.journal}</div>}
                  {p.minutes && <div className="tiny muted">{p.minutes} min outside</div>}
                </div>
              </button>
            ))}
          </Panel>
        )}

        {tab === 'trees' && (
          <div className="stack">
            {state.trees.length === 0 && (
              <Panel tone="grey">
                <p className="small">No tree memories yet. On a Nature quest, tag a photo as a tree you want to revisit — later photos of it line up here across the seasons.</p>
              </Panel>
            )}
            {state.trees.map((t) => {
              const photos = mine.filter((p) => p.treeId === t.id)
              return (
                <Panel key={t.id} className="tree-row" onClick={() => go(`tree/${t.id}`)}>
                  <div className="tree-row-head">
                    <PixelTree season={seasonOf(photos[0]?.createdAt ?? Date.now())} scale={2} />
                    <div>
                      <div className="strong">{t.name}</div>
                      <div className="tiny muted">
                        {photos.length} {photos.length === 1 ? 'moment' : 'moments'} · private
                      </div>
                    </div>
                  </div>
                  <div className="thumb-row">
                    {photos.slice(0, 4).map((p) => (
                      <PhotoImg key={p.id} src={p.photo} />
                    ))}
                  </div>
                </Panel>
              )
            })}
          </div>
        )}

        {tab === 'gratitude' && (
          <Panel className="gratitude">
            {mine.filter((p) => p.journal).length === 0 && <p className="small muted">Your journal answers will collect here.</p>}
            {mine
              .filter((p) => p.journal)
              .map((p) => (
                <div key={p.id} className="gratitude-row">
                  <span className="date-stamp small-stamp">{shortDate(p.createdAt)}</span>
                  <span className="body">{p.journal}</span>
                </div>
              ))}
          </Panel>
        )}
      </div>
    </div>
  )
}

const SEASON_LABEL: Record<Season, string> = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' }

export function TreeMemory({ id }: { id: string }) {
  const { state, actions } = useApp()
  const tree = state.trees.find((t) => t.id === id)
  if (!tree) {
    return (
      <div className="screen">
        <ScreenHeader title="Tree memory" onBack />
        <div className="screen-body">
          <p className="body">This tree memory isn’t here any more.</p>
        </div>
      </div>
    )
  }
  const photos = myPosts(state).filter((p) => p.treeId === id)
  const rename = () => {
    const name = window.prompt('Rename this tree', tree.name)
    if (name) actions.renameTree(id, name)
  }
  return (
    <div className="screen">
      <ScreenHeader
        title="Tree memory"
        onBack
        right={
          <button className="icon-btn" onClick={rename} aria-label="Rename tree">
            <Pencil size={18} />
          </button>
        }
      />
      <div className="screen-body stack">
        <Panel tone="moss" className="tree-banner">
          <div className="tree-trio">
            <PixelTree season="spring" scale={2} />
            <PixelTree season="summer" scale={2} />
            <PixelTree season="autumn" scale={2} />
          </div>
          <div>
            <h2 className="banner-title">{tree.name}</h2>
            <p className="small">{photos.length} remembered moments · only you can see this</p>
          </div>
        </Panel>
        <SectionLabel right={<Tag>{photos.length} photos</Tag>}>Across the seasons</SectionLabel>
        <div className="season-grid">
          {photos.map((p) => {
            const season = seasonOf(p.createdAt)
            return (
              <div key={p.id} className="season-card">
                <PhotoFrame src={p.photo} ratio="1 / 1" onClick={() => go(`post/${p.id}`)} />
                <div className="season-line">
                  <PixelTree season={season} scale={1} /> <span className="strong small">{SEASON_LABEL[season]}</span>
                </div>
                <div className="date-stamp small-stamp">{longDate(p.createdAt)}</div>
                <div className="tiny">{p.questPrompt}</div>
                {p.journal && <div className="tiny muted">“{p.journal}”</div>}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
