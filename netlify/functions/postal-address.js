// POST /api/postal-address. Configure ONEMAP_EMAIL and ONEMAP_PASSWORD
// in Netlify Functions. Only the token is reused across warm invocations.
const api = 'https://www.onemap.gov.sg/api/';
const reply = (statusCode, data) => ({
  statusCode,
  headers: {'Content-Type':'application/json', 'Cache-Control':'no-store'},
  body: JSON.stringify(data),
});

function createHandler(request, env) {
  let cached, pending;
  async function renew() {
    const res = await request(api + 'auth/post/getToken', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({email:env.ONEMAP_EMAIL, password:env.ONEMAP_PASSWORD}),
      signal: AbortSignal.timeout(3500), redirect:'error',
    });
    if (!res.ok) throw Error('Authentication unavailable');
    const data = await res.json();
    const expires = Number(data.expiry_timestamp) * 1000;
    if (!data.access_token || !Number.isFinite(expires) || expires <= Date.now()) throw Error('Invalid token');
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
    let postal;
    try { postal = JSON.parse(event.body).postal; } catch { /* invalid request */ }
    if (typeof postal !== 'string' || !/^\d{6}$/.test(postal)) return reply(400, {error:'postal'});
    const unavailable = () => reply(503, {error:'unavailable'});
    if (!env.ONEMAP_EMAIL || !env.ONEMAP_PASSWORD) return unavailable();
    const url = api + 'common/elastic/search?searchVal=' + postal + '&returnGeom=N&getAddrDetails=Y&pageNum=1';
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const auth = await session();
        const res = await request(url, {headers:{Authorization:auth.token}, redirect:'error', signal:AbortSignal.timeout(3500)});
        if (res.status === 401 || res.status === 403) {
          if (cached === auth) cached = null;
          continue;
        }
        if (!res.ok) return unavailable();
        const data = await res.json();
        if (data.error || !Array.isArray(data.results)) return unavailable();
        if (!data.results.length && Number(data.found) === 0) return reply(200, {results:[]});
        const row = data.results.find(r => r.POSTAL === postal && r.ROAD_NAME);
        if (!row) return unavailable();
        const {BLK_NO, ROAD_NAME, BUILDING, POSTAL} = row;
        return reply(200, {results:[{BLK_NO, ROAD_NAME, BUILDING, POSTAL}]});
      }
      return unavailable();
    } catch (err) {
      return err.name === 'TimeoutError' ? reply(504, {error:'timeout'}) : unavailable();
    }
  };
}
exports.createHandler = createHandler;
exports.handler = createHandler(fetch, process.env);
