// POST /api/postal-address. Configure ONEMAP_EMAIL and ONEMAP_PASSWORD
// in Netlify Functions. Never cache visitor lookups.
const api = 'https://www.onemap.gov.sg/api/';
const reply = (statusCode, data) => ({
  statusCode,
  headers: {'Content-Type':'application/json', 'Cache-Control':'no-store'},
  body: JSON.stringify(data),
});

// Load the public, dated HDB snapshot only when a caller asks for a fallback.
// Keep suggestions out of OneMap results and price alert addresses. A lead form
// may send one only after the visitor confirms it.
let blockIndex;
function suggestedBlock(postal) {
  if (!blockIndex) {
    const {source, streets} = require('./lib/hdb-postal-blocks.json');
    blockIndex = new Map();
    for (const [street, rows] of Object.entries(streets)) {
      for (const [code, block] of Object.entries(rows)) {
        blockIndex.set(code, {block, street, accessed:source.accessed});
      }
    }
  }
  return blockIndex.get(postal);
}

// Condos, landed homes and other buildings outside the HDB snapshot. Only the
// valuation forms ask for these, because the sales tools search HDB records.
let addressIndex;
function suggestedAddress(postal) {
  if (!addressIndex) {
    const {source, roads} = require('./lib/private-postal-addresses.json');
    addressIndex = new Map();
    for (const [road, rows] of Object.entries(roads)) {
      for (const [code, number] of Object.entries(rows)) {
        addressIndex.set(code, {number, road, archived:source.archived});
      }
    }
  }
  return addressIndex.get(postal);
}

// Log only fixed failure categories. Never include the input, provider response,
// credentials, token, request URL or exception text in diagnostics.
function failureKind(status) {
  if (status === 401 || status === 403) return 'denied';
  if (status === 404) return 'not-found';
  if (status === 429) return 'rate-limit';
  return status >= 500 ? 'provider' : 'rejected';
}

function createHandler(request, env, report = () => {}) {
  let cached, pending;
  async function renew() {
    const res = await request(api + 'auth/post/getToken', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({email:env.ONEMAP_EMAIL, password:env.ONEMAP_PASSWORD}),
      signal: AbortSignal.timeout(3500), redirect:'error',
    });
    if (!res.ok) return {failure:'token-' + failureKind(res.status)};
    const data = await res.json();
    if (data?.error) return {failure:'token-error'};
    const expires = Number(data?.expiry_timestamp) * 1000;
    if (!data?.access_token || !Number.isFinite(expires)) return {failure:'token-format'};
    if (expires <= Date.now()) return {failure:'token-expired'};
    cached = {token:data.access_token, expires};
    return cached;
  }
  function session() {
    if (cached && cached.expires > Date.now() + 60000) return cached;
    if (!pending) pending = renew().finally(() => { pending = null; });
    return pending;
  }
  return async event => {
    if (event.httpMethod !== 'POST') return reply(405, {error:'method'});
    if (!/^application\/json(?:;|$)/i.test(event.headers?.['content-type'] || event.headers?.['Content-Type'] || '')) return reply(415, {error:'json'});
    let postal, suggestBlock, suggestAddress;
    try { ({postal, suggestBlock, suggestAddress} = JSON.parse(event.body)); } catch { /* invalid request */ }
    if (typeof postal !== 'string' || !/^\d{6}$/.test(postal)) return reply(400, {error:'postal'});
    const unavailable = (reason, timeout = false) => {
      try { report(reason); } catch { /* Logging must not break the fallback. */ }
      if (suggestBlock === true && reason !== 'search-mismatch') {
        const suggestion = suggestedBlock(postal) || (suggestAddress === true ? suggestedAddress(postal) : undefined);
        if (suggestion) return reply(200, {results:[], suggestion});
      }
      return timeout ? reply(504, {error:'timeout'}) : reply(503, {error:'unavailable'});
    };
    if (!env.ONEMAP_EMAIL || !env.ONEMAP_PASSWORD) return unavailable('configuration');
    const url = api + 'common/elastic/search?searchVal=' + postal + '&returnGeom=N&getAddrDetails=Y&pageNum=1';
    let phase;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        phase = 'token';
        const auth = await session();
        if (auth.failure) return unavailable(auth.failure);
        phase = 'search';
        const res = await request(url, {headers:{Authorization:auth.token}, redirect:'error', signal:AbortSignal.timeout(3500)});
        if (res.status === 401 || res.status === 403) {
          if (cached === auth) cached = null;
          continue;
        }
        if (!res.ok) return unavailable('search-' + failureKind(res.status));
        const data = await res.json();
        // OneMap can report expiration in a successful response alongside
        // results. Discard those results and share the existing single retry.
        // https://www.onemap.gov.sg/apidocs/docs/verifyingsearchapitoken
        if (typeof data?.error === 'string' && /^Authentication token expired(?:\.|$)/i.test(data.error.trim())) {
          if (cached === auth) cached = null;
          if (attempt === 1) return unavailable('search-expired');
          continue;
        }
        if (data?.error) return unavailable('search-error');
        if (!Array.isArray(data?.results)) return unavailable('search-format');
        if (!data.results.length && Number(data.found) === 0) return reply(200, {results:[]});
        const row = data.results.find(r => r.POSTAL === postal && r.ROAD_NAME);
        if (!row) return unavailable('search-mismatch');
        const {BLK_NO, ROAD_NAME, BUILDING, POSTAL} = row;
        return reply(200, {results:[{BLK_NO, ROAD_NAME, BUILDING, POSTAL}]});
      }
      return unavailable('search-denied');
    } catch (err) {
      if (err?.name === 'TimeoutError') return unavailable(phase + '-timeout', true);
      return unavailable(phase + (err instanceof SyntaxError ? '-json' : '-request'));
    }
  };
}
exports.createHandler = createHandler;
exports.handler = createHandler(fetch, process.env, reason => console.warn('postal-address unavailable', reason));
