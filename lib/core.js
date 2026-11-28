// Shared core for the local/Render server (server/server.js) and the Vercel functions (api/).
// SIXT LLM Gateway (OpenAI-compatible) + SIXT MCP server (streamable HTTP, JSON-RPC). Node 18+, no dependencies.
const LLM_BASE = process.env.LLM_GW_BASE || 'https://llm.orange.sixt.com/v1';
const LLM_KEY = process.env.LLM_GW_API_KEY || '';
const MODEL_QUICK = process.env.LLM_MODEL || 'claude-haiku-5.5';
const MODEL_DEFAULT = process.env.LLM_MODEL_VISION || MODEL_QUICK;
const MCP_URL = process.env.SIXT_MCP_URL || 'https://hackatum26-mcp-stage.goorange.sixt.com/customer/mcp';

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
  // MCP tool results: structuredContent when present, else JSON text in content blocks
  if (res?.structuredContent && typeof res.structuredContent === 'object') return res.structuredContent;
  const t = (res?.content || []).map(c => c.text || '').join('\n');
  if (res?.isError) throw new Error('SIXT tool error: ' + t.slice(0, 300));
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
function findKey(obj, re) {
  let hit;
  (function walk(o) {
    if (hit !== undefined || !o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) { if (re.test(k) && (typeof v === 'string' || typeof v === 'number')) { hit = v; return; } }
    for (const v of Object.values(o)) walk(v);
  })(obj);
  return hit;
}
async function callTool(name, a) { await gate(); return toolJSON(await rpc('tools/call', { name, arguments: a })); }
const money = v => { if (v == null) return null; if (typeof v === 'number') return v; if (typeof v === 'string') return Number(v.replace(',', '.').replace(/[^0-9.]/g, '')) || null; return money(v.display_amount ?? v.amount ?? v.value ?? v.gross ?? v.net ?? v.total); };

// SIXT customer MCP: SuggestLocations -> SelectLocation -> GetOffers (schema read from the live server)
async function sixtOffersOnce({ q, from, to, debug }) {
  const tools = await mcpInit();
  const has = n => tools.some(t => t.name === n);
  if (!has('SuggestLocations') || !has('SelectLocation') || !has('GetOffers')) throw new Error('SIXT MCP tools changed. Check /api/sixt/tools.');
  const steps = {};
  const sug = await callTool('SuggestLocations', { query: q, language: 'en' }); steps.suggest = sug;
  const locationId = findKey(sug, /^(location_?id|id)$/i);
  const branch = findKey(sug, /^(name|title|display_?name|label)$/i) || q;
  if (!locationId) throw new Error('No SIXT location found for ' + q);
  const sel = await callTool('SelectLocation', { location_id: String(locationId), language: 'en' }); steps.select = sel;
  const selectionId = findKey(sel, /selection_?id/i) || findKey(sel, /^id$/i) || String(locationId);
  const off = await callTool('GetOffers', { pickup_location_selection_id: String(selectionId), return_location_selection_id: String(selectionId), pickup_date: from, return_date: to, pickup_time: '10:00', return_time: '18:00', language: 'en' }); steps.offers = off;
  const items = findDeep(off, o => (o.price || o.prices || o.total_price || o.totalPrice || o.daily_price || o.dailyPrice || o.price_per_day) && (o.name || o.title || o.vehicle || o.model || o.group || o.car_group || o.description));
  const offers = items.slice(0, 8).map(o => ({
    title: o.title || o.name || o.model || o.vehicle?.name || o.vehicle?.model || o.description || o.car_group || o.group || 'SIXT car',
    branch,
    price: money(o.price_per_day ?? o.daily_price ?? o.dailyPrice ?? o.prices?.day ?? o.prices?.daily ?? o.price ?? o.total_price ?? o.totalPrice)
  }));
  if (debug) return { offers, steps: JSON.parse(JSON.stringify(steps, (k, v) => typeof v === 'string' && v.length > 200 ? v.slice(0, 200) : v)) };
  return offers;
}

async function withFreshSession(fn) {
  try { return await fn(); } catch (e) { mcpSession = null; toolsCache = null; return fn(); }
}
const sixtOffers = v => withFreshSession(() => sixtOffersOnce(v));
const sixtTools = () => withFreshSession(mcpInit).then(ts => ts.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })));
const health = () => ({ ai: !!LLM_KEY, sixt: true, db: !!((process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL) && (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN)) });

module.exports = { ask, sixtOffers, sixtTools, health, LLM_KEY, MCP_URL };
