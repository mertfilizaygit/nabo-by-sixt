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
async function sixtOffersOnce({ q, from, to }) {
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

async function withFreshSession(fn) {
  try { return await fn(); } catch (e) { mcpSession = null; toolsCache = null; return fn(); }
}
const sixtOffers = v => withFreshSession(() => sixtOffersOnce(v));
const sixtTools = () => withFreshSession(mcpInit).then(ts => ts.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })));
const health = () => ({ ai: !!LLM_KEY, sixt: true });

module.exports = { ask, sixtOffers, sixtTools, health, LLM_KEY, MCP_URL };
