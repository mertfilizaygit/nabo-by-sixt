// Nabo by SIXT — server version. Serves the same app and adds:
//   GET  /api/health          -> { ai, sixt }
//   POST /api/ai              -> SIXT LLM Gateway (OpenAI-compatible), text + photos
//   GET  /api/sixt/tools      -> tool list of the SIXT MCP server (to inspect the schemas)
//   GET  /api/sixt/offers     -> live SIXT offers for a place and dates via the SIXT MCP server
// Node 18+ (built-in fetch). No dependencies.  LLM_GW_API_KEY=... node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const APP_DIR = path.resolve(__dirname, process.env.APP_DIR || '../app');
const LLM_BASE = process.env.LLM_GW_BASE || 'https://llm.orange.sixt.com/v1';
const LLM_KEY = process.env.LLM_GW_API_KEY || '';
const MODEL_QUICK = process.env.LLM_MODEL || 'claude-haiku-5.5';
const MODEL_DEFAULT = process.env.LLM_MODEL_VISION || MODEL_QUICK;
const MCP_URL = process.env.SIXT_MCP_URL || 'https://hackatum26-mcp-stage.goorange.sixt.com/customer/mcp';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// --- tiny rate limiter (brief: stay under 60 requests/min) ---
let last = 0;
async function gate() { const wait = Math.max(0, last + 1100 - Date.now()); last = Date.now() + wait; if (wait) await sleep(wait); }

// --- LLM Gateway ---
async function ask({ prompt, images = [], tier = 'quick' }) {
  if (!LLM_KEY) throw new Error('LLM_GW_API_KEY is not set');
  await gate();
  const content = [{ type: 'text', text: prompt }, ...images.slice(0, 4).map(url => ({ type: 'image_url', image_url: { url } }))];
  const r = await fetch(`${LLM_BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${LLM_KEY}` },
    body: JSON.stringify({ model: tier === 'quick' && !images.length ? MODEL_QUICK : MODEL_DEFAULT, messages: [{ role: 'user', content: images.length ? content : prompt }], temperature: 0.3 }),
    signal: AbortSignal.timeout(60000)
  });
  if (!r.ok) throw new Error(`Gateway ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  return j.choices?.[0]?.message?.content ?? '';
}

// --- SIXT MCP (streamable HTTP, JSON-RPC) ---
let mcpSession = null, rpcId = 1, toolsCache = null;
async function rpc(method, params, notify = false) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (mcpSession) headers['mcp-session-id'] = mcpSession;
  const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: rpcId++, method, params };
  const r = await fetch(MCP_URL, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const sid = r.headers.get('mcp-session-id'); if (sid) mcpSession = sid;
  if (notify) return null;
  const text = await r.text();
  // SSE or plain JSON
  const payload = text.trim().startsWith('{') ? text : (text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).pop() || '{}');
  const j = JSON.parse(payload);
  if (j.error) throw new Error(`MCP ${method}: ${j.error.message || JSON.stringify(j.error)}`);
  return j.result;
}
async function mcpInit() {
  if (mcpSession && toolsCache) return toolsCache;
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'nabo', version: '1.0' } });
  await rpc('notifications/initialized', {}, true);
  toolsCache = (await rpc('tools/list', {})).tools || [];
  return toolsCache;
}
const pick = (tools, re) => tools.find(t => re.test(t.name));
function toolJSON(res) {
  // MCP tool results come as content blocks; the SIXT server returns JSON text
  const t = (res?.content || []).map(c => c.text || '').join('\n');
  try { return JSON.parse(t); } catch { return { raw: t }; }
}
// fill tool args from the tool's own inputSchema, by property-name heuristics
function args(tool, v) {
  const props = tool.inputSchema?.properties || {}; const out = {};
  for (const k of Object.keys(props)) {
    const n = k.toLowerCase();
    if (/query|search|term|text|location_?name/.test(n)) out[k] = v.q;
    else if (/pick.*(date|time)|start|from/.test(n)) out[k] = v.from + 'T10:00:00';
    else if (/(return|drop).*(date|time)|end|to$/.test(n)) out[k] = v.to + 'T18:00:00';
    else if (/branch|station|location.*id|pickup.*location/.test(n) && v.locationId) out[k] = v.locationId;
  }
  return out;
}
function findDeep(obj, pred, acc = []) { if (!obj || typeof obj !== 'object') return acc; if (pred(obj)) acc.push(obj); for (const v of Object.values(obj)) findDeep(v, pred, acc); return acc; }
async function sixtOffers({ q, from, to }) {
  const tools = await mcpInit();
  const suggest = pick(tools, /suggest.*location|location.*suggest|search.*location/i);
  const select = pick(tools, /select.*location/i);
  const offers = pick(tools, /offer/i);
  if (!suggest || !offers) throw new Error('Could not find location/offer tools. Check /api/sixt/tools and adjust the regexes.');
  await gate();
  const loc = toolJSON(await rpc('tools/call', { name: suggest.name, arguments: args(suggest, { q, from, to }) }));
  const first = findDeep(loc, o => o.id || o.locationId || o.branchId)[0] || {};
  const locationId = first.id || first.locationId || first.branchId;
  if (select && locationId) { await gate(); await rpc('tools/call', { name: select.name, arguments: args(select, { q, from, to, locationId }) }); }
  await gate();
  const res = toolJSON(await rpc('tools/call', { name: offers.name, arguments: args(offers, { q, from, to, locationId }) }));
  const items = findDeep(res, o => (o.price || o.totalPrice || o.dailyPrice) && (o.name || o.title || o.vehicle || o.model || o.group));
  return items.slice(0, 8).map(o => ({
    title: o.title || o.name || o.model || o.vehicle?.name || o.group || 'SIXT car',
    branch: first.name || first.title || q,
    price: Number(o.dailyPrice?.amount ?? o.dailyPrice ?? o.price?.amount ?? o.price ?? o.totalPrice?.amount ?? o.totalPrice) || null
  }));
}

// --- http ---
function send(res, code, obj) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); }
async function body(req) { let b = ''; for await (const c of req) { b += c; if (b.length > 12e6) throw new Error('too large'); } return JSON.parse(b || '{}'); }

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/health') return send(res, 200, { ai: !!LLM_KEY, sixt: true });
    if (u.pathname === '/api/ai' && req.method === 'POST') { const b = await body(req); return send(res, 200, { text: await ask(b) }); }
    if (u.pathname === '/api/sixt/tools') return send(res, 200, { tools: (await mcpInit()).map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
    if (u.pathname === '/api/sixt/offers') return send(res, 200, { offers: await sixtOffers({ q: u.searchParams.get('q') || 'München Hauptbahnhof', from: u.searchParams.get('from'), to: u.searchParams.get('to') }) });
    // static app
    let p = path.normalize(path.join(APP_DIR, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
    if (!p.startsWith(APP_DIR)) return send(res, 403, { error: 'forbidden' });
    fs.readFile(p, (err, data) => {
      if (err) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(data);
    });
  } catch (e) { console.error(u.pathname, e.message); send(res, 502, { error: e.message }); }
}).listen(PORT, () => console.log(`Nabo on http://localhost:${PORT}  (AI: ${LLM_KEY ? 'SIXT LLM Gateway' : 'no key'}, SIXT MCP: ${MCP_URL})`));
