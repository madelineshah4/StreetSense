# StreetSense On Foot

StreetSense On Foot is a client-side React app for practical walkability reports. Phase 1 establishes the front-end shell: address entry, report-card sections, and a map area ready for OpenStreetMap data.

## Run Locally

```bash
npm install
npm run dev
```

Open the local URL Vite prints in the terminal, usually `http://127.0.0.1:5173`.

## Current Phase

Phase 2 connects the client-facing site to real free data sources through a small cacheable report API:

- React + CSS app scaffolded with Vite
- Accessible address entry form
- Report-card layout for walkability categories
- Address geocoding with Nominatim through `/api/report`
- Nearby POIs and walking-environment signals from OpenStreetMap through Overpass
- Distance-weighted category scoring
- Leaflet map with searched address and nearby results
- Local development cache for repeated searches
- Cloudflare Worker scaffold for free edge caching

## API Cache Layer

The browser calls `/api/report?address=...` instead of calling public map APIs directly.

In local development, Vite serves that route with a small in-memory cache. In production, deploy `worker/worker.js` to Cloudflare Workers and route `/api/report` to it. The worker uses Cloudflare's Cache API, so repeated address searches can return quickly without hitting Nominatim or Overpass every time.

The report UI shows its current data route:

- `fresh API request`
- `local dev cache`
- `Cloudflare edge cache`

## Next Phase

Phase 3 should improve the analysis quality:

- Distinguish sidewalks, crossings, and high-stress roads more carefully
- Add public transit feed context where GTFS data is available
- Tune scoring by city density and destination type
- Add result explanations and confidence notes
