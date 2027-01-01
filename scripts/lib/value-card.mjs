// Value card + 12-month trend chart for the /hdb-prices/<town>/ and
// /condo-prices/<dNN>/ pages (JOE-394, UI audit step 4).
//
// The pattern is Zillow's home-value card: one headline number, the range most
// sales fall in, the year-on-year change, $psf and the sample size, beside a
// small trend line. Everything is computed at build time from the same
// transactions the page's tables use, and the chart is inline SVG, so the page
// makes no extra requests and the card survives the monthly data refresh.
//
// Pure functions only — no fetches, no fs — so tests can drive them directly.

/** Minimum y-axis span as a share of the price level (see trendSvg). */
export const MIN_SPAN = 0.2;

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const money = (n) => '$' + Math.round(n).toLocaleString('en-SG');
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 'YYYY-MM' → 'Sep 2025'. */
export function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** 'YYYY-MM' shifted by `delta` calendar months. */
export function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** Linear-interpolated quantile (the same method as numpy's default). */
export function quantile(values, q) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

function median(values) {
  return quantile(values, 0.5);
}

/**
 * Mix-adjusted rolling $psf, one point per month of the window.
 *
 * A plain monthly median measures which flats happened to sell, not what flats
 * are worth. In Toa Payoh (12 months to Aug 2026) flats leased from 2018 rose
 * from 23% to 39% of sales; the plain median psf went up 23% while older flats
 * alone fell 8%. So each point is a stratified median: sales are grouped into
 * like-for-like strata (flat type × lease age for HDB, size × tenure for
 * condos), each stratum's median is taken, and the strata are weighted by
 * their share of sales in the 12 reporting months, the same weights at
 * every point. Each point also pools its month with the two before it, because a
 * single month is too thin to split this way.
 *
 * Strata with fewer than `minStratum` sales in a point's pool are left out and
 * the remaining weights renormalised; a point whose surviving strata cover less
 * than `minCoverage` of the window's sales is a gap rather than a guess.
 *
 * The series is scaled so its average equals `level` (the card's 12-month
 * median $psf), so the line reads in the same dollars as the card beside it.
 *
 * @param {string[]} window12  the page's 12 reporting months, any order
 * @param {Array} recs         the area's transactions (any span)
 * @param {object} o
 * @param {(r) => string} o.monthOf   record → 'YYYY-MM'
 * @param {(r) => number} o.psfOf     record → $psf
 * @param {(r) => string} o.stratumOf record → like-for-like group key
 * @param {number} [o.level]          rescale target; omitted = unscaled
 */
export function rollingPsfSeries(window12, recs, {
  monthOf, psfOf, stratumOf, level, span = 3, minStratum = 3, minCoverage = 0.6,
}) {
  const months = [...window12].sort();
  const pooledMonths = (m) => Array.from({ length: span }, (_, i) => shiftMonth(m, -i));
  const inScope = new Set(months.flatMap(pooledMonths));
  const reporting = new Set(months);

  const byMonth = new Map();
  const weights = new Map();
  let total = 0;
  for (const r of recs) {
    const m = monthOf(r);
    const v = psfOf(r);
    if (!m || !inScope.has(m) || !Number.isFinite(v)) continue;
    const k = stratumOf(r);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m).push({ k, v });
    // Earlier sales help price the first pools, but do not set the year's mix.
    if (!reporting.has(m)) continue;
    weights.set(k, (weights.get(k) ?? 0) + 1);
    total += 1;
  }

  const raw = months.map((month) => {
    const groups = new Map();
    let n = 0;
    for (const pm of pooledMonths(month)) {
      for (const { k, v } of byMonth.get(pm) ?? []) {
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(v);
        n += 1;
      }
    }
    let covered = 0;
    let sum = 0;
    for (const [k, vals] of groups) {
      const weight = weights.get(k);
      if (!weight || vals.length < minStratum) continue;
      covered += weight;
      sum += weight * median(vals);
    }
    const psf = covered && covered / total >= minCoverage ? sum / covered : null;
    return { month, n, psf };
  });

  const drawn = raw.filter((p) => p.psf !== null);
  if (!level || !drawn.length) return raw;
  const mean = drawn.reduce((a, p) => a + p.psf, 0) / drawn.length;
  return raw.map((p) => ({ ...p, psf: p.psf === null ? null : (p.psf * level) / mean }));
}

/**
 * Like-for-like year-on-year change in $psf, as a percentage, or null.
 *
 * The plain comparison of two 12-month medians has the same flaw as a plain
 * trend line: it moves with which flats sold (D25, 12 months to Aug 2026:
 * +30.1% plain, +1.3% like for like). So compare each stratum with itself —
 * its median $psf this year against the prior year — and weight the strata by
 * their share of this year's sales. Strata need `minStratum` sales in both
 * years; if the surviving strata cover less than `minCoverage` of this year's
 * sales there is no honest figure and the answer is null.
 */
export function likeForLikeChange(window12, prior12, recs, {
  monthOf, psfOf, stratumOf, minStratum = 5, minCoverage = 0.6,
}) {
  const cur = new Set(window12);
  const prev = new Set(prior12);
  const groups = new Map();
  let total = 0;
  for (const r of recs) {
    const m = monthOf(r);
    const v = psfOf(r);
    if (!Number.isFinite(v)) continue;
    const side = cur.has(m) ? 'cur' : prev.has(m) ? 'prev' : null;
    if (!side) continue;
    const k = stratumOf(r);
    if (!groups.has(k)) groups.set(k, { cur: [], prev: [] });
    groups.get(k)[side].push(v);
    if (side === 'cur') total += 1;
  }
  let covered = 0;
  let now = 0;
  let before = 0;
  for (const g of groups.values()) {
    if (g.cur.length < minStratum || g.prev.length < minStratum) continue;
    const w = g.cur.length;
    covered += w;
    now += w * median(g.cur);
    before += w * median(g.prev);
  }
  if (!total || covered / total < minCoverage || !before) return null;
  return ((now - before) / before) * 100;
}

/** Lease-commencement band for like-for-like grouping. */
export function leaseBand(year) {
  const y = Number(year);
  if (!Number.isFinite(y)) return '?';
  if (y < 1980) return '<1980';
  if (y < 1990) return '1980s';
  if (y < 2000) return '1990s';
  if (y < 2010) return '2000s';
  if (y < 2018) return '2010-17';
  return '2018+';
}

/** Round outward to a step that gives tidy axis labels. */
function niceStep(range) {
  const raw = range / 2;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const norm = raw / mag;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
}

/**
 * Inline SVG trend line. Returns '' when fewer than six months can be drawn —
 * a "trend" through three points says more about noise than the market.
 * Colours come from CSS classes so the chart follows the page theme.
 */
export function trendSvg(series, { idBase = 'vc' } = {}) {
  const pts = series.filter((p) => p.psf !== null);
  if (pts.length < 6) return '';

  const W = 320;
  const H = 150;
  const L = 46; // room for "$1,250"
  const R = 12;
  const T = 12;
  const B = 26;
  const values = pts.map((p) => p.psf);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  // Never let the axis span less than 20% of the price level. A tight
  // auto-fitted axis turns a 1% wobble into a cliff, which misleads a seller
  // more than any table could.
  const mid = (hi + lo) / 2;
  const span = Math.max(hi - lo, mid * MIN_SPAN);
  const step = niceStep(span);
  const yMin = Math.floor((mid - span / 2) / step) * step;
  const yMax = Math.max(Math.ceil((mid + span / 2) / step) * step, yMin + step);
  const n = series.length;
  const x = (i) => L + ((W - L - R) * i) / (n - 1);
  const y = (v) => T + (H - T - B) * (1 - (v - yMin) / (yMax - yMin));
  const r1 = (v) => Math.round(v * 10) / 10;

  // Break the line at gaps instead of drawing a straight bridge across them.
  const segments = [];
  let cur = [];
  series.forEach((p, i) => {
    if (p.psf === null) {
      if (cur.length) segments.push(cur);
      cur = [];
    } else {
      cur.push([r1(x(i)), r1(y(p.psf))]);
    }
  });
  if (cur.length) segments.push(cur);
  const line = segments.map((seg) => 'M' + seg.map(([a, b]) => `${a} ${b}`).join(' L')).join(' ');
  const areas = segments
    .filter((seg) => seg.length > 1)
    .map((seg) => `<path class="vc-area" d="M${seg[0][0]} ${r1(y(yMin))} L${seg.map(([a, b]) => `${a} ${b}`).join(' L')} L${seg[seg.length - 1][0]} ${r1(y(yMin))} Z"/>`)
    .join('');

  // A lone SVG move draws nothing. Mark isolated months as well as the last price.
  const dots = segments
    .filter((seg, i) => seg.length === 1 || i === segments.length - 1)
    .map((seg) => {
      const [cx, cy] = seg.at(-1);
      return `<circle class="vc-dot" cx="${cx}" cy="${cy}" r="4"/>`;
    }).join('');

  const ticks = [];
  for (let v = yMin; v <= yMax + step / 2; v += step) ticks.push(v);
  const grid = ticks
    .map((v) => `<line class="vc-grid" x1="${L}" x2="${W - R}" y1="${r1(y(v))}" y2="${r1(y(v))}"/><text class="vc-axis" x="${L - 6}" y="${r1(y(v) + 4)}" text-anchor="end">${money(v)}</text>`)
    .join('');

  const last = pts.at(-1);
  const first = series[0];
  const final = series[n - 1];

  return `<svg class="vc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${idBase}-t" preserveAspectRatio="xMidYMid meet">
      <title id="${idBase}-t">Price per square foot, like for like, ${escHtml(monthLabel(first.month))} to ${escHtml(monthLabel(final.month))}: 3-month rolling medians weighted to the year's mix of sales. Adjusted price in ${escHtml(monthLabel(last.month))} was ${money(last.psf)} psf.</title>
      ${grid}
      ${areas}
      <path class="vc-line" d="${line}"/>
      ${dots}
      <text class="vc-axis" x="${L}" y="${H - 6}" text-anchor="start">${escHtml(monthLabel(first.month))}</text>
      <text class="vc-axis" x="${W - R}" y="${H - 6}" text-anchor="end">${escHtml(monthLabel(final.month))}</text>
    </svg>`;
}

/** Change between the first and last drawn points, or null. */
export function seriesChange(series) {
  const pts = series.filter((p) => p.psf !== null);
  if (pts.length < 6) return null;
  const a = pts[0];
  const b = pts[pts.length - 1];
  return { from: a, to: b, pct: ((b.psf - a.psf) / a.psf) * 100 };
}

// Round before assigning a direction. Keep missing data distinct from a
// measured change of 0.0% in the card, FAQ, sort key and CSV.
export const changeNumber = p => p === null ? '' : Math.abs(p) < 0.05 ? '0.0' : p.toFixed(1);

export function signedChange(p) {
  const value = changeNumber(p);
  if (!value) return '–';
  if (value === '0.0') return '0.0%';
  return `${p < 0 ? value.replace('-', '−') : '+' + value}%`;
}

export function priceMovement(subject, p) {
  if (changeNumber(p) === '0.0') return `The like-for-like change in ${subject} rounded to 0.0%`;
  return `Like for like, ${subject} have ${p > 0 ? 'risen' : 'fallen'} ${Math.abs(p).toFixed(1)}%`;
}

const trendText = p => changeNumber(p) === '0.0' ? '0.0% change'
  : `${p > 0 ? 'Up' : 'Down'} ${Math.abs(p).toFixed(1)}%`;

function threeMonthLabel(end) {
  const from = shiftMonth(end, -2);
  const start = from.slice(0, 4) === end.slice(0, 4) ? monthLabel(from).split(' ')[0] : monthLabel(from);
  return `${start}–${monthLabel(end)}`;
}

/**
 * The card itself.
 *
 * @param {object} o
 * @param {string} o.heading    e.g. "Typical HDB resale price in Bedok"
 * @param {number[]} o.prices   every sale price in the 12-month window
 * @param {number} o.med        12-month median price (the page's headline figure)
 * @param {number} o.psf        12-month median $psf
 * @param {number} o.n          sales in the window
 * @param {number|null} o.yoy   like-for-like % change vs the prior 12 months
 * @param {string} o.latestFullMonth  'YYYY-MM'
 * @param {string} o.scope      e.g. "all flat types"
 * @param {{id: string, label: string, note: string}} [o.comparison] Link to a comparison on this page, including its period.
 * @param {boolean} [o.showTrendPeriods] Show the full three-month span behind each endpoint.
 * @param {string} [o.annualHref] Matching calendar-year comparison for this town.
 * @param {Array} o.series      from rollingPsfSeries()
 * @param {string} o.mixNote    one sentence on how the line is adjusted
 */
export function valueCardHtml({ heading, prices, med, psf, n, yoy, latestFullMonth, scope, series, mixNote, comparison, showTrendPeriods, annualHref }) {
  let note = comparison
    ? `<a class="vc-comparison" href="#${escHtml(comparison.id)}"><strong>${escHtml(comparison.label)}</strong> <span>${escHtml(comparison.note)}</span></a>`
    : `Median of ${n.toLocaleString('en-SG')} sales in the 12 months to ${monthLabel(latestFullMonth)}, ${escHtml(scope)}.`;
  if (annualHref) {
    const year = Number(latestFullMonth.slice(0, 4));
    note = `<a href="${escHtml(annualHref)}">${year} vs ${year - 1} · Changes in price per sq ft by town</a>`;
  }
  const p25 = quantile(prices, 0.25);
  const p75 = quantile(prices, 0.75);
  // Round the range to the nearest $1,000: the quartiles are interpolated, and
  // "$512,437" would claim a precision the method does not have.
  const k = (v) => money(Math.round(v / 1000) * 1000);
  const svg = trendSvg(series);
  const change = seriesChange(series);
  const yoyHtml = yoy === null
    ? '<dd>—</dd>'
    : changeNumber(yoy) === '0.0' ? '<dd>0.0%</dd>'
    : `<dd class="${yoy < 0 ? 'down' : 'up'}">${signedChange(yoy)}</dd>`;
  const gapNote = series.some(p => p.psf === null) ? ' Gaps mark months with too few comparable sales.' : '';
  const timing = change && (showTrendPeriods
    ? `from ${threeMonthLabel(change.from.month)} to ${threeMonthLabel(change.to.month)}`
    : `like for like between ${monthLabel(change.from.month)} and ${monthLabel(change.to.month)}`);
  const trendLine = change
    ? `<p class="vc-trend"><strong>${trendText(change.pct)}</strong> ${timing}. ${escHtml(mixNote)}${gapNote}</p>`
    : '';

  return `  <section class="vc" data-jt-value-card aria-labelledby="vc-h">
    <div class="vc-main">
      <h2 class="vc-k" id="vc-h">${escHtml(heading)}</h2>
      <p class="vc-v" data-vc-median>${money(med)}</p>
      <p class="vc-range">Half of all sales fell between <strong>${k(p25)}</strong> and <strong>${k(p75)}</strong></p>
      <dl class="vc-facts">
        <div><dt>Year on year, like for like</dt>${yoyHtml}</div>
        <div><dt>Median $psf</dt><dd>${money(psf)}</dd></div>
        <div><dt>Sales</dt><dd>${n.toLocaleString('en-SG')}</dd></div>
      </dl>
      <p class="vc-note">${note}</p>
    </div>${svg ? `
    <figure class="vc-chart">
      <figcaption><span class="vc-ck">Price per sq ft, like for like</span><span class="vc-cs">3-month rolling</span></figcaption>
      ${svg}
      ${trendLine}
    </figure>` : ''}
  </section>`;
}

// Use the width of the summary (its chart can sit alongside it) to keep
// the price together. Reflow the facts and long place names for larger text.
// The shared site theme supplies the dark colours once for every district.
export const VALUE_CARD_CSS = `
.vc{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:28px;align-items:start;background:#fff;border:1px solid rgba(11,30,63,0.1);border-radius:18px;padding:26px 28px;margin:26px 0 34px;box-shadow:0 1px 2px rgba(11,30,63,0.04),0 8px 28px rgba(11,30,63,0.06)}
.vc-main{min-width:0;container-type:inline-size}
main:has(>.vc){overflow-wrap:anywhere}
.vc .vc-k{font-family:'DM Sans',sans-serif;font-size:0.74rem;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#5f6b7a;margin:0}
.vc-v{font-family:'Fraunces',Georgia,serif;font-size:clamp(2.3rem,6vw,3.1rem);font-weight:700;letter-spacing:-1px;line-height:1.05;color:var(--navy);margin:8px 0 6px;font-variant-numeric:tabular-nums}
.vc-range{color:#3d4756;font-size:0.95rem}
.vc-range strong{color:var(--navy);font-variant-numeric:tabular-nums}
.vc-facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:18px 0 12px;padding-top:16px;border-top:1px solid rgba(11,30,63,0.08)}
.vc-facts dt{font-size:0.7rem;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#6b6b6b}
.vc-facts dd{font-family:'Fraunces',Georgia,serif;font-size:1.25rem;font-weight:700;color:var(--navy);margin-top:2px;font-variant-numeric:tabular-nums}
.vc-facts dd.up{color:#047857}.vc-facts dd.down{color:#b45309}
.vc-note{font-size:0.78rem;color:#6b6b6b}
.vc-chart{margin:0;min-width:0}
.vc-chart figcaption{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline;margin-bottom:6px}
.vc-ck{font-size:0.74rem;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#5f6b7a}
.vc-cs{font-size:0.78rem;color:#6b6b6b}
.vc-svg{display:block;width:100%;height:auto;max-width:100%;overflow:visible}
.vc-svg .vc-grid{stroke:rgba(11,30,63,0.09);stroke-width:1}
.vc-svg .vc-axis{fill:#6b6b6b;font-family:'DM Sans',sans-serif;font-size:10.5px;font-variant-numeric:tabular-nums}
.vc-svg .vc-line{fill:none;stroke:#047857;stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}
.vc-svg .vc-area{fill:rgba(16,185,129,0.1);stroke:none}
.vc-svg .vc-dot{fill:#047857;stroke:#fff;stroke-width:2}
.vc-trend{font-size:0.82rem;color:#3d4756;margin-top:6px;line-height:1.5}
.vc-trend strong{color:var(--navy)}
@media(max-width:760px){.vc{grid-template-columns:1fr;gap:22px;padding:22px 18px}}
@media(max-width:420px){.vc-facts{gap:8px}.vc-facts dd{font-size:1.1rem}.vc-facts dt{font-size:0.64rem;letter-spacing:0.4px}}
.vc-v{font-size:min(clamp(2.3rem,6vw,3.1rem),17.5cqi)}
@container (max-width:14.5rem){
  .vc-facts{grid-template-columns:minmax(0,1fr);gap:12px}
  .vc-facts>div{display:flex;align-items:baseline;justify-content:space-between;gap:2px 10px;flex-wrap:wrap}
  .vc-facts dt{letter-spacing:0.4px}
  .vc-facts dd{margin:0}
}
`;
