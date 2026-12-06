import { nearby, type Place } from './api'
import type { Destination, LatLng } from './types'

// ---------- Web Mercator (Google's map projection) ----------
const TILE = 256
export function worldPx(p: LatLng, zoom: number) {
  const s = TILE * 2 ** zoom
  const sin = Math.min(Math.max(Math.sin((p.lat * Math.PI) / 180), -0.9999), 0.9999)
  return { x: ((p.lng + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s }
}

/** Highest zoom that fits both points inside a w×h image with a margin, centred between them. */
export function fitView(a: LatLng, b: LatLng, w: number, h: number, margin = 22) {
  const center = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }
  let zoom = 18
  for (; zoom > 3; zoom--) {
    const pa = worldPx(a, zoom)
    const pb = worldPx(b, zoom)
    if (Math.abs(pa.x - pb.x) <= w - 2 * margin && Math.abs(pa.y - pb.y) <= h - 2 * margin) break
  }
  return { center, zoom }
}

/** Where a point lands in a w×h map image centred at `center`. */
export function toImage(p: LatLng, center: LatLng, zoom: number, w: number, h: number) {
  const c = worldPx(center, zoom)
  const q = worldPx(p, zoom)
  return { x: w / 2 + (q.x - c.x), y: h / 2 + (q.y - c.y) }
}

export function distanceM(a: LatLng, b: LatLng) {
  const r = 6_371_000
  const p1 = (a.lat * Math.PI) / 180
  const p2 = (b.lat * Math.PI) / 180
  const dp = p2 - p1
  const dl = ((b.lng - a.lng) * Math.PI) / 180
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return 2 * r * Math.asin(Math.sqrt(x))
}

// Same rules as the backend: ~80 m a minute, streets ~30% longer than a straight line.
const WALK_M_PER_MIN = 80
const DETOUR = 1.3
export const walkMinutes = (m: number) => Math.max(1, Math.ceil((m * DETOUR) / WALK_M_PER_MIN))

// ---------- Finding a place ----------
export interface PlannedSpot {
  destination: Destination
  prompt: string
  targets: string[]
}

const toSpot = (p: Place, demo: boolean): PlannedSpot => ({
  destination: { name: p.name, type: p.type, lat: p.lat, lng: p.lng, distanceM: p.distance_m, walkMin: p.walk_min, directionsUrl: p.directions_url, demo },
  prompt: p.prompt,
  targets: p.targets,
})

const LOCAL_DEMO: [string, string, string, string[]][] = [
  ['Pocket park (demo)', 'park', 'Walk to {name} and photograph the most interesting plant there.', ['a photo of a park', 'a photo of plants and trees']],
  ['Old stone bridge (demo)', 'tourist_attraction', 'Walk to {name} and photograph a small detail most people miss.', ['a photo of a bridge', 'a photo of an outdoor public place']],
  ['Community garden (demo)', 'park', 'Walk to {name} and photograph the most interesting plant there.', ['a photo of a garden', 'a photo of plants and flowers']],
  ['Library steps (demo)', 'library', 'Walk to {name} and photograph the view from its steps.', ['a photo of a building', 'a photo of a street']],
]

/** Offline fallback: a made-up spot in range, clearly marked as a demo. */
function localDemo(origin: LatLng, maxM: number, maxMin: number): PlannedSpot[] {
  const radius = Math.max(250, Math.min(maxM, (maxMin * WALK_M_PER_MIN) / DETOUR))
  return LOCAL_DEMO.map(([name, type, prompt, targets]) => {
    const d = radius * (0.4 + Math.random() * 0.55)
    const bearing = Math.random() * 2 * Math.PI
    const lat = origin.lat + (d * Math.cos(bearing)) / 111_320
    const lng = origin.lng + (d * Math.sin(bearing)) / (111_320 * Math.cos((origin.lat * Math.PI) / 180))
    const dist = Math.round(distanceM(origin, { lat, lng }))
    return {
      destination: {
        name, type, lat, lng, distanceM: dist, walkMin: walkMinutes(dist), demo: true,
        directionsUrl: '', // a made-up spot: never send someone navigating to it
      },
      prompt: prompt.replace('{name}', name),
      targets,
    }
  })
}

/** Ask the backend for real places (Google), falling back to demo spots. */
export async function findSpots(origin: LatLng, maxM: number, maxMin: number): Promise<{ spots: PlannedSpot[]; source: 'google' | 'demo' | 'offline' }> {
  try {
    const r = await nearby(origin.lat, origin.lng, maxM, maxMin)
    const spots = [r.place, ...r.alternatives].filter((p): p is Place => !!p).map((p) => toSpot(p, r.mode === 'demo'))
    return { spots, source: r.mode }
  } catch {
    return { spots: localDemo(origin, maxM, maxMin), source: 'offline' }
  }
}

export function currentPosition(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location isn’t available in this browser.'))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => reject(new Error('Location permission was denied.')),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    )
  })
}
