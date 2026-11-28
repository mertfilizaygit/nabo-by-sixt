// Nabo by SIXT, server version for local use or any Node host (Render, Railway, Fly). Serves the app and adds:
//   GET  /api/health          -> { ai, sixt }
//   POST /api/ai              -> SIXT LLM Gateway (OpenAI-compatible), text + photos
//   GET  /api/sixt/tools      -> tool list of the SIXT MCP server (to inspect the schemas)
//   GET  /api/sixt/offers     -> live SIXT offers for a place and dates via the SIXT MCP server
//   POST /api/data            -> shared listings, bookings and chats (Upstash Redis: KV_REST_API_URL + KV_REST_API_TOKEN)
// On Vercel the same endpoints run as functions in api/. Node 18+, no dependencies.  LLM_GW_API_KEY=... node server/server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const { ask, sixtOffers, sixtTools, health, LLM_KEY, MCP_URL } = require('../lib/core');
const db = require('../lib/db');

const PORT = process.env.PORT || 8080;
const APP_DIR = path.resolve(__dirname, process.env.APP_DIR || '../app');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.ico': 'image/x-icon' };

function send(res, code, obj) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); }
async function body(req) { let b = ''; for await (const c of req) { b += c; if (b.length > 12e6) throw new Error('too large'); } return JSON.parse(b || '{}'); }

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/health') return send(res, 200, health());
    if (u.pathname === '/api/ai' && req.method === 'POST') { const b = await body(req); return send(res, 200, { text: await ask(b) }); }
    if (u.pathname === '/api/data' && req.method === 'POST') { try { return send(res, 200, await db.handle(await body(req))); } catch (e) { return send(res, e.status || 500, { error: e.message, code: e.code }); } }
    if (u.pathname === '/api/sixt/tools') return send(res, 200, { tools: await sixtTools() });
    if (u.pathname === '/api/sixt/offers') return send(res, 200, { offers: await sixtOffers({ q: u.searchParams.get('q') || 'München Hauptbahnhof', from: u.searchParams.get('from'), to: u.searchParams.get('to') }) });
    let p = path.normalize(path.join(APP_DIR, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
    if (!p.startsWith(APP_DIR)) return send(res, 403, { error: 'forbidden' });
    fs.readFile(p, (err, data) => {
      if (err) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(data);
    });
  } catch (e) { console.error(u.pathname, e.message); send(res, 502, { error: e.message }); }
}).listen(PORT, () => console.log(`Nabo on http://localhost:${PORT}  (AI: ${LLM_KEY ? 'SIXT LLM Gateway' : 'no key'}, SIXT MCP: ${MCP_URL})`));
