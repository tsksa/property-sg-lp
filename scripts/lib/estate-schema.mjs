// Dataset + FAQPage JSON-LD for the HDB estate price pages.
//
// The stat-band, per-flat-type table, and YoY figure are already rendered on
// every /hdb-prices/<town>/ page; this module turns those same numbers into
// machine-readable Dataset + FAQPage schema so search engines can answer
// "what's the median HDB price in <town>" directly instead of re-deriving it
// from prose. Nothing here is computed independently — every value is the
// same number the page shell already prints, or (townFacts) is counted from
// the same 12-month rows and printed in the page's visible FAQ.

import { monthLabel, priceMovement } from './value-card.mjs';

const LICENCE = 'https://data.gov.sg/open-data-licence';

// window12 is newest-first (see scripts/lib/estate-windows.mjs); the oldest
// entry is the start of the 12-month span. Month precision, not day: the
// day form "2025-08-01/2026-07-01" ends at the START of the newest month and
// so excludes almost all of the data it claims to describe.
const monthRange = (window12) => `${window12[window12.length - 1]}/${window12[0]}`;

const money = (n) => '$' + Math.round(n).toLocaleString('en-SG');

// Hub FAQ: the flat types compared town by town, and the minimum sales a
// town needs before its median for that type is compared.
export const HUB_FAQ_TYPES = [['2 ROOM', '2-room'], ['3 ROOM', '3-room'], ['4 ROOM', '4-room'], ['5 ROOM', '5-room'], ['EXECUTIVE', 'Executive']];
// Flat types whose "cheapest town" question the hub leaves to
// /insights/cheapest-4-room-5-room-hdb-resale-flats.html, so two pages on the
// site do not answer the same question over different windows.
export const HUB_CHEAPEST_SKIP = ['4 ROOM', '5 ROOM'];
// Below this like-for-like change (in %), the "going down" answer leads with
// "Broadly flat." rather than a Yes or No.
export const HUB_FLAT_YOY = 2;
export const HUB_MIN_TYPE_SALES = 10;
const listJoin = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/**
 * Title case for the dataset's all-caps towns, streets and flat types, shared by
 * the town pages' tables and townFacts so the FAQ spells a street the same way.
 * Not after an apostrophe ("QUEEN'S RD" is "Queen's Rd"), and a letter suffix on
 * a number stays a capital ("LOR 1A TOA PAYOH" is "Lor 1A Toa Payoh").
 */
export const titleCase = (s) =>
  s.toLowerCase()
    .replace(/(?<!')\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\b(\d+)([a-z])\b/g, (_, digits, letter) => digits + letter.toUpperCase());

// Keep the count of registrations separate from their public descriptions.
// Two sales in one block can share the same storey range and month.
export function sharedSaleLocations(sales, showType = false) {
  const blocks = new Map();
  const ordered = [...sales].sort((a, b) => a.month.localeCompare(b.month) ||
    a.street_name.localeCompare(b.street_name) || a.block.localeCompare(b.block));
  for (const r of ordered) {
    const block = `Blk ${r.block} ${titleCase(r.street_name)}`;
    const type = showType ? titleCase(r.flat_type).replace(' Room', '-room') + ', ' : '';
    const key = block + '|' + type;
    if (!blocks.has(key)) blocks.set(key, { block, type, dates: new Set() });
    const floors = r.storey_range.replace(/\b0(\d)/g, '$1').replace(' TO ', '–');
    blocks.get(key).dates.add(`${floors} in ${monthLabel(r.month)}`);
  }
  return listJoin(Array.from(blocks.values(), ({ block, type, dates }) =>
    `${block} (${type}storeys ${listJoin([...dates])})`));
}

/**
 * Town facts for the FAQ, counted from the same 12-month records as the page.
 *
 * JOE-448: with town names and numbers masked, 99.9% of the town pages' prose
 * sentences appeared on 3 or more town pages, and the FAQ restated the value card. These answers are counted per town from
 * the data.gov.sg rows the page already cites — no estimates, no generated prose.
 *
 * @param {object[]} inWin    the town's records in the 12-month window
 */
export function townFacts(inWin) {
  const byStreet = new Map();
  for (const r of inWin) byStreet.set(r.street_name, (byStreet.get(r.street_name) || 0) + 1);
  // The top 3, plus any street tied with the third (up to 5), so a tie is never
  // broken silently by alphabetical order.
  const ranked = [...byStreet].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const cutoff = ranked[2]?.[1];
  const topStreets = ranked
    .filter(([, sales], i) => i < 3 || (sales === cutoff && i < 5))
    .map(([street, sales]) => ({ street: titleCase(street), sales }));

  // Keep the most recent example and every sale at the same recorded price.
  const top = inWin.reduce((best, r) => {
    if (!best) return r;
    const diff = Number(r.resale_price) - Number(best.resale_price);
    return diff > 0 || (diff === 0 && r.month > best.month) ? r : best;
  }, null);
  const highest = top && {
    price: Number(top.resale_price),
    flatType: titleCase(top.flat_type),
    block: top.block,
    street: titleCase(top.street_name),
    storeyRange: top.storey_range.toLowerCase().replace(/\b0(\d)/g, '$1'), // "07 TO 09" -> "7 to 9"
    month: top.month,
  };
  const highestSales = highest ? inWin.filter(r => Number(r.resale_price) === highest.price) : [];
  return { topStreets, highest, highestSales };
}

/** Dataset + FAQPage nodes for a single town page. */
export function buildTownSchema({ t, canonical, generatedAt, window12, cur, yoy, DATASET, API, facts = null, types = [], dateModified = null, rentDataset = null }) {
  const sourceUrl = `https://data.gov.sg/datasets/${DATASET}/view`;
  // Pages that show the rental section also draw on HDB's Renting Out of Flats dataset.
  const basedOn = rentDataset ? [sourceUrl, `https://data.gov.sg/datasets/${rentDataset}/view`] : sourceUrl;

  const dataset = {
    '@type': 'Dataset',
    name: `${t} HDB resale prices — 12-month dataset`,
    description: `Median resale price, price per square foot, and transaction count for ${t} HDB flats, computed from ${cur.n} registered resale transactions in the 12 months to ${generatedAt}.`,
    url: canonical,
    license: LICENCE,
    isAccessibleForFree: true,
    ...(dateModified ? { dateModified } : {}),
    temporalCoverage: monthRange(window12),
    spatialCoverage: {
      '@type': 'Place',
      name: t,
      address: { '@type': 'PostalAddress', addressLocality: t, addressCountry: 'SG' },
    },
    // The medians are PropertySG's own calculation; isBasedOn names the official data.
    creator: { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/' },
    isBasedOn: basedOn,
    variableMeasured: [
      { '@type': 'PropertyValue', name: 'Median resale price', value: Math.round(cur.med), unitText: 'SGD' },
      { '@type': 'PropertyValue', name: 'Median price per square foot', value: Math.round(cur.psf), unitText: 'SGD per square foot' },
      { '@type': 'PropertyValue', name: 'Transaction count', value: cur.n, unitText: 'count' },
    ],
  };

  const yoyText = yoy === null
    ? `There isn't enough data to compare like with like across the two years in ${t}, so no year-on-year change is given.`
    : `${priceMovement(`HDB resale prices in ${t}`, yoy)} over the past year. This compares the median price per square foot of the same flat types and lease ages in the 12 months to ${generatedAt} against the prior 12 months, so a year when more newer flats sold does not count as a price rise.`;

  const question = (name, text) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } });
  const medianQ = question(
    `What is the median HDB resale price in ${t}?`,
    `The median HDB resale price in ${t} is ${money(cur.med)}, based on ${cur.n} registered transactions in the 12 months to ${generatedAt}.`,
  );
  const yoyQ = question(`Have HDB prices in ${t} gone up or down over the past year?`, yoyText);

  // Without facts, the original three questions. With them, the psf question
  // (which only repeats the value card) gives way to two counted from this
  // town's own sales; the year-on-year answer stays third.
  let mainEntity = [
    medianQ,
    question(
      `What is the median price per square foot (psf) for HDB flats in ${t}?`,
      `The median price is $${Math.round(cur.psf)} psf across all flat types, based on transactions in the 12 months to ${generatedAt}.`,
    ),
    yoyQ,
  ];
  if (facts?.topStreets?.length && facts.highest) {
    const streets = facts.topStreets.map(({ street, sales }) => `${street} (${sales} ${sales === 1 ? 'sale' : 'sales'})`);
    const h = facts.highest;
    const article = /^[aeiou]/i.test(h.flatType) ? 'an' : 'a';
    mainEntity = [
      medianQ,
      question(
        `Which streets in ${t} have the most HDB resale sales?`,
        `In the 12 months to ${generatedAt}, the streets in ${t} with the most HDB resale transactions were ${listJoin(streets)}, out of ${cur.n} sales in the town.`,
      ),
      yoyQ,
      question(
        `What was the highest HDB resale price in ${t} in the last 12 months?`,
        facts.highestSales?.length > 1
          ? `In the 12 months to ${monthLabel(generatedAt)}, ${facts.highestSales.length} of ${cur.n.toLocaleString('en-SG')} sales in ${t} shared the top price of ${money(h.price)}. They were at ${sharedSaleLocations(facts.highestSales, true)}.`
          : `${money(h.price)}, for ${article} ${h.flatType} flat at Blk ${h.block} ${h.street}, storeys ${h.storeyRange}, sold in ${h.month}. It is the highest of ${cur.n} registered resale transactions in ${t} in the 12 months to ${generatedAt}.`,
      ),
    ];
  }

  // JOE-469: one question per flat type with enough sales, phrased the way
  // people search ("how much is a 3-room resale flat in Tampines in 2026").
  // The answer quotes the same median, range and count as the flat-type section.
  const year = generatedAt.slice(0, 4);
  const k1000 = (v) => money(Math.round(v / 1000) * 1000);
  for (const s of types) {
    const label = s.label;
    mainEntity.push(question(
      `How much is ${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label} resale flat in ${t} in ${year}?`,
      `In the 12 months to ${generatedAt}, ${label} resale flats in ${t} sold for a median ${money(s.med)} across ${s.n} sales. Half sold between ${k1000(s.p25)} and ${k1000(s.p75)}.`,
    ));
  }

  const faq = { '@type': 'FAQPage', mainEntity };

  return [dataset, faq];
}

/** Dataset + FAQPage nodes for the /hdb-prices/ hub page. */
export function buildHubSchema({ canonical, generatedAt, indexRows, DATASET, API, singapore = null, dateModified = null,
  window12, csvUrl, rankCsvUrl }) {
  const sourceUrl = `https://data.gov.sg/datasets/${DATASET}/view`;
  const totalTx = indexRows.reduce((sum, r) => sum + r.n, 0);
  const period = `the 12 months to ${monthLabel(generatedAt)}`;
  const high = Math.max(...indexRows.map(r => Math.round(r.med)));
  const highest = indexRows.filter(r => Math.round(r.med) === high);
  const withSales = (rows) => listJoin(rows.map(r => `${r.town} (${r.n.toLocaleString('en-SG')} sales)`));

  const dataset = {
    '@type': 'Dataset',
    name: 'HDB resale prices by town — 12-month medians',
    description: `Median HDB resale prices for ${indexRows.length} Singapore towns, computed from ${totalTx.toLocaleString('en-SG')} registered resale transactions in the 12 months to ${generatedAt}.`,
    url: canonical,
    license: LICENCE,
    isAccessibleForFree: true,
    ...(window12 ? { temporalCoverage: monthRange(window12) } : {}),
    ...(csvUrl ? { distribution: [
      { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: csvUrl },
      ...(rankCsvUrl ? [{ '@type': 'DataDownload', name: '3-month and 12-month town rankings by flat type',
        encodingFormat: 'text/csv', contentUrl: rankCsvUrl }] : []),
    ] } : {}),
    ...(dateModified ? { dateModified } : {}),
    // The medians are PropertySG's own calculation; isBasedOn names the official data.
    creator: { '@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', name: 'PropertySG', url: 'https://joetay.com/' },
    isBasedOn: sourceUrl,
    variableMeasured: [
      { '@type': 'PropertyValue', name: 'Town count', value: indexRows.length, unitText: 'count' },
      { '@type': 'PropertyValue', name: 'Total 12-month transaction count', value: totalTx, unitText: 'count' },
    ],
  };

  const faq = {
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'How many HDB towns does this cover?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: `${indexRows.length} towns across Singapore, each with a 12-month resale median computed from official transactions.`,
        },
      },
      {
        '@type': 'Question',
        name: 'Where does this HDB resale price data come from?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: "The Housing & Development Board's official HDB Resale Flat Prices dataset, published via data.gov.sg under the Singapore Open Data Licence v1.0.",
        },
      },
      {
        '@type': 'Question',
        name: 'Where was the highest median HDB resale price?',
        acceptedAnswer: { '@type': 'Answer', text: `${withSales(highest)} ${highest.length > 1 ? 'shared' : 'had'} the highest median at ${money(high)} in ${period}. This covers all flat types. The mix of flats varies by town.` },
      },
    ],
  };

  // JOE-469: "Which town has the lowest median?" answered across all flat
  // types, so a town of mostly 3-room flats looked cheapest although its
  // 4-room flats were not. Answer per flat type instead, among towns with at
  // least HUB_MIN_TYPE_SALES sales of that type. 4-room and 5-room are left to
  // the insights article (HUB_CHEAPEST_SKIP); the hub links it instead.
  const question = (name, text) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } });
  for (const [ft, label] of HUB_FAQ_TYPES) {
    if (HUB_CHEAPEST_SKIP.includes(ft)) continue;
    // Equal displayed dollars share a rank, including at the next distinct price.
    const ranked = indexRows
      .filter(r => r.types?.[ft]?.n >= HUB_MIN_TYPE_SALES)
      .map(r => ({ town: r.town, med: Math.round(r.types[ft].med), n: r.types[ft].n }))
      .sort((a, b) => a.med - b.med || a.town.localeCompare(b.town));
    if (ranked.length < 2) continue;
    const low = ranked[0].med;
    const first = ranked.filter(r => r.med === low);
    const nextPrice = ranked[first.length]?.med;
    const next = ranked.filter(r => r.med === nextPrice);
    const following = next.length ? ` ${listJoin(next.map(r => r.town))} followed at ${money(nextPrice)}.` : '';
    faq.mainEntity.push(question(
      `Which towns had the lowest median prices for ${label} HDB flats?`,
      `${withSales(first)} ${first.length > 1 ? 'shared' : 'had'} the lowest median resale price for ${label} flats at ${money(low)} in ${period}.${following} We compared ${ranked.length} towns, each with at least ${HUB_MIN_TYPE_SALES} sales of this flat type.`,
    ));
  }

  if (singapore) {
    const year = generatedAt.slice(0, 4);
    const byType = HUB_FAQ_TYPES.filter(([ft]) => singapore.types?.[ft]).map(([ft, label]) => `${money(singapore.types[ft].med)} for ${label} flats`);
    faq.mainEntity.splice(2, 0, question(
      'What is the median HDB resale price in Singapore?',
      `Singapore’s median HDB resale price was ${money(singapore.med)} across ${singapore.n.toLocaleString('en-SG')} sales in ${period}.${byType.length ? ` The median was ${listJoin(byType)}.` : ''}`,
    ));
    faq.mainEntity.splice(3, 0, question(
      `Are HDB resale prices going down in ${year}?`,
      singapore.yoy === null
        ? `There isn't enough data to compare like with like across the two years, so no year-on-year change is given.`
        : `${Math.abs(singapore.yoy) < HUB_FLAT_YOY ? 'Broadly flat' : singapore.yoy < 0 ? 'Yes' : 'No'}. ${priceMovement('HDB resale prices across Singapore', singapore.yoy)} in ${period} compared with the 12 months before. This compares the median price per square foot of the same flat types and lease ages in each town, and describes past sales, not a forecast.`,
    ));
  }

  if (csvUrl) {
    faq.mainEntity.push(question(
      'How are HDB towns ranked by resale price?',
      `Rank 1 goes to the town with the lowest median price for that flat type in ${period}. A town needs at least ${HUB_MIN_TYPE_SALES} sales of that type. Medians that match to the nearest dollar share a rank. If two towns tie for first, the next town ranks third.`,
    ));
    faq.mainEntity.push(question(
      'Can I download HDB resale prices by town and flat type?',
      `Yes. Choose Prices CSV above the table for all ${indexRows.length} towns and a separate Singapore summary. The file covers 12 months. It gives median prices for 2-room to 5-room and Executive flats, plus sales counts for all seven flat types, including 1-room and multi-generation flats. Below ${HUB_MIN_TYPE_SALES} sales, the file shows the count and leaves the median blank. Exclude the Singapore row when adding town totals.${rankCsvUrl ? ' Choose Ranks CSV for the 3-month and 12-month rankings by flat type.' : ''}`,
    ));
  }
  return [dataset, faq];
}

/**
 * Visible rendering of a FAQPage node.
 *
 * Google requires content marked up with FAQPage to be visible to the user on
 * the page; JSON-LD-only Q&A risks a manual action for spammy structured data.
 * Rendering straight from the same node the schema emits means the visible text
 * and the markup cannot drift apart.
 */
export function faqHtml(faqNode, esc) {
  const items = faqNode.mainEntity
    .map((q) => `      <details class="faq-item"><summary>${esc(q.name)}</summary><p>${esc(q.acceptedAnswer.text)}</p></details>`)
    .join('\n');
  return `  <h2>Common questions</h2>
  <div class="faq">
${items}
  </div>`;
}
