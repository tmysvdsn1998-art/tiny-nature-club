// Client for the backend in /backend. Every call fails soft: if the API isn't running,
// the app keeps working with local demo data.
import type { CategoryId } from './types'

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
const AUTH_KEY = 'tiny-nature-club/auth'

export const apiUrl = (path: string) => (path.startsWith('http') || path.startsWith('data:') ? path : `${BASE}${path}`)

export interface Account {
  token: string
  username: string
  displayName: string
}

export function loadAccount(): Account | null {
  try {
    return JSON.parse(localStorage.getItem(AUTH_KEY) || 'null')
  } catch {
    return null
  }
}
export function saveAccount(a: Account | null) {
  if (a) localStorage.setItem(AUTH_KEY, JSON.stringify(a))
  else localStorage.removeItem(AUTH_KEY)
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

async function call<T>(path: string, init: RequestInit & { token?: string | null; timeout?: number } = {}): Promise<T> {
  const { token, timeout = 8000, headers, ...rest } = init
  const ctrl = new AbortController()
  const t = window.setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await fetch(apiUrl(path), {
      ...rest,
      signal: ctrl.signal,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    })
    if (!res.ok) {
      let detail = res.statusText
      try {
        const body = await res.json()
        detail = typeof body.detail === 'string' ? body.detail : Array.isArray(body.detail) ? body.detail[0]?.msg ?? detail : detail
      } catch {
        /* not JSON */
      }
      throw new ApiError(res.status, detail)
    }
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
  } finally {
    window.clearTimeout(t)
  }
}

const json = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })

// ---------- Config ----------
export interface ServerConfig {
  maps: 'google' | 'demo'
  classifier: 'ready' | 'loading' | 'off' | 'unavailable'
  classifier_model: string | null
}
export const getConfig = () => call<ServerConfig>('/api/config', { timeout: 10000 })

// ---------- Auth and progress ----------
interface AuthOut {
  token: string
  user: { username: string; display_name: string }
}
const toAccount = (r: AuthOut): Account => ({ token: r.token, username: r.user.username, displayName: r.user.display_name })

export const signup = async (username: string, password: string, displayName?: string) =>
  toAccount(await call<AuthOut>('/api/auth/signup', json({ username, password, display_name: displayName || undefined })))
export const login = async (username: string, password: string) => toAccount(await call<AuthOut>('/api/auth/login', json({ username, password })))
export const logout = (token: string) => call<void>('/api/auth/logout', { method: 'POST', token }).catch(() => undefined)

export const getProgress = (token: string) => call<{ data: unknown | null; updated_at: string | null }>('/api/progress', { token })
/** base = the updated_at this device last saw; the server refuses the save (409) if its copy is newer. */
export const putProgress = (token: string, data: unknown, base: string | null) =>
  call<{ updated_at: string }>('/api/progress', {
    method: 'PUT',
    token,
    body: JSON.stringify({ data, base_updated_at: base }),
    headers: { 'Content-Type': 'application/json' },
  })

export async function uploadPhoto(token: string, photo: string): Promise<string> {
  const fd = new FormData()
  fd.append('file', await toJpeg(photo), 'photo.jpg')
  const r = await call<{ url: string }>('/api/photos', { method: 'POST', token, body: fd, timeout: 20000 })
  return r.url
}

// Uploaded photos are private: the server only gives them to their owner, so an <img> can't
// load them directly. Fetch with the login token and hand the <img> a local blob URL instead.
export const isPrivatePhoto = (src: string) => src.startsWith('/api/photos/')
const photoCache = new Map<string, Promise<string>>()
export function privatePhotoUrl(src: string): Promise<string> {
  let p = photoCache.get(src)
  if (!p) {
    const token = loadAccount()?.token
    p = fetch(apiUrl(src), { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new ApiError(r.status, 'Photo unavailable'))))
      .then((b) => URL.createObjectURL(b))
    p.catch(() => photoCache.delete(src))
    photoCache.set(src, p)
  }
  return p
}
export function forgetPhotos() {
  photoCache.forEach((p) => p.then(URL.revokeObjectURL, () => undefined))
  photoCache.clear()
}

// ---------- Places ----------
export interface Place {
  id: string
  name: string
  lat: number
  lng: number
  type: string
  distance_m: number
  walk_min: number
  prompt: string
  targets: string[]
  directions_url: string
}
export interface NearbyOut {
  mode: 'google' | 'demo'
  place: Place | null
  alternatives: Place[]
  radius_m: number
}
export const nearby = (lat: number, lng: number, maxM: number, maxMin: number) =>
  call<NearbyOut>(`/api/places/nearby?lat=${lat}&lng=${lng}&max_m=${maxM}&max_min=${maxMin}`, { timeout: 45000 })

export const staticMapUrl = (lat: number, lng: number, zoom: number, w: number, h: number) =>
  apiUrl(`/api/maps/static?lat=${lat.toFixed(6)}&lng=${lng.toFixed(6)}&zoom=${zoom}&w=${w}&h=${h}`)

// ---------- Photo check ----------
export interface ClassifyOut {
  mode: 'model' | 'demo'
  verdict: 'likely' | 'possible' | 'unlikely'
  score: number
  outdoors: number | null
  message: string
  model: string | null
}
export async function classify(photo: string, prompt: string, category: CategoryId, targets: string[]) {
  const fd = new FormData()
  fd.append('file', await toJpeg(photo, 512), 'photo.jpg')
  fd.append('prompt', prompt)
  fd.append('category', category)
  targets.forEach((t) => fd.append('targets', t))
  return call<ClassifyOut>('/api/classify', { method: 'POST', body: fd, timeout: 15000 })
}

/** Any image the app can show (camera data URL, sample SVG, uploaded URL) → JPEG blob. */
export function toJpeg(src: string, maxSide = 1200): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const w = img.naturalWidth || 600
      const h = img.naturalHeight || 750
      const k = Math.min(1, maxSide / Math.max(w, h))
      const c = document.createElement('canvas')
      c.width = Math.round(w * k)
      c.height = Math.round(h * k)
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.drawImage(img, 0, 0, c.width, c.height)
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode photo'))), 'image/jpeg', 0.85)
    }
    img.onerror = () => reject(new Error('Could not read photo'))
    img.src = apiUrl(src)
  })
}
