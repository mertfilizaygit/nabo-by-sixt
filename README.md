# Nabo by SIXT

Car rental from the people next door. hackaTUM 2026, SIXT challenge.

Installable web app (PWA): open the link on a phone and add it to the Home Screen.


One responsive web app for phones and desktops, with two entries:

- **Find a car** (drivers): search by area and dates, Ask Nabo (AI matches the trip to a car), map, one-screen booking with pay at pickup, hold-to-unlock, AI photo check at pickup.
- **List your car** (hosts): camera or upload, AI Listing Check (photos vs. description, plate, damage, light), Earnings Radar (AI prices for Wiesn, IAA, BAU and school holidays), season alerts, SIXT Hands-off.

When no neighbour car is free (for example on Wiesn weekend), the app shows SIXT offers.

## Two ways to run it

| | AI | SIXT offers |
|---|---|---|
| Claude-hosted link (claude.ai artifact) | Claude, via the artifact's `sample` capability (vision included). The viewer allows it once. | Sample data |
| Server version (Vercel or Node) | **SIXT LLM Gateway** (`claude-haiku-5.5`, OpenAI-compatible) | **Live from the SIXT MCP server** |

The front end picks the provider at load: it calls `/api/health` first, then Claude, then falls back to an offline baseline. The footer shows which one is active.

## Run the server version

Requires Node 18 or newer. No npm install needed.

```bash
cd server
LLM_GW_API_KEY=your-team-key node server.js
# open http://localhost:8080
```

Optional environment variables:

| Variable | Default |
|---|---|
| `PORT` | `8080` |
| `LLM_GW_BASE` | `https://llm.orange.sixt.com/v1` |
| `LLM_MODEL` | `claude-haiku-5.5` |
| `LLM_MODEL_VISION` | same as `LLM_MODEL` |
| `SIXT_MCP_URL` | `https://hackatum26-mcp-stage.goorange.sixt.com/customer/mcp` |
| `APP_DIR` | `../app` |

The server keeps to about one gateway or MCP call per second (the brief asks for under 60 requests/min).

## Endpoints

- `GET /api/health`: `{ ai, sixt }`
- `POST /api/ai` `{ prompt, images: [dataURL], tier }`: `{ text }`
- `GET /api/sixt/tools`: the SIXT MCP tool list with input schemas
- `GET /api/sixt/offers?q=München Hauptbahnhof&from=2027-09-18&to=2027-09-19`: `{ offers: [{ title, branch, price }] }`

## If the SIXT offers come back empty

The tool names and argument names are matched by pattern (`suggest…location`, `select…location`, `…offer…`; date fields like `pickupDate` and `returnDate`). This was tested against a mock MCP server, not the live SIXT one. Open `/api/sixt/tools`, check the real names and the input schemas, and adjust `pick(...)` and `args(...)` in `server.js`.

## Deploy

**Vercel (live version):** import this repo, keep the defaults (`vercel.json` serves `app/` and runs `api/` as functions) and add the environment variable `LLM_GW_API_KEY`. Never put the key in the front end.

**Any Node host** (Render, Railway, Fly): start command `node server/server.js`, same environment variable.

## Files

```
app/      front end, installable PWA (index.html, app.js, ai.js, data.js, loader.js, manifest, sw.js, icons/, img/)
api/      Vercel functions: health, ai, sixt/tools, sixt/offers
lib/      shared core: SIXT LLM Gateway + SIXT MCP client
server/   the same API as a plain Node server
```

The listings are demo data with generated photos. The peak dates are real: Oktoberfest 18 Sep–3 Oct 2027, IAA Mobility 7–12 Sep 2027, BAU 11–15 Jan 2027, and the Bavarian school holidays 2026/27.

## Shared data (listings, bookings, chats)

`api/data` keeps published listings, bookings (with a server-side double-booking check) and driver/host chats in Upstash Redis.
Connect an Upstash for Redis database to the Vercel project (Storage tab); Vercel adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`, and the code accepts any prefix.
Without a database the app keeps everything in the browser, so it still works offline. There are no accounts: each device gets a random id.
