// One page per main flat type for all of Singapore:
// /hdb-prices/2-room-flat-prices.html, 3-room, 4-room, 5-room and Executive,
// written by generate-estate-pages.mjs.
//
// Files, not folders, for the same reason as million-dollar-flats.mjs: every
// folder under hdb-prices/ is a town. All figures and the sentences around
// them come from the same 12-month rows as the town pages, so the monthly
// refresh keeps them current.

import { monthLabel, quantile } from './value-card.mjs';
import { titleCase, HUB_FLAT_YOY } from './estate-schema.mjs';
import { HUB_CSV, COUNT_ONLY_TYPES, csvField } from './estate-csv.mjs';
import { ADJOINED_MODEL, qualifyingModels, remainingYears, LEASE_BANDS, MIN_MODEL_SALES, MIN_TYPE_SALES, typeLabel, TWO_ROOM_SPACE, twoRoomSpace } from './estate-sections.mjs';
import { FLOORS, MILLION_CSS, address, floors, list, lowFloor, money, num, priceOf, share, slug, table } from './million-dollar-flats.mjs';

export const FLAT_TYPE_PAGES = [
  { ft: '2 ROOM', type: '2-room', budgets: [300_000, 350_000, 400_000, 450_000, 500_000] },
  { ft: '3 ROOM', type: '3-room', budgets: [350_000, 400_000, 450_000, 500_000, 600_000] },
  { ft: '4 ROOM', type: '4-room', budgets: [500_000, 600_000, 700_000, 800_000, 1_000_000] },
  { ft: '5 ROOM', type: '5-room', budgets: [600_000, 700_000, 800_000, 900_000, 1_000_000] },
  { ft: 'EXECUTIVE', type: 'Executive', budgets: [750_000, 800_000, 900_000, 1_000_000, 1_200_000], kinds: true },
].map((page) => {
  const id = page.type.toLowerCase();
  return { ...page, id, path: `/hdb-prices/${id}-flat-prices.html`, csv: `/hdb-prices/${id}-town-rankings.csv` };
});

// Executive flats are recorded by model: apartments (one level), maisonettes (two).
const KINDS = [
  ['Apartment', /apartment/i],
  ['Maisonette', /maisonette/i],
  ['Jumbo (adjoined) flat', /adjoined/i],
];
const isMaisonette = (r) => /maisonette/i.test(r.flat_model);
// HDB's purchase rules for resale Converted Flats, checked 30 Dec 2026.
const CONVERSION_SCHEME = 'https://www.hdb.gov.sg/buying-a-flat/resale-flats/process-for-buying-a-resale-flat/resale-flat-planning/conversion-scheme';
// Checked 29 Dec 2026 (page last updated 12 February 2026).
const HDB_SHORT_LEASE = 'https://www.hdb.gov.sg/buying-a-flat/bto-sbf-and-open-booking-of-flats/finding-a-new-flat/types-of-flats/shortlease-2room-flexi-flat';
const SHORT_LEASE_RULE = 'A short-lease 2-room Flexi flat cannot be sold on the open market. You return it to HDB, which pays you the value of the unused lease.';
const an = (type) => (/^[aeiou]/i.test(type) ? 'an' : 'a');

const LOWEST = 5;
const CHEAPEST_GUIDE = '/insights/cheapest-4-room-5-room-hdb-resale-flats.html';
const TOWNS_CSV = `/hdb-prices/${HUB_CSV}`;
const SQM_TO_SQFT = 10.7639;
const area = (r) => Number(r.floor_area_sqm);
const med = (values) => quantile(values, 0.5);
const medPrice = (rows) => med(rows.map(priceOf));
const medLease = (rows) => Math.round(med(rows.map(remainingYears).filter((y) => y !== null)));
const nearestThousand = (n) => Math.round(n / 1000) * 1000;
const thousand = (n) => money(nearestThousand(n));
const sqm = (n) => `${Number(n.toFixed(1))} m²`;
const sqft = (n) => `${num(Math.round(n * SQM_TO_SQFT))} sq ft`;
const isTerrace = (r) => /terrace/i.test(r.flat_model);

/** Town with the most rows, and how many it had. */
function busiest(rows, n) {
  const towns = new Map();
  for (const r of rows) towns.set(r.town, (towns.get(r.town) || 0) + 1);
  return [...towns].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([town, count]) => ({ town: titleCase(town), n: count }));
}

/** Towns where flats with under 60 years left had a lower median than those with 60 to 79. */
function olderCheaper(rows) {
  const [old, middle] = LEASE_BANDS;
  const inBand = (r, l) => remainingYears(r) !== null && l.test(remainingYears(r));
  let compared = 0;
  let cheaper = 0;
  for (const town of new Set(rows.map((r) => r.town))) {
    const inTown = rows.filter((r) => r.town === town);
    const [a, b] = [old, middle].map((l) => inTown.filter((r) => inBand(r, l)));
    if (Math.min(a.length, b.length) < MIN_TYPE_SALES) continue;
    compared += 1;
    if (medPrice(a) < medPrice(b)) cheaper += 1;
  }
  return { compared, cheaper };
}

// Use the dollar amounts readers see in both tables. Equal prices share a
// position, so two towns at the lowest price are followed by rank three.
export function townPriceRanks(towns) {
  const eligible = towns.filter(t => t.n >= MIN_TYPE_SALES);
  const prices = eligible.map(t => Math.round(t.med)).sort((a, b) => a - b);
  return new Map(eligible.map(t => {
    const price = Math.round(t.med);
    const rank = prices.indexOf(price) + 1;
    return [t.slug, { rank, total: prices.length, tied: prices[rank] === price }];
  }));
}

// The dedicated maisonette guide includes 5-room and Executive sales.
export function maisonetteTownPrices({ all, window12 }) {
  const recent = all.filter(r => window12.includes(r.month));
  const sales = recent.filter(r => isMaisonette(r) && Number.isFinite(priceOf(r)) && priceOf(r) > 0);
  const towns = [...new Set(recent.map(r => r.town))].map(town => {
    const tx = sales.filter(r => r.town === town);
    return {
      name: titleCase(town), slug: slug(town), n: tx.length,
      med: tx.length ? medPrice(tx) : null,
      hasModel: qualifyingModels(tx).length > 0,
    };
  });
  return {
    n: sales.length, med: sales.length ? medPrice(sales) : null,
    executive: sales.filter(r => r.flat_type === 'EXECUTIVE').length,
    fiveRoom: sales.filter(r => r.flat_type === '5 ROOM').length,
    towns, ranks: townPriceRanks(towns),
  };
}

// The all-flats figure includes types without a comparison table.
export function countOnlyNote(rows) {
  const parts = COUNT_ONLY_TYPES.map(ft => {
    const n = rows.filter(r => r.flat_type === ft).length;
    return n ? `${typeLabel(ft).toLowerCase()} flats (${num(n)} ${n === 1 ? 'sale' : 'sales'})` : '';
  }).filter(Boolean);
  return parts.length ? ` The total includes ${list(parts)}.` : '';
}

// Keep monthly registrations separate from the rolling 12-month rankings and CSV.
export function monthlyTownTables({ inWin, latestFullMonth, indexRows = [], esc }) {
  const rows = inWin.filter(r => r.month === latestFullMonth && priceOf(r) > 0 && Number.isFinite(priceOf(r)));
  if (rows.length < MIN_TYPE_SALES) return '';
  const month = monthLabel(latestFullMonth);
  function towns(sales) {
    const groups = new Map();
    for (const r of sales) {
      if (!groups.has(r.town)) groups.set(r.town, []);
      groups.get(r.town).push(r);
    }
    return [...groups].map(([town, tx]) => ({
      town: titleCase(town), slug: slug(town), n: tx.length, med: medPrice(tx),
    }));
  }
  // Mixed flat types are useful for volume, but would make a misleading price ranking.
  const all = towns(rows);
  for (const { s, town } of indexRows) {
    if (!all.some(t => t.slug === s)) all.push({ town, slug: s, n: 0, med: null });
  }
  all.sort((a, b) => b.n - a.n || a.town.localeCompare(b.town));
  const leaders = all.filter(t => t.n === all[0].n).map(t => esc(t.town));
  const most = `${list(leaders)} had the most registrations (${num(all[0].n)}${leaders.length > 1 ? ' each' : ''}).`;
  const tableFor = (page) => {
    const sales = page ? rows.filter(r => r.flat_type === page.ft) : rows;
    if (!sales.length) return '';
    const label = page ? page.type : 'All flat types';
    if (sales.length < MIN_TYPE_SALES) {
      return `    <p class="month-small"><strong>${label}</strong> · Singapore · ${num(sales.length)} ${sales.length === 1 ? 'sale' : 'sales'}. Fewer than ${MIN_TYPE_SALES} sales. <a href="${page.path}#by-town">Compare 12 months</a></p>`;
    }
    const id = page ? page.id : 'all';
    const byTown = page ? towns(sales).filter(t => t.n >= MIN_TYPE_SALES)
      .sort((a, b) => Math.round(a.med) - Math.round(b.med) || a.town.localeCompare(b.town)) : all;
    const ranks = page && townPriceRanks(byTown);
    const total = `${num(sales.length)} sales · ${money(medPrice(sales))} median`;
    if (!byTown.length) {
      return `    <p class="month-small"><strong>${label}</strong> · Singapore · ${total}. No town reached ${MIN_TYPE_SALES} sales. <a href="${page.path}#by-town">Compare 12 months</a></p>`;
    }
    const body = byTown.map(t => {
      const url = `/hdb-prices/${t.slug}/#${page ? page.id : 'town-ranks'}`;
      const rank = page ? `<td>${ranks.get(t.slug).rank}</td>` : '';
      return `<tr role="row"><th scope="row"><a href="${url}">${esc(t.town)}</a></th><td>${num(t.n)}</td><td>${t.n >= MIN_TYPE_SALES ? money(t.med) : '–'}</td>${rank}</tr>`;
    });
    return `    <details id="month-${id}">
      <summary>${label} · ${byTown.length} ${byTown.length === 1 ? 'town' : 'towns'} <span>Singapore · ${total}</span></summary>
      <div class="tbl"><table role="table" aria-label="${month} HDB resale prices by town, ${label}">
        <thead role="rowgroup"><tr role="row"><th scope="col">Town</th><th scope="col">Sales</th><th scope="col">Median</th>${page ? '<th scope="col">Rank</th>' : ''}</tr></thead>
        <tbody role="rowgroup">
${body.join('\n')}
        </tbody>
      </table></div>
    </details>`;
  };
  return `  <section id="latest-sales" tabindex="-1" aria-labelledby="latest-heading">
    <h2 id="latest-heading">HDB resale transactions in ${month}</h2>
    <p>HDB registered ${num(rows.length)} resale transactions across Singapore in ${month}. The median price was <strong>${money(medPrice(rows))}</strong>. ${most}</p>
    <p>The first table shows sales volume.${countOnlyNote(rows)} In the flat type tables, rank 1 is the lowest median. Ties share a rank. Below ${MIN_TYPE_SALES} sales, we omit the town median (–) and rank but count the sales in Singapore’s figures.</p>
    <p><span data-month-sales="${latestFullMonth}" hidden>Select an underlined sales count to see the individual flats. </span>Open a town for its 12-month prices or <a href="/neighbour-prices/#block-search">check recent sales in your block</a>.</p>
${[null, ...FLAT_TYPE_PAGES].map(tableFor).filter(Boolean).join('\n')}
  </section>`;
}

/** Match the displayed rows, including ties, price bands and the minimum sales count. */
export function townRankingsCsv(st, { url, isBasedOn, license }) {
  const columns = ['town', 'flat_type', 'rank_lowest_median', 'towns_ranked', 'tied', 'median_price_sgd',
    'p25_price_sgd', 'p75_price_sgd', 'median_lease_left_years', 'registered_sales',
    'from_month', 'through_month', 'table_row', 'hdb_source', 'licence'];
  const rows = st.towns.filter(t => st.ranks.has(t.slug)).map(t => {
    const { rank, total, tied } = st.ranks.get(t.slug);
    return [t.town, st.page.type, rank, total, tied ? 'yes' : 'no', Math.round(t.med),
      nearestThousand(t.p25), nearestThousand(t.p75), t.years, t.n, st.from, st.to,
      `${url}#town-${t.slug}`, isBasedOn, license].map(csvField).join(',');
  });
  return [columns.join(','), ...rows, ''].join('\n');
}

export const RANK_COMPARISON_CSV = 'hdb-town-rankings.csv';

export function rankComparisonLink(to, compact = false) {
  const label = compact ? 'Ranks CSV' : 'Save 3-month and 12-month town rankings (CSV)';
  const context = compact ? ` aria-label="Ranks CSV by flat type for the 3 and 12 months to ${monthLabel(to)}"` : '';
  return `<a href="/hdb-prices/${RANK_COMPARISON_CSV}" download="hdb-town-rankings-to-${to}.csv"${context}>${label}</a>`;
}

// Each period has its own pool of eligible towns. Preserve the count
// and the size of that pool even when this town cannot be ranked.
export function rankComparisonCsv({ groups, window12, url, sourceUrl, licence }) {
  const fields = ['from_month', 'registered_sales', 'median_price_sgd', 'rank_lowest_median', 'towns_ranked', 'tied'];
  const columns = ['town', 'flat_type', 'through_month', ...fields.map(f => f + '_3m'), ...fields.map(f => f + '_12m'),
    'minimum_sales_for_rank', 'town_comparison', 'hdb_source', 'licence'];
  function period(month, row, ranks) {
    const place = ranks.get(row.slug);
    return [month, row.n, place ? Math.round(row.med) : '', place?.rank ?? '',
      ranks.size, place ? (place.tied ? 'yes' : 'no') : ''];
  }
  const rows = [];
  for (const { page, latest, ranks, annualRanks } of groups) {
    const towns = [...latest].sort((a, b) => a.annual.town.localeCompare(b.annual.town));
    for (const row of towns) {
      rows.push([row.annual.town, page.type, window12[0],
        ...period(window12[2], row, ranks), ...period(window12[11], row.annual, annualRanks),
        MIN_TYPE_SALES, `${url}${row.slug}/#recent-ranks`, sourceUrl, licence].map(csvField).join(','));
    }
  }
  return [columns.join(','), ...rows, ''].join('\n');
}

export function flatTypeStats({ all, window12, page }) {
  const rows = all.filter((r) => r.flat_type === page.ft && window12.includes(r.month) && Number.isFinite(priceOf(r)));
  if (rows.length < 100) throw new Error(`too few ${page.type} sales for a Singapore page (${rows.length})`);
  const prices = rows.map(priceOf);
  const band = (label, inBand) => ({ label, n: inBand.length, med: inBand.length ? medPrice(inBand) : null, years: inBand.length ? medLease(inBand) : null, rows: inBand });
  const months = [...window12].sort();
  const byTown = [...new Set(rows.map((r) => r.town))].map((town) => {
    const inTown = rows.filter((r) => r.town === town);
    const p = inTown.map(priceOf);
    return { town: titleCase(town), slug: slug(town), n: inTown.length, prices: p, med: med(p), p25: quantile(p, 0.25), p75: quantile(p, 0.75), years: medLease(inTown) };
  }).sort((a, b) => a.med - b.med || a.town.localeCompare(b.town));
  const byPrice = [...rows].sort((a, b) => priceOf(a) - priceOf(b) || b.month.localeCompare(a.month) || address(a).localeCompare(address(b)));
  return {
    page, rows, prices, n: rows.length, med: med(prices), p25: quantile(prices, 0.25), p75: quantile(prices, 0.75),
    psf: med(rows.map((r) => priceOf(r) / (area(r) * SQM_TO_SQFT))),
    from: months[0], to: months.at(-1),
    size: { med: med(rows.map(area)), low: quantile(rows.map(area), 0.1), high: quantile(rows.map(area), 0.9) },
    towns: byTown, ranks: townPriceRanks(byTown),
    lease: LEASE_BANDS.map(({ label, test }) => band(label, rows.filter((r) => remainingYears(r) !== null && test(remainingYears(r))))),
    floors: FLOORS.map(([label, lo, hi]) => band(label, rows.filter((r) => lowFloor(r) >= lo && lowFloor(r) <= hi))),
    quarters: [0, 3, 6, 9].map((i) => band(`${monthLabel(months[i])} to ${monthLabel(months[i + 2])}`, rows.filter((r) => months.slice(i, i + 3).includes(r.month)))),
    budgets: page.budgets.map((budget) => {
      const within = rows.filter((r) => priceOf(r) <= budget);
      const half = byTown.filter((t) => t.n >= MIN_TYPE_SALES && t.prices.filter((p) => p <= budget).length * 2 >= t.n);
      return { budget, n: within.length, top: busiest(within, 1)[0], towns: half.length };
    }),
    olderCheaper: olderCheaper(rows),
    noSales: [...new Set(all.filter((r) => window12.includes(r.month)).map((r) => r.town))].filter((town) => !rows.some((r) => r.town === town)).map(titleCase).sort(),
    ...(page.kinds && {
      kinds: KINDS.map(([label, re]) => band(label, rows.filter((r) => re.test(r.flat_model)))),
      kindTowns: byTown.map((t) => ({ ...t, kinds: KINDS.slice(0, 2).map(([label, re]) => band(label, rows.filter((r) => titleCase(r.town) === t.town && re.test(r.flat_model)))) }))
        .filter((t) => t.kinds.some((x) => x.n >= MIN_TYPE_SALES)).sort((a, b) => a.town.localeCompare(b.town)),
      otherMaisonettes: all.filter((r) => window12.includes(r.month) && r.flat_type === '5 ROOM' && isMaisonette(r)).length,
      // “Adjoined flat” spans several types. Only its Executive sales belong in the totals above.
      adjoined: all.filter((r) => window12.includes(r.month) && r.flat_model === ADJOINED_MODEL && Number.isFinite(priceOf(r)) && priceOf(r) > 0),
    }),
    lowest: byPrice.slice(0, LOWEST),
    highest: byPrice.at(-1),
    highestFlat: byPrice.filter((r) => !isTerrace(r)).at(-1),
  };
}

const period = (st) => `${monthLabel(st.from)} to ${monthLabel(st.to)}`;

export function flatTypeCopy(st) {
  const { type } = st.page;
  const dollars = Math.round(st.med);
  const price = dollars < 1_000_000 && dollars % 1000 === 0 ? `$${dollars / 1000}k` : money(dollars);
  const subject = `${type.replace('room', 'Room')} HDB Resale Prices`;
  const suffix = `: ${price} Median | PropertySG`;
  // Keep the full median if the year won't fit. The description always names the month and year.
  const dated = `${subject} ${st.to.slice(0, 4)}${suffix}`;
  return {
    title: dated.length <= 60 ? dated : subject + suffix,
    desc: `The median ${type} HDB resale price in Singapore is ${money(st.med)}, from ${num(st.n)} sales to ${monthLabel(st.to)}. Compare towns, ${st.kinds ? 'maisonettes, ' : ''}lease, floor and budget.`,
    h1: `${type} HDB resale flat prices in Singapore`,
    lede: `${num(st.n)} ${type} resale flats sold from ${period(st)}, at a median price of ${money(st.med)}.`,
  };
}

/** Names of every town level with this one, so a tie is not shown as a ranking. */
const tied = (towns, t) => list(towns.filter((x) => Math.round(x.med) === Math.round(t.med)).map((x) => x.town));

function leaseText(st) {
  const { type } = st.page;
  const [old, middle, young] = st.lease;
  const parts = [];
  const newest = [young, middle].find((l) => l.n >= MIN_TYPE_SALES);
  if (!young.n) parts.push(`No ${type} flat sold with 80 years or more left.`);
  parts.push(`${type} flats with ${newest.label.toLowerCase()} left sold for a median ${money(newest.med)}. Those with under 60 years left sold for ${money(old.med)}.`);
  if (middle.n >= MIN_TYPE_SALES && old.med > middle.med) {
    const top = busiest(old.rows, 3);
    const { compared, cheaper } = st.olderCheaper;
    parts.push(newest === middle
      ? `The oldest group had the most sales in ${list(top.map((t) => t.town))}.`
      : `Flats with 60 to 79 years left sold for less than the oldest group, which had the most sales in ${list(top.map((t) => t.town))}.`);
    if (cheaper * 2 > compared) parts.push(`Within a town, the oldest flats were usually cheaper: that was so in ${cheaper} of the ${compared} towns with enough sales of both.`);
    else parts.push('Town and flat size also affect the price, so compare flats in the same town.');
  } else {
    parts.push('Newer flats are often in different towns and taller blocks, so lease is not the only reason for the gap.');
  }
  return parts.join(' ');
}

function floorText(st) {
  const low = st.floors[0];
  const high = st.floors.filter((f) => f.n >= MIN_TYPE_SALES).at(-1);
  const compare = `loors ${high.label} sold for a median ${money(high.med)}, against ${money(low.med)} for floors ${low.label}.`;
  if (high.med <= low.med) return `Higher floors did not sell for more overall: f${compare} The two groups cover different towns, so compare floors within one block or street.`;
  return `F${compare} ${high.years > low.years
    ? `The high flats were also newer, with a median ${high.years} years of lease left against ${low.years}.`
    : 'Compare flats with a similar lease, because height is not the only reason.'}`;
}

/** Executive apartments and maisonettes, for all towns and by town. */
function kindsHtml({ st, townLink, detailPaths, esc }) {
  const [flat, maisonette] = st.kinds;
  // The two models have different samples. A town may qualify in just one column.
  const models = [flat, maisonette].map(({ label }, i) => {
    const prices = st.kindTowns.map(t => ({ slug: t.slug, ...t.kinds[i] }));
    const ranks = townPriceRanks(prices);
    const first = st.kindTowns.filter(t => ranks.get(t.slug)?.rank === 1);
    const lowest = ranks.size < 2 ? '' :
      `${list(first.map(t => esc(t.town)))} ${first.length > 1 ? 'shared' : 'had'} the lowest median for Executive ${label.toLowerCase()}s (${money(first[0].kinds[i].med)}).`;
    return { ranks, lowest };
  });
  const cell = (stats, position) => {
    if (!position) return '–';
    const { rank, total, tied } = position;
    return `${money(stats.med)}<br><span class="md-note">${tied ? 'Joint rank' : 'Rank'} ${rank} of ${total}<br>${num(stats.n)} sales</span>`;
  };
  const top = busiest(maisonette.rows, 3);
  const volume = top.length > 1 && top[0].n > top[1].n
    ? ` ${esc(top[0].town)} had the most maisonette sales (${num(top[0].n)})` +
      (top[1].n === top[2]?.n ? '.' : `, then ${esc(top[1].town)} (${num(top[1].n)}).`)
    : '';
  const yishun = '/hdb-prices/yishun/maisonette/';
  return `
  <h2 id="maisonettes">Executive apartments and maisonettes</h2>
  <p>An Executive apartment is on one level and a maisonette has two. Maisonettes sold for a median ${money(maisonette.med)}, against ${money(flat.med)} for apartments.${volume}</p>
${table('Executive HDB resale prices by kind of flat', ['Kind', 'Median price', 'Lease left', 'Sales'],
    st.kinds.filter((x) => x.n).map((x) => [x.label, x.n >= MIN_TYPE_SALES ? money(x.med) : '–', `${x.years} yrs`, num(x.n)]))}
  <h3 id="executive-model-ranks">Which towns had the lowest median prices for Executive maisonettes and apartments?</h3>
  <p>${[models[1].lowest, models[0].lowest, `Each column ranks towns with at least ${MIN_TYPE_SALES} sales of that model from ${period(st)}. Rank 1 is the lowest median.`].filter(Boolean).join(' ')}</p>
${table('Executive apartment and maisonette prices by town', ['Town', 'Apartment', 'Maisonette'],
    st.kindTowns.map((t) => [townLink(t), ...t.kinds.map((stats, i) => cell(stats, models[i].ranks.get(t.slug)))]))}
  <p>A dash means fewer than ${MIN_TYPE_SALES} sales. Both columns include Premium models.${st.otherMaisonettes ? ` HDB records another ${num(st.otherMaisonettes)} maisonette sales as 5-room flats, so they are not counted here.` : ''} An executive condominium (EC) is a different type of home and is not in these figures.${detailPaths.includes(yishun) ? ` See <a href="${yishun}">every Yishun maisonette sale</a> or <a href="${yishun}#other-towns">compare all maisonette models by town</a>.` : ''}</p>`;
}

/** Compare only sales with HDB's adjoined model, regardless of the flat type or size. */
function jumboFlats(st, esc) {
  const rows = st.adjoined;
  if (!rows.length) return '';
  const within = (sales) => sales.filter((r) => priceOf(r) <= 1_000_000).length;
  const types = [...new Set(rows.map((r) => r.flat_type))].sort().map((ft) =>
    `${num(rows.filter((r) => r.flat_type === ft).length)} as ${esc(typeLabel(ft))}`);
  const towns = [...new Set(rows.map((r) => r.town))].sort().flatMap((town) => {
    const sales = rows.filter((r) => r.town === town);
    if (sales.length < MIN_MODEL_SALES) return [];
    const prices = sales.map(priceOf);
    return [[
      `<a href="/hdb-prices/${slug(town)}/#maisonettes">${esc(titleCase(town)).replace('/', '/<wbr>')}</a>`,
      money(Math.min(...prices)), money(Math.max(...prices)), `${within(sales)} of ${sales.length}`,
    ]];
  });
  const median = rows.length >= MIN_TYPE_SALES ? ` The median was <strong>${money(medPrice(rows))}</strong>.` : '';
  return `
  <h2 id="jumbo-flats">How much did jumbo HDB flats sell for?</h2>
  <p>Across Singapore, ${within(rows)} of ${num(rows.length)} jumbo flats sold for $1 million or less from ${period(st)}.${median} This comparison covers all flat types with the HDB model “${ADJOINED_MODEL}”. HDB recorded ${list(types)}.</p>${towns.length ? `
  <p style="margin-top:12px">These towns had at least ${MIN_MODEL_SALES} sales each. Choose a town to see floor areas.</p>
${table('Jumbo HDB resale prices across all flat types', ['Town', 'Lowest', 'Highest', 'Up to $1m'], towns)}` : ''}
  <h3>Who can buy a resale converted flat?</h3>
  <p>Ask the seller to look for the “ADJ” prefix in HDB’s Check Flat Details service. For a converted flat, check when the current owner bought or converted it.</p>
  <ul class="link-list">
    <li><strong>Before 1 December 2026</strong> — Eligible resale buyers, including singles, can buy it. When they resell, the next buyer must meet the family size rule below.</li>
    <li><strong>On or after 1 December 2026</strong> — Buyers need at least 5 related owners or occupiers for 114 m² or more, or at least 2 for a smaller flat. Include them in the HFE application.</li>
  </ul>
  <p>Check <a href="${CONVERSION_SCHEME}">HDB’s Conversion Scheme rules</a>. You need a valid <a href="/insights/hfe-letter-singapore-guide.html">HFE letter</a> before taking an Option to Purchase.</p>`;
}

function jumboLink(st, others) {
  const count = st.rows.filter((r) => r.flat_model === ADJOINED_MODEL).length;
  const executive = others.find((o) => o.adjoined?.length);
  if (!count || !executive) return '';
  return `
  <p>HDB recorded ${count} jumbo ${count === 1 ? 'flat' : 'flats'} in the ${st.page.type} figures. <a href="${executive.page.path}#jumbo-flats">Compare jumbo flat prices and check who can buy one</a>.</p>`;
}

const medianOrDash = (x) => (x.n >= MIN_TYPE_SALES ? money(x.med) : '–');
const thinNote = (bands) => (bands.some((x) => x.n && x.n < MIN_TYPE_SALES) ? `\n  <p>A dash means fewer than ${MIN_TYPE_SALES} sales, too few for a fair median.</p>` : '');

function twoRoomComparison(st, esc) {
  if (st.page.id !== '2-room') return '';
  const sample = twoRoomSpace(st.rows);
  if (!sample) return '<p id="space-and-lease">Some records are incomplete. Check size and lease details on the individual town pages.</p>';
  if (!sample.median) return '';
  const { area, lower, upper } = TWO_ROOM_SPACE;
  const groups = st.towns.map(t => ({
    ...t, ...twoRoomSpace(st.rows.filter(r => titleCase(r.town) === t.town)),
  })).filter(t => t.matches.length >= MIN_TYPE_SALES)
    .sort((a, b) => b.matches.length - a.matches.length || a.town.localeCompare(b.town));
  const first = sample.lowerTotal >= MIN_TYPE_SALES
    ? ` At ${money(lower)} or less, ${num(sample.lowerMatches)} of ${num(sample.lowerTotal)} sales met both conditions.`
    : '';
  const heading = `
  <h3 id="space-and-lease">Which towns had the most 2-room sales up to ${money(upper)} with at least ${area} m² and 60 years left?</h3>`;
  const national = `In Singapore, ${num(sample.comparable.length)} 2-room flats sold from ${period(st)} had at least ${area} m² and 60 years left on the lease at sale. Of these, <strong>${num(sample.matches.length)} sold for ${money(upper)} or less</strong>, at a median of ${money(sample.median)}.`;
  if (!groups.length) return `${heading}
  <p>${national} No town had ${MIN_TYPE_SALES} matching sales.</p>`;
  const count = groups[0].matches.length;
  const leaders = groups.filter(t => t.matches.length === count).map(t => esc(t.town));
  const lead = leaders.length === 1 ? `${leaders[0]} had the most qualifying sales (${num(count)}).`
    : `${list(leaders)} tied for the most with ${num(count)} sales each.`;
  const omitted = sample.matches.length - groups.reduce((sum, t) => sum + t.matches.length, 0);
  const note = omitted ? `The national total of ${num(sample.matches.length)} includes ${num(omitted)} more ${omitted === 1 ? 'sale' : 'sales'} in towns with fewer than ${MIN_TYPE_SALES} matches. ` : '';
  return `${heading}
  <p>${lead} ${national}</p>
  <div data-space-example="2-room" data-area="${area}" data-limit="${upper}">
  <p>Both counts use the same size and lease limits. The median covers only sales within budget. Floor areas are approximate.<span data-space-hint hidden> Select a count to see the sales or <a href="#budget-price">set your own budget</a>.</span></p>
${table('2-room sales with at least ' + area + ' m² and 60 years left',
    ['Town', 'All prices', 'Up to ' + money(upper), 'Median in budget'],
    groups.map(t => [
      `<a href="/hdb-prices/${t.slug}/#2-room" data-town="${t.slug}" data-total="${t.n}" data-comparable="${t.comparable.length}" data-matched="${t.matches.length}" data-median="${t.median}">${esc(t.town).replace('/', '/<wbr>')}</a>`,
      num(t.comparable.length), num(t.matches.length), money(t.median),
    ]))}
  </div>
  <p>${note}Across all sizes and leases, ${num(sample.within)} 2-room flats sold for ${money(upper)} or less.${first}</p>`;
}

// Rank sales meeting both conditions. Towns with fewer than ten matches
// still contribute to the Singapore count and median.
function threeRoomComparison(st, townLink, esc) {
  if (st.page.id !== '3-room') return '';
  const limit = 400_000;
  const within = st.rows.filter(r => priceOf(r) <= limit);
  const heading = `
  <h3 id="budget-by-lease">Which towns had the most 3-room sales up to ${money(limit)} with 60+ years left?</h3>`;
  if (within.some(r => !r.town || priceOf(r) <= 0 || remainingYears(r) === null || remainingYears(r) < 0)) {
    return heading + '<p>Some sale records are incomplete. Check the lease and price on the individual town pages.</p>';
  }
  if (!within.length) return `${heading}\n  <p>No 3-room flats sold at this price or below in Singapore from ${period(st)}.</p>`;
  const matches = within.filter(r => remainingYears(r) >= 60);
  const groups = st.towns.map(t => ({
    ...t, within: within.filter(r => slug(r.town) === t.slug).length,
    sales: matches.filter(r => slug(r.town) === t.slug),
  })).filter(t => t.sales.length >= MIN_TYPE_SALES)
    .sort((a, b) => b.sales.length - a.sales.length || a.town.localeCompare(b.town));
  const national = `In Singapore, <strong>${num(matches.length)} of ${num(within.length)}</strong> <span class="room-label">3-room</span> ${within.length === 1 ? 'flat' : 'flats'} sold for ${money(limit)} or less from ${period(st)} had at least 60 years left on the lease at sale.`;
  const median = matches.length >= MIN_TYPE_SALES ? ` The median for those ${num(matches.length)} sales was ${money(medPrice(matches))}.` : '';
  if (!groups.length) return `${heading}
  <p>${national}${median} No town had ${MIN_TYPE_SALES} sales meeting both conditions.</p>`;
  const count = groups[0].sales.length;
  const leaders = groups.filter(t => t.sales.length === count).map(t => esc(t.town));
  const lead = leaders.length === 1 ? `${leaders[0]} had the most qualifying sales (${num(count)}).`
    : `${list(leaders)} tied for the most with ${num(count)} sales each.`;
  const missing = matches.length - groups.reduce((n, t) => n + t.sales.length, 0);
  const omitted = missing ? ` The Singapore total includes ${num(missing)} more ${missing === 1 ? 'sale' : 'sales'} in towns with fewer than ${MIN_TYPE_SALES} matches.` : '';
  // Match the budget finder’s sales dialog. The two counts open different lists.
  const labels = ['Town', 'In budget', '60+ years left', 'Median, 60+ yrs'];
  const rows = groups.map(t => {
    const cells = [townLink(t), num(t.within), num(t.sales.length), money(medPrice(t.sales))];
    return `      <tr role="row" data-slug="${t.slug}" data-total="${t.n}" data-matched="${t.within}" data-long="${t.sales.length}">${cells.map((c, i) => `<td${i ? '' : ' class="l"'} role="cell" data-label="${labels[i]}">${c}</td>`).join('')}</tr>`;
  });
  return `${heading}
  <p>${lead} ${national}${median}</p>
  <div class="tbl md-table"><table class="mini" role="table" aria-label="3-room sales up to ${money(limit)} by remaining lease" data-budget-example="3-room" data-limit="${limit}">
    <thead role="rowgroup"><tr role="row">${labels.map((label, i) => `<th scope="col" role="columnheader"${i ? '' : ' class="l"'}>${label}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">
${rows.join('\n')}
    </tbody>
  </table></div>
  <p>“In budget” includes all leases. The median covers only sales in budget with 60+ years left.${omitted}</p>`;
}

// Saved table links and CSVs can outlive a town’s place in the ranking.
// Keep its fragment on the current status until it qualifies again.
function unrankedTowns(st, esc) {
  const towns = [
    ...st.towns.filter(t => !st.ranks.has(t.slug)),
    ...st.noSales.map(town => ({ town, n: 0 })),
  ].sort((a, b) => a.town.localeCompare(b.town));
  if (!towns.length) return '';
  const { type } = st.page;
  const omitted = towns.reduce((sum, t) => sum + t.n, 0);
  const totals = omitted
    ? ` The ranked towns accounted for ${num(st.n - omitted)} of Singapore’s ${num(st.n)} sales. ${omitted === 1 ? 'One sale fell' : `${num(omitted)} sales fell`} outside the ranking.`
    : '';
  const links = towns.map(({ town, n }) => {
    const label = n === 1 ? '1 sale' : `${n || 'No'} sales`;
    const id = slug(town);
    return `<a aria-description="No ${type} rank · ${period(st)}" id="town-${id}" href="/hdb-prices/${id}/#${st.page.id}">${esc(town)}<small>${label}</small></a>`;
  });
  return `
  <nav class="unranked" aria-labelledby="no-town-rank">
    <h3 id="no-town-rank">Towns without ${an(type)} ${type} rank</h3>
    <p>Each had fewer than ${MIN_TYPE_SALES} ${type} sales from ${period(st)}.${totals} Choose a town to compare flat types.</p>
    <div class="town-nav">
      ${links.join('\n      ')}
    </div>
  </nav>`;
}

// Use individual sales in the last three complete months. The annual
// comparison includes those sales, and each period has its own minimum.
export function recentTownRanks(st) {
  const recent = st.quarters.at(-1);
  if (recent.n < MIN_TYPE_SALES * 2) return null;
  const sales = new Map();
  for (const r of recent.rows) {
    const key = slug(r.town);
    if (!sales.has(key)) sales.set(key, []);
    sales.get(key).push(priceOf(r));
  }
  const towns = [...st.towns, ...st.noSales.map(town => ({ town, slug: slug(town), n: 0 }))];
  const latest = towns.map(annual => {
    const prices = sales.get(annual.slug) || [];
    return { annual, slug: annual.slug, n: prices.length, med: prices.length ? med(prices) : null };
  });
  const ranks = townPriceRanks(latest);
  if (ranks.size < 2) return null;
  return { page: st.page, to: st.to, recent, latest, ranks, annualRanks: st.ranks };
}

function periodCell({ med, n } = { n: 0 }, place, compact = false) {
  const count = n === 1 ? '1 sale' : `${num(n)} sales`;
  const price = place ? money(med) : 'Unranked';
  const rank = place ? `${place.tied ? 'Joint rank' : 'Rank'} ${place.rank} of ${place.total}<br>` : '';
  const note = rank + count;
  return price + '<br>' + (compact ? note : `<span class="md-note">${note}</span>`);
}

// Target the content inside the disclosure. Following a link from the CSV
// then opens the table natively, including when JavaScript is disabled.
export function recentRanksForTown(groups, townSlug, town, esc) {
  const comparisons = groups.filter(Boolean);
  if (!comparisons.length) return '';
  const { recent, to } = comparisons[0];
  const rows = comparisons.map(({ page, latest, ranks, annualRanks }) => {
    const row = latest.find(t => t.slug === townSlug);
    const link = `<a href="${page.path}#recent-${townSlug}">${page.type}</a>`;
    const quarter = periodCell(row, ranks.get(townSlug), true);
    const year = periodCell(row?.annual, annualRanks.get(townSlug), true);
    return `<tr><th scope="row">${link}</th><td>${quarter}</td><td>${year}</td></tr>`;
  });
  return `
  <details class="town-comparison">
    <summary>Compare 3-month and 12-month ranks in ${esc(town)}</summary>
    <p id="recent-ranks" tabindex="-1">The year to ${monthLabel(to)} includes ${recent.label}. Rank 1 is the lowest median. Ties share a rank. Ranks need at least ${MIN_TYPE_SALES} sales per flat type, town and period.</p>
    <div class="tbl"><table class="mini" aria-label="${esc(town)} prices and ranks">
    <thead><tr><th scope="col">Flat type</th><th scope="col">3 months</th><th scope="col">12 months</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>
    <p>${rankComparisonLink(to)}.</p>
  </details>`;
}

function recentTownPrices(st, townLink, esc) {
  const comparison = recentTownRanks(st);
  if (!comparison) return '';
  const { recent, latest, ranks } = comparison;
  const position = t => ranks.get(t.slug)?.rank ?? latest.length + 1;
  latest.sort((a, b) => position(a) - position(b) || a.annual.town.localeCompare(b.annual.town));
  const leaders = latest.filter(t => ranks.get(t.slug)?.rank === 1);
  const names = list(leaders.map(t => `${esc(t.annual.town)} (${num(t.n)} sales)`));
  const lowest = `${names} ${leaders.length > 1 ? 'shared' : 'had'} the lowest median among those towns at <strong>${money(leaders[0].med)}</strong>.`;
  // The national median includes every sale, even when a town has too
  // few sales to rank. It can be lower than the lowest qualifying median.
  const rankedSales = latest.reduce((total, t) => total + (ranks.has(t.slug) ? t.n : 0), 0);
  const outside = recent.n - rankedSales;
  const lower = Math.round(recent.med) < Math.round(leaders[0].med);
  const coverage = outside
    ? ` Of these, ${num(rankedSales)} were in ranked towns and ${num(outside)} in towns with fewer than ${MIN_TYPE_SALES} sales each.`
    : ' All sales were in ranked towns.';
  const { type } = st.page;
  // A target inside the disclosure opens the right row even without JavaScript.
  // Repeat the flat type and period there when the table heading is off screen.
  const townTarget = t => `<span class="price-rank recent-rank" id="recent-${t.slug}" data-flat="${type} prices to ${monthLabel(st.to)}">${townLink(t.annual)}</span>`;
  return `
  <h2 id="recent-towns" tabindex="-1">Which ${leaders.length === 1 ? 'town' : 'towns'} had the lowest median ${type} HDB resale price in the last 3 months?</h2>
  <p>From ${recent.label}, ${ranks.size} of ${latest.length} towns had at least ${MIN_TYPE_SALES} sales of <span class="room-label">${type}</span> flats. ${lowest}</p>
  <p>${lower ? '<strong>Why was the national median lower?</strong> ' : ''}Singapore’s median was ${money(recent.med)} across all ${num(recent.n)} sales.${coverage}</p>
  <details class="recent-prices">
    <summary>Compare 3-month and 12-month prices in all ${latest.length} towns</summary>
    <p>Both periods end in ${monthLabel(st.to)}. The last 3 months are part of the full year. Over 12 months, ${st.ranks.size} towns qualified. Rank 1 is the lowest median. Ties share a rank. Towns with fewer than ${MIN_TYPE_SALES} sales are unranked.</p>
${table(`${type} HDB resale prices by town over 3 and 12 months`, ['Town', '3 months', '12 months'],
    latest.map(t => [townTarget(t), periodCell(t, ranks.get(t.slug)), periodCell(t.annual, st.ranks.get(t.slug))]))}
    <p>${rankComparisonLink(st.to)} across flat types.</p>
    <p>Prices depend on the mix of flats sold. <a href="#by-town">Compare the typical remaining lease and price range over 12 months</a>.</p>
  </details>`;
}

// A single cheap sale need not be typical. Include every tie at the first
// price where one town has enough sales for the budget comparison.
function lowBudgetAnswer(st, enough, townLink) {
  const limit = Math.min(...enough.map(t => [...t.prices].sort((a, b) => a - b)[MIN_TYPE_SALES - 1]));
  if (!Number.isFinite(limit) || limit <= 0 || Math.round(limit * 100) / 100 !== limit) return '';
  const amount = '$' + limit.toLocaleString('en-SG', { maximumFractionDigits: 2 });
  const within = st.rows.filter(r => priceOf(r) <= limit);
  const towns = enough.map(t => ({ ...t, rows: within.filter(r => slug(r.town) === t.slug) }))
    .filter(t => t.rows.length >= MIN_TYPE_SALES)
    .sort((a, b) => b.rows.length - a.rows.length || a.town.localeCompare(b.town));
  const detail = towns.map(t => {
    const leases = t.rows.map(remainingYears);
    const long = leases.filter(years => years >= 60).length;
    let note = '';
    if (!leases.includes(null)) note = long ? ', including ' + num(long) + ' with at least 60 years left at sale' :
      ', all with under 60 years left at sale';
    return `${townLink(t)} had ${num(t.rows.length)}${note}.`;
  });
  return `
  <h3 id="low-budget">How common were ${st.page.type} sales at ${amount} or less?</h3>
  <p>From ${period(st)}, Singapore recorded ${num(within.length)} such sales. ${detail.join(' ')} At any lower price limit, every town had fewer than ${MIN_TYPE_SALES} sales.</p>`;
}

export function flatTypeBody({ st, others, valueCard, detailPaths, esc, finder = '' }) {
  const { type } = st.page;
  const enough = st.towns.filter((t) => t.n >= MIN_TYPE_SALES);
  const [cheapest] = enough;
  const next = enough.find((t) => Math.round(t.med) > Math.round(cheapest.med));
  const dearest = enough.at(-1);
  const townHref = (t) => {
    const detail = `/hdb-prices/${t.slug}/${st.page.id}/`;
    return detailPaths.includes(detail) ? detail : `/hdb-prices/${t.slug}/#${st.page.id}`;
  };
  const townLink = (t) => `<a href="${townHref(t)}">${esc(t.town).replace('/', '/<wbr>')}</a>`;
  const rankedTown = (t) => {
    const { rank, total, tied } = st.ranks.get(t.slug);
    return `<span class="price-rank" id="town-${t.slug}" data-flat="${type}">${townLink(t)}<br><span class="md-note">${tied ? 'Joint rank' : 'Rank'} ${rank} of ${total}</span></span>`;
  };
  const first = st.budgets[0];
  // Use the same minimum as the interactive comparison and keep ties for third.
  const ranked = enough.map(t => ({ ...t, count: t.prices.filter(p => p <= first.budget).length }))
    .filter(t => t.count >= MIN_TYPE_SALES)
    .sort((a, b) => b.count - a.count || a.town.localeCompare(b.town));
  const leaders = ranked.filter((t, i) => i < 3 || t.count === ranked[2].count);
  const leadingTowns = list(leaders.map(t => `${townLink(t)} (${num(t.count)})`));
  const recent = recentTownPrices(st, townLink, esc);
  const space = twoRoomComparison(st, esc);
  const leases = threeRoomComparison(st, townLink, esc);
  const wa = encodeURIComponent(`Hi Joe, can you check what my ${type} HDB flat could sell for? It is at Block [number], [street].`);
  const terrace = st.highest !== st.highestFlat;
  return `${valueCard}
  <nav class="town-nav" aria-label="On this page">
    <a href="#by-town">By town</a>${recent ? '\n    <a href="#recent-towns">3-month ranks</a>' : ''}
    <a href="#budget">Budget</a>${leases ? '\n    <a href="#budget-by-lease">$400k and lease</a>' : ''}${space ? '\n    <a href="#space-and-lease">Size and lease</a>' : ''}${st.kinds ? '\n    <a href="#maisonettes">Maisonettes</a>' : ''}${st.adjoined?.length ? '\n    <a href="#jumbo-flats">Jumbo flats</a>' : ''}
    <a href="#by-lease">Lease</a>
    <a href="#by-floor">Floor</a>
    <a href="#your-flat">Your flat</a>
    <a href="${st.page.csv}" download="hdb-${st.page.id}-town-rankings-${st.from}-to-${st.to}.csv" aria-label="Save ranks (CSV) for ${type} HDB resale prices by town"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>Save ranks (CSV)</a>
  </nav>
  <h2 id="by-town">${type} resale prices by town over 12 months</h2>
  <p>${esc(tied(enough, cheapest))} had the lowest median at ${money(cheapest.med)}, then ${esc(tied(enough, next))} at ${money(next.med)}. ${esc(tied(enough, dearest))} had the highest at ${money(dearest.med)}. Only towns with at least ${MIN_TYPE_SALES} sales qualify. Rank 1 is the lowest median. Ties share a rank. Choose a town for its ${type} sales.</p>
${table(`${type} HDB resale prices by town`, ['Town', 'Median price', 'Lease left', 'Sales'],
    enough.map((t) => [rankedTown(t), `${money(t.med)}<br><span class="md-note">${thousand(t.p25)} to ${thousand(t.p75)}</span>`, `${t.years} yrs`, num(t.n)]))}
  <p>The smaller figures show the middle half of sale prices, rounded to the nearest $1,000. Lease left is the median at the time of sale. <a href="${TOWNS_CSV}" download>Download the summary for all towns and flat types (CSV)</a>.</p>${unrankedTowns(st, esc)}
  <h2 id="budget">How many ${type} flats sold for ${money(first.budget)} or less?</h2>
  <p>From ${period(st)}, ${num(first.n)} of ${num(st.n)} <span class="room-label">${type}</span> resale flats in Singapore (${share(first.n, st.n)}) sold for ${money(first.budget)} or less.${leadingTowns ? ` ${leaders.length === 1 ? 'The town with the most sales was' : 'The towns with the most sales were'} ${leadingTowns}.` : ''}</p>
${table(`${type} flats sold within each budget`, ['Budget', 'Sold within it', 'Share', 'Towns'],
    st.budgets.map((b) => [money(b.budget), num(b.n), share(b.n, st.n), `${b.towns} of ${enough.length}`]))}
  <p>A town counts in the last column if at least half its sales were within budget.</p>${finder ? `
  <div id="resale-budgets">${leases}${space}${finder}
  </div>` : leases + space}
  <p${leases || space ? ' class="md-gap"' : ''}><a href="/hdb-prices/#resale-budgets">See budget examples for other flat types</a>.</p>${st.kinds ? kindsHtml({ st, townLink, detailPaths, esc }) : ''}
  <h2 id="by-lease">Prices by remaining lease</h2>
  <p>${esc(leaseText(st))}</p>
${table(`${type} HDB resale prices by remaining lease`, ['Lease left at sale', 'Median price', 'Sales'],
    st.lease.filter((l) => l.n).map((l) => [l.label, medianOrDash(l), num(l.n)]))}${thinNote(st.lease)}
  <h2 id="by-floor">Prices by floor</h2>
  <p>${esc(floorText(st))}</p>
${table(`${type} HDB resale prices by floor`, ['Floor', 'Median price', 'Lease left', 'Sales'],
    st.floors.filter((f) => f.n).map((f) => [f.label, medianOrDash(f), `${f.years} yrs`, num(f.n)]))}${thinNote(st.floors)}
  <h2 id="lowest">Lowest and highest prices</h2>
  <p>The highest ${type} price was ${money(priceOf(st.highest))} for ${terrace ? 'an HDB terrace house' : isMaisonette(st.highest) ? 'a maisonette' : 'a flat'} at ${esc(address(st.highest))}, ${esc(titleCase(st.highest.town))}.${terrace ? ` The highest for a flat in a block was ${money(priceOf(st.highestFlat))} at ${esc(address(st.highestFlat))}, ${esc(titleCase(st.highestFlat.town))}.` : ''} These were the ${LOWEST} lowest:</p>
${table(`Lowest ${type} HDB resale prices`, ['Flat', 'Price', 'Size', 'Lease left'],
    st.lowest.map((r) => [`${esc(address(r))}, ${esc(titleCase(r.town)).replace('/', '/<wbr>')}<br><span class="md-note">Floors ${floors(r)}, ${monthLabel(r.month)}</span>`, money(priceOf(r)), sqm(area(r)), `${remainingYears(r)} yrs`]))}
  <p>One low sale is not the going rate for a town.${!['4-room', '5-room'].includes(type) ? ' Before you buy an older flat, check <a href="/insights/use-cpf-buy-hdb-flat-singapore.html">how the remaining lease affects your CPF use</a>.' : ` For the lowest prices in each town over the last 6 months, see <a href="${CHEAPEST_GUIDE}">cheapest 4-room and 5-room towns</a>.`}</p>${lowBudgetAnswer(st, enough, townLink)}
  <h2 id="by-quarter">Prices over the last 12 months</h2>
${table(`${type} HDB resale prices by 3-month period`, ['Months', 'Median price', 'Sales'],
    [...st.quarters].reverse().map((q) => [q.label, money(q.med), num(q.n)]))}
  <p>These medians move with which flats happened to sell. The year-on-year figure at the top compares similar flats.</p>${recent}
  <h2 id="other-types">Compare flat types</h2>
${table('HDB resale prices in Singapore by flat type', ['Flat type', 'Median price', 'Median size', 'Sales'],
    others.map((o) => [o.page === st.page ? `<strong>${o.page.type}</strong>` : `<a href="${o.page.path}">${o.page.type}</a>`, money(o.med), sqm(o.size.med), num(o.n)]))}${st.kinds ? jumboFlats(st, esc) : jumboLink(st, others)}
  <h2 id="your-flat">What is your ${type} flat worth?</h2>
  <p>A Singapore median cannot price one flat. Start with recent sales in your own block, then compare flats with a similar floor, size and remaining lease.</p>${st.page.ft === '2 ROOM' ? `\n  <p>${SHORT_LEASE_RULE} See <a href="${HDB_SHORT_LEASE}">HDB’s rule</a>.</p>` : ''}
  <ul class="link-list">
    <li><a href="/neighbour-prices/">Check your block’s sold prices</a></li>
    <li><a href="/valuation.html">Ask Joe for a free price check</a></li>
    <li><a href="https://wa.me/6581881488?text=${wa}" target="_blank" rel="noopener" data-cta="whatsapp-flat-type-prices" data-cta-location="${st.page.id.replace('-', '_')}_flat_prices" data-lead-type="valuation">WhatsApp Joe your block and floor</a></li>
    <li><a href="/insights/how-to-sell-hdb-flat-singapore.html">See the steps to sell an HDB flat</a></li>
  </ul>
  <h3>Buying ${an(type)} ${type} flat</h3>
  <p>Get your <a href="/insights/hfe-letter-singapore-guide.html">HFE letter</a> first. Then check your repayments with the <a href="/calculator/">HDB loan calculator</a> and see which <a href="/insights/hdb-resale-grants-singapore.html">resale grants</a> you may get.</p>`;
}

export function flatTypeSchema({ st, yoy, canonical, dateModified, DATASET }) {
  const { type } = st.page;
  const q = (name, text) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } });
  const budget = st.budgets[0];
  const enough = st.towns.filter((t) => t.n >= MIN_TYPE_SALES);
  const change = yoy === null ? null : Math.abs(yoy) < 0.05 ? 'were unchanged' : `${yoy > 0 ? 'rose' : 'fell'} ${Math.abs(yoy).toFixed(1)}%`;
  return [{
    '@type': 'Dataset',
    name: `${type} HDB resale prices in Singapore, ${period(st)}`,
    description: `Median price, price range and number of ${type} HDB resale flats sold, by town, budget, remaining lease, floor and 3-month period, computed from registered resale transactions.`,
    url: canonical, license: 'https://data.gov.sg/open-data-licence', isAccessibleForFree: true, dateModified,
    temporalCoverage: `${st.from}/${st.to}`,
    spatialCoverage: { '@type': 'Place', name: 'Singapore' },
    creator: { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/' },
    isBasedOn: `https://data.gov.sg/datasets/${DATASET}/view`,
    distribution: [{ '@type': 'DataDownload', name: `${type} HDB resale price rankings by town, ${period(st)}`,
      encodingFormat: 'text/csv', contentUrl: `https://joetay.com${st.page.csv}` }],
    variableMeasured: [
      { '@type': 'PropertyValue', name: `Median ${type} resale price`, value: Math.round(st.med), unitText: 'SGD' },
      { '@type': 'PropertyValue', name: `${type} resale transactions`, value: st.n, unitText: 'count' },
    ],
  }, {
    '@type': 'FAQPage',
    mainEntity: [
      q(`How much is ${an(type)} ${type} resale flat in Singapore?`, `The median ${type} resale price was ${money(st.med)} from ${period(st)}. Half of the ${num(st.n)} sales were between ${thousand(st.p25)} and ${thousand(st.p75)}. Town medians ranged from ${money(enough[0].med)} in ${tied(enough, enough[0])} to ${money(enough.at(-1).med)} in ${tied(enough, enough.at(-1))}.`),
      q(`Can I buy ${an(type)} ${type} resale flat for ${money(budget.budget)}?`, budget.n
        ? `Some sell for that. ${num(budget.n)} of ${num(st.n)} ${type} flats (${share(budget.n, st.n)}) sold for ${money(budget.budget)} or less from ${period(st)}. ${budget.top.town} had the most, with ${num(budget.top.n)}.`
        : `None of the ${num(st.n)} ${type} flats sold from ${period(st)} went for ${money(budget.budget)} or less.`),
      q(`How big is ${an(type)} ${type} HDB flat?`, `The median size of ${type} resale flats sold from ${period(st)} was ${sqm(st.size.med)}, or about ${sqft(st.size.med)}. Eight in ten were between ${sqm(st.size.low)} and ${sqm(st.size.high)}.`),
      ...(change ? [q(`Are ${type} HDB resale prices going up?`, `${Math.abs(yoy) < HUB_FLAT_YOY ? 'Broadly flat. ' : ''}Comparing similar flats, ${type} resale prices ${change} in the 12 months to ${monthLabel(st.to)} from the 12 months before. This uses price per square foot for flats in the same town and lease group.`)] : []),
      ...(st.page.ft === '2 ROOM' ? [q('Can I sell a short-lease 2-room Flexi flat?', `No. ${SHORT_LEASE_RULE}`)] : []),
      ...(st.kinds ? [q('How much is an Executive maisonette?', `The median Executive maisonette resale price was ${money(st.kinds[1].med)} from ${period(st)}, from ${num(st.kinds[1].n)} sales. Executive apartments had a median of ${money(st.kinds[0].med)}.`)] : []),
    ],
  }];
}

// The price range under each town's median may wrap on the narrowest phones.
export const FLAT_TYPE_CSS = `${MILLION_CSS}
.tbl.md-table table.mini th{overflow-wrap:normal;word-break:normal}
/* Rows stack when space is tight. A nested scroll area would clip the
   first row's margin under the fixed header on a direct link. */
.md-table:has(.price-rank){overflow:visible}
.price-rank{display:block;scroll-margin-block:max(150px,6rem);padding-block:3px}
.price-rank:target::before{content:attr(data-flat);display:block;font-weight:700;padding-top:6px}
.md-table td .price-rank a{display:inline-flex;min-height:44px}
.md-table td .price-rank .md-note{display:block;white-space:normal;line-height:1.35;padding-bottom:7px}
.md-table tr:has(.price-rank:target){background:#eaf6ef;box-shadow:inset 4px 0 var(--emerald-text)}
html.jt-theme-dark .md-table tr:has(.price-rank:target){background:#193d51}
/* Keep the linked town and rank between the header and the cookie
   notice when rows stack. Allow long names and tied ranks to wrap. */
@container prices (max-width:20rem){
  .price-rank{scroll-margin-block-start:calc(var(--jt-header-height,84px) + 2px)}
  .md-table table.mini td:has(.price-rank:target)::before{display:none}
  .price-rank:target{display:flex;align-items:baseline;flex-wrap:wrap;column-gap:.45rem}
  .price-rank:target a{flex-basis:100%;order:-1}
  .price-rank:target br{display:none}
  .price-rank:target::before{font-size:.85em;padding-top:0}
  .md-table td .price-rank:target .md-note{padding-bottom:0}
}
@container prices (width > 20rem){
  .md-table tr:has(.price-rank:not(.recent-rank):target) td:last-child::after{content:"sales";display:block;font-size:.85em;color:var(--muted)}
  .recent-prices tr:has(.recent-rank:target) td:not(:first-child)::before{content:attr(data-label);content:attr(data-label) / "";display:block;color:var(--muted);font-size:.875em;font-weight:600}
}
#recent-towns,.recent-prices summary{scroll-margin-block:max(96px,6rem)}
#recent-towns{text-wrap:balance}
.recent-prices{margin:12px 0 24px}
.recent-prices summary{padding:12px 14px;min-height:44px;border:1px solid #bdc9cf;border-radius:10px;cursor:pointer;color:var(--emerald-text);font-weight:600;line-height:1.45}
.recent-prices summary:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.recent-prices[open] summary{margin-bottom:14px}
.recent-rank:target::before{text-wrap:balance}
.recent-prices td .md-note{white-space:normal;line-height:1.4;font-size:max(.8125rem,.85em);text-wrap:balance}
html.jt-theme-dark .recent-prices summary{border-color:#7692ab;color:#6ee7c1}
.room-label{white-space:nowrap}
#your-flat ~ p + p{margin-top:14px}
@media(max-width:360px){.tbl.md-table table.mini :is(th,td){padding-inline:5px}.tbl.md-table td .md-note{white-space:normal}}`;

export function flatTypeCss(st) {
  if (!st.noSales.length && st.ranks.size === st.towns.length) return FLAT_TYPE_CSS;
  return FLAT_TYPE_CSS + `
.unranked h3{margin:22px 0 6px;font-size:1.05rem;line-height:1.35}
.unranked .town-nav{margin-top:10px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,8rem),1fr))}
.unranked .town-nav a{flex-direction:column;justify-content:center;line-height:1.4;text-align:center;scroll-margin-block:clamp(100px,30vh,230px);overflow-wrap:anywhere}
.unranked small{font-size:.8125rem;font-weight:500;color:var(--muted)}
.unranked a:target{grid-column:1/-1;outline:3px solid var(--emerald-text);outline-offset:-2px}
.unranked a:target::after{content:attr(aria-description);font-size:.875rem}`;
}
