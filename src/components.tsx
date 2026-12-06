import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft, CloudSun, Footprints, MapPin, PawPrint, TreePine, Users, X } from 'lucide-react'
import type { CategoryId, Friend, Season } from './types'
import { Animal, IsoTile, PixelTree } from './sprites'
import { back } from './router'
import { apiUrl, isPrivatePhoto, privatePhotoUrl } from './api'
import type { AnimalKind } from './types'

export function ScreenHeader({ title, onBack, onClose, right }: { title: string; onBack?: boolean | (() => void); onClose?: () => void; right?: ReactNode }) {
  return (
    <header className="screen-header">
      {onClose ? (
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <X size={20} />
        </button>
      ) : onBack ? (
        <button className="icon-btn" onClick={() => (typeof onBack === 'function' ? onBack() : back())} aria-label="Back">
          <ChevronLeft size={22} />
        </button>
      ) : null}
      <h1 className="screen-title">{title}</h1>
      <div className="header-right">{right}</div>
    </header>
  )
}

export function Panel({ children, className = '', tone, onClick }: { children: ReactNode; className?: string; tone?: 'yellow' | 'grey' | 'moss'; onClick?: () => void }) {
  return (
    <div className={`panel ${tone ? `panel-${tone}` : ''} ${className}`} onClick={onClick}>
      {children}
    </div>
  )
}

export function Btn({
  children,
  icon,
  variant = 'secondary',
  onClick,
  disabled,
  full = true,
  small,
}: {
  children: ReactNode
  icon?: ReactNode
  variant?: 'primary' | 'secondary' | 'quiet'
  onClick?: () => void
  disabled?: boolean
  full?: boolean
  small?: boolean
}) {
  return (
    <button className={`btn btn-${variant} ${full ? 'btn-full' : ''} ${small ? 'btn-small' : ''}`} onClick={onClick} disabled={disabled}>
      {icon}
      <span>{children}</span>
    </button>
  )
}

export function StatTile({ icon, value, label }: { icon: ReactNode; value: ReactNode; label: string }) {
  return (
    <div className="panel stat-tile">
      <div className="stat-value">
        {icon}
        <span>{value}</span>
      </div>
      <div className="stat-label">{label}</div>
    </div>
  )
}

export const SectionLabel = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <div className="section-label">
    <span>{children}</span>
    {right}
  </div>
)

export const Tag = ({ children, tone = 'grey' }: { children: ReactNode; tone?: 'grey' | 'yellow' }) => <span className={`tag tag-${tone}`}>{children}</span>

/** An <img> that can also show the user's private uploaded photos. */
export function PhotoImg({ src, alt = '' }: { src: string; alt?: string }) {
  const [url, setUrl] = useState<string | null>(isPrivatePhoto(src) ? null : apiUrl(src))
  useEffect(() => {
    if (!isPrivatePhoto(src)) return setUrl(apiUrl(src))
    let live = true
    setUrl(null)
    privatePhotoUrl(src).then((u) => live && setUrl(u), () => undefined)
    return () => {
      live = false
    }
  }, [src])
  return url ? <img src={url} alt={alt} /> : <div className="photo-loading" aria-label="Loading photo" />
}

export function PhotoFrame({ src, label, children, onClick, ratio = '4 / 5' }: { src?: string; label?: string; children?: ReactNode; onClick?: () => void; ratio?: string }) {
  return (
    <div className={`photo-frame ${onClick ? 'clickable' : ''}`} onClick={onClick} style={{ aspectRatio: ratio }}>
      <div className="photo-inner">
        {src ? <PhotoImg src={src} /> : children}
        {label && (
          <div className="photo-label">
            <Tag tone="yellow">{label}</Tag>
          </div>
        )}
      </div>
    </div>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className={`tab ${t.id === value ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

export function Chips<T extends string | number>({ options, value, onChange }: { options: { id: T; label: string }[]; value: T | undefined; onChange: (v: T) => void }) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button key={String(o.id)} className={`chip ${o.id === value ? 'active' : ''}`} onClick={() => onChange(o.id)} aria-pressed={o.id === value}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

const AVATAR_BG: Record<AnimalKind, string> = { fox: '#E3C58D', rabbit: '#7EC8E3', hedgehog: '#A8CF6E', bird: '#F2C641' }
export function Avatar({ kind, outfit, size = 36 }: { kind: AnimalKind; outfit?: string[]; size?: number }) {
  return (
    <div className="avatar" style={{ width: size, height: size, background: AVATAR_BG[kind] }}>
      <Animal kind={kind} outfit={outfit} crop="head" scale={(size - 6) / 16} />
    </div>
  )
}
export const friendAvatar = (f: Friend | undefined, size?: number) => (f ? <Avatar kind={f.animal} size={size} /> : null)

export function CategoryIcon({ id, size = 16 }: { id: CategoryId; size?: number }) {
  const props = { size, strokeWidth: 2, className: 'cat-icon' }
  switch (id) {
    case 'nature':
      return <TreePine {...props} />
    case 'sky':
      return <CloudSun {...props} />
    case 'pets':
      return <PawPrint {...props} />
    case 'friends':
      return <Users {...props} />
    case 'movement':
      return <Footprints {...props} />
    case 'location':
      return <MapPin {...props} />
  }
}

/** The companion's little isometric garden with a speech bubble. */
export function Scene({ sky, bubble, bubbleTag, season, kind, outfit, height = 220 }: { sky: string; bubble?: string; bubbleTag?: string; season: Season; kind: AnimalKind; outfit: string[]; height?: number }) {
  return (
    <div className={`scene ${bubble ? 'has-bubble' : ''}`} style={{ background: sky, height }}>
      {bubble && (
        <div className="bubble">
          {bubbleTag && <Tag>{bubbleTag}</Tag>}
          <p>{bubble}</p>
        </div>
      )}
      <div className="scene-tree">
        <PixelTree season={season} scale={3} />
      </div>
      <div className="scene-tile">
        <IsoTile width={176} />
        <div className="scene-animal bob">
          <Animal kind={kind} outfit={outfit} scale={3} label="Your companion" />
        </div>
      </div>
    </div>
  )
}

export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <ScreenHeader title={title} onClose={onClose} />
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </div>
    </div>
  )
}

export function Confetti({ count = 46 }: { count?: number }) {
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: Math.random() * 100,
        top: Math.random() * 45,
        color: ['#C8572B', '#F2C641', '#6DA34D', '#7EC8E3', '#D9547A'][i % 5],
        delay: Math.random() * 0.6,
      })),
    [count],
  )
  return (
    <div className="confetti" aria-hidden="true">
      {bits.map((b, i) => (
        <span key={i} style={{ left: `${b.left}%`, top: `${b.top}%`, background: b.color, animationDelay: `${b.delay}s` }} />
      ))}
    </div>
  )
}

// ---------- Formatting ----------
export function timeAgo(ts: number, now = Date.now()) {
  const m = Math.round((now - ts) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d}d ago`
}

export const shortDate = (ts: number) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toUpperCase()
export const longDate = (ts: number) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
