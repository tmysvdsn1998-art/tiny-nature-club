# Tiny Nature Club

One small outdoor quest a day, to get you off the scroll and outside.

A mobile-first web prototype for a wellness hackathon. Pick a quest category, get one prompt locked for 24 hours, take a fresh photo in the app's camera, answer a one-line journal prompt, and share it with approved friends only. Streaks earn tokens to dress up a pixel companion. There is no public feed and no endless scroll.

The UI recreates the FlutterFlow prototype (see `design/reference/`) in a retro pixel style, following `design/brief.md`.

## Run it

Requires Node 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Open the URL Vite prints. To try it on your phone, open the **Network** URL on the same Wi-Fi.

The camera only works on `localhost` or over `https`, which browsers require. On a phone over plain `http`, use **Demo photo**, or deploy it (below).

### Demo links

| Link | What it does |
|---|---|
| `/` | Starts at onboarding |
| `/?demo` | Skips onboarding, with a month of sample data |
| `/?demo=quest` | Also starts a locked “Capture today’s sky.” quest. Best for a live demo |

Demo links only apply on a device's first visit. To start over, use **Reset demo data** at the bottom of the Companion tab.

### Backend (optional)

The app runs without it. With it, you get accounts, cloud save, real places on a map, and the AI photo check.

Requires [uv](https://docs.astral.sh/uv/).

```bash
cd backend
cp -n .env.example .env       # -n: never overwrites an existing .env. Add GOOGLE_MAPS_API_KEY here for real places and maps
uv sync --extra ml            # --extra ml installs PyTorch and MobileCLIP2 for the photo check
uv run uvicorn app.main:app --reload --reload-dir app --port 8010
```

Then run `npm run dev` in another terminal. Vite forwards `/api` to port 8010 (not 8000, to avoid clashing with other local servers). The photo-check model downloads on first start (about 300 MB) and takes around 10 seconds to load. Until then the app shows the demo answer.

Run the tests with `uv run pytest`. Add `RUN_MODEL_TESTS=1` to also load the model.

**Google key:** enable **Places API (New)** and **Maps Static API** for it, restrict it to those two APIs, and set a budget alert. The key stays on the server and is never sent to the browser. Without a key, the backend suggests clearly labelled demo places and the app draws a demo map.

## What's real and what's demo

| Feature | Status |
|---|---|
| One locked prompt per 24 hours, category choice, Surprise me | Real |
| In-app camera (no gallery upload), retake | Real (browser camera) |
| Journal prompt, minutes outside, private tree labels, location choice | Real |
| Streak, tokens, shop, closet, milestones | Real |
| Friends feed, likes, comments, friend requests | Real, on this device only |
| Location quest: choose distance and walk time, see a pixel map with your companion at a real public place, open walking directions | Real with the backend and a Google key; demo places and a drawn map otherwise |
| AI photo check (does the photo fit the prompt? was it taken outdoors?) | Real with the backend (MobileCLIP2-S0, runs on the server's CPU). It's a suggestion and never blocks posting |
| Accounts and cloud save (streak, closet, journal, photos) | Real with the backend (SQLite) |
| Weather, the old “Find a nearby spot” list | **Mock**, and labelled as demo in the UI |
| Sample photos (`public/photos/`) | Illustrations made by `npm run photos`. Replace them with real photos |

Without the backend, everything is saved in the browser's `localStorage`. Friends are still sample data on this device; real friend connections are the next backend step.

## Project layout

```
src/
  App.tsx           tab bar, routing, phone frame
  state.tsx         app state, streak/token/milestone rules, persistence
  data.ts           prompts, journal prompts, shop items, milestones, seed data
  sprites.tsx       pixel-art animals, outfits, trees, isometric garden
  components.tsx    pixel UI pieces (panels, buttons, photo frame, sheet…)
  screens/          Welcome, Today, Reflect, Done, Friends, Journal, Companion
  api.ts            backend client (fails soft when the backend is off)
  geo.ts            map projection, walk times, place finding
  PixelMap.tsx      pixelated map with your companion at the quest spot
  LocationPlanner.tsx   distance and walk-time picker for location quests
  Account.tsx       sign up, log in, cloud save
backend/
  app/auth.py       accounts (scrypt passwords, bearer tokens)
  app/progress.py   cloud save and photo uploads (photos re-encoded, which strips GPS data)
  app/places.py     nearby places (Places API) and the styled static map
  app/classify.py   photo check with MobileCLIP2
  tests/            pytest
scripts/gen-photos.mjs   draws the sample photo illustrations
design/                  brief and reference screenshots
```

## Deploy

`npm run build` writes a static site to `dist/`, which runs from any sub-path. Drag `dist/` into Netlify Drop, or import the repo into Vercel or Netlify. The free tiers of these hosts serve the site over https, so the camera works on phones.

To use a backend hosted elsewhere, build with `VITE_API_URL=https://your-api.example.com npm run build` and add the site's address to `CORS_ORIGINS` in the backend's `.env`.

## Licences to check before launch

- **MobileCLIP2 weights** are released by Apple under the Apple Machine Learning Research Model licence, which is for research use. Don't ship them in a product: set `CLIP_MODEL=off` or swap in a commercially licensed model first.
- **Google Maps Platform terms** require keeping Google's attribution on the map (the app shows “Map © Google”). Check that a pixelated, restyled static map is acceptable for your use.
