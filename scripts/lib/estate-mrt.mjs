// The refresh joins the same twelve months of HDB sales used on each town page
// to a dated map. Only scripts/build-hdb-mrt-blocks.py needs coordinates.
import { monthLabel, quantile } from './value-card.mjs';
import { MIN_TYPE_SALES, buyerBudget, remainingYears } from './estate-sections.mjs';

const comparisonTypes = new Map([
  ['Sembawang', '4-room'], ['Jurong West', '5-room'],
  ['Queenstown', '4-room'], ['Woodlands', '4-room'],
  ['Bukit Batok', '3-room'], ['Hougang', '4-room'],
  ['Jurong East', '3-room'], ['Yishun', '3-room'],
  ['Ang Mo Kio', '3-room'], ['Bedok', '4-room'], ['Bishan', '4-room'],
  ['Choa Chu Kang', '4-room'], ['Serangoon', '4-room'],
  ['Bukit Merah', '4-room'], ['Central Area', '4-room'], ['Geylang', '4-room'],
  ['Kallang/Whampoa', '4-room'], ['Marine Parade', '4-room'],
  ['Tampines', '3-room'], ['Toa Payoh', '4-room'],
]);
const budgetStations = new Map([
  ['Sembawang', ['Sembawang', 'Canberra']],
  ['Jurong East', ['Jurong East', 'Chinese Garden']],
  ['Queenstown', ['Queenstown']],
]);
const median = values => quantile(values, 0.5);
const money = price => '$' + Math.round(price).toLocaleString('en-SG');
const blockKey = (street, number) => `${street}|${number}`;

export function mrtComparison(town, types, groups) {
  const id = comparisonTypes.get(town);
  if (!id) return null;
  const type = types.find(t => t.id === id);
  return type ? stationComparison(town, type, groups) : null;
}

// The station list and block assignments come from a separate map for each network.
export function stationComparison(town, { id, tx, limit, allowSingle = false }, groups, network = 'MRT') {
  const index = new Map();
  for (const group of groups) {
    if (group.town !== town) continue;
    for (const block of group.blocks) {
      const key = blockKey(group.street, block);
      if (index.has(key)) throw new Error(`Two ${network} assignments for ${town} ${key}`);
      index.set(key, group.station);
    }
  }

  const stations = new Map();
  for (const sale of tx) {
    const key = blockKey(sale.street_name, sale.block);
    const station = index.get(key);
    const price = Number(sale.resale_price);
    if (!station || !Number.isFinite(price) || price <= 0) continue;
    if (!stations.has(station)) stations.set(station, { blocks: new Set(), sales: [] });
    stations.get(station).blocks.add(key);
    stations.get(station).sales.push(sale);
  }
  const budget = limit ?? (network === 'MRT' && budgetStations.has(town) && comparisonTypes.get(town) === id
    ? buyerBudget(town, id) : null);
  const rows = [];
  for (const [station, { blocks, sales }] of stations) {
    if (sales.length < MIN_TYPE_SALES || blocks.size < 3) continue;
    const years = sales.map(remainingYears);
    const areas = sales.map(r => Number(r.floor_area_sqm));
    const prices = sales.map(r => Number(r.resale_price));
    const budgetYears = budget ? years.filter((_, i) => prices[i] <= budget) : [];
    rows.push({
      station, n: sales.length,
      price: median(prices),
      ...(budget ? { budget, within: budgetYears.length, lowest: Math.min(...prices) } : {}),
      ...(limit && network === 'MRT' ? {
        within60: budgetYears.every(y => Number.isInteger(y) && y >= 0 && y <= 99)
          ? budgetYears.filter(y => y >= 60).length : null,
      } : {}),
      ...(budget && (town === 'Jurong East' || town === 'Queenstown') ? { budgetYears } : {}),
      lease: years.every(y => y !== null && y >= 0) ? median(years) : null,
      area: areas.every(a => Number.isFinite(a) && a > 0) ? median(areas) : null,
    });
  }
  // A flat guide can show one station's sales. Town comparisons need two.
  if (rows.length < (allowSingle ? 1 : 2)) return null;
  rows.sort((a, b) => a.price - b.price || a.station.localeCompare(b.station));
  const slug = town.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return { town, id, slug, anchor: network.toLowerCase() + '-' + slug, rows, stationByBlock: index };
}

export function publishedStation(comparison, sale) {
  const name = comparison.stationByBlock.get(blockKey(sale.street_name, sale.block));
  return comparison.rows.some(r => r.station === name) ? name : '';
}

// Use the positions in the final date-sorted sales file so that opening
// a station shows exactly the sample used in the static comparison.
export function stationSales({ id, rows, stationByBlock }, data) {
  const stations = rows.map(({ station, n, price }) => {
    const indices = [];
    data.sales[id].forEach(([, block, street], i) => {
      if (stationByBlock.get(blockKey(data.streets[street][0], block)) === station) indices.push(i);
    });
    const medianPrice = Math.round(price);
    if (indices.length !== n || Math.round(median(indices.map(i => data.sales[id][i][6]))) !== medianPrice) {
      throw new Error(`Inconsistent ${id} sales near ${station} MRT`);
    }
    return { name: station, medianPrice, indices };
  });
  return { type: id, stations };
}

export function stationBudgetRows(comparison) {
  const names = budgetStations.get(comparison?.town);
  // A two-station comparison must still cover the whole published table.
  if (!names || (names.length === 2 && comparison.rows.length !== 2)) return null;
  const rows = names.map(name => comparison.rows.find(row => row.station === name));
  return rows.every(row => row?.budget) ? rows : null;
}

const sample = r => `<span data-ts-station="${r.station}" data-ts-total="${r.n}" data-ts-within="${r.within}" data-ts-median="${Math.round(r.price)}" data-ts-low="${r.lowest}">${r.within} of ${r.n}</span>`;

function stationBudget(a, b, latestFullMonth) {
  if (!a.budget || a.budget !== b.budget) return '';
  const lows = [a, b].filter(r => !r.within).map(r =>
    ` The lowest sale price near ${r.station} MRT was $${r.lowest.toLocaleString('en-SG')}.`);
  if (a.station === 'Jurong East') {
    const years = [...a.budgetYears, ...b.budgetYears];
    let leases = '';
    if (years.length >= MIN_TYPE_SALES && years.every(y => y !== null && y >= 0)) {
      const low = Math.min(...years), high = Math.max(...years);
      leases = ` These ${years.length} flats had ${low === high ? low : low + ' to ' + high} whole years left on the lease at sale.`;
    }
    return `
  <h3 id="jurong-east-mrt">What did 3-room flats near Jurong East and Chinese Garden MRT sell for?</h3>
  <p data-ts-limit="${a.budget}">In the 12 months to ${monthLabel(latestFullMonth)}, ${sample(a)} three-room flats near Jurong East MRT and ${sample(b)} near Chinese Garden MRT sold for <strong>${money(a.budget)} or less</strong>.${leases}${lows.join('')}</p>`;
  }
  return `
  <p data-ts-limit="${a.budget}"><strong>How many 4-room flats near each MRT station sold for ${money(a.budget)} or less?</strong> In the 12 months to ${monthLabel(latestFullMonth)}, ${sample(a)} sales within 500 m of a Sembawang MRT exit met this budget, compared with ${sample(b)} near Canberra MRT.${lows.join('')}</p>`;
}

// Compare the two named markets even when price order changes or a guide
// has only one qualifying station. Both use the same 12-month window.
export function sembawangMrtSizes(guides, paths, latestFullMonth) {
  const group = (id, name) => guides.find(g => g.page.id === id && g.rail?.network === 'MRT')
    ?.rail.rows.find(row => row.station === name);
  const five = group('5-room', 'Sembawang');
  const four = group('4-room', 'Canberra');
  if ([five, four].some(r => r?.area == null || r.lease == null)) return '';

  const gap = Math.round(five.price) - Math.round(four.price);
  const answer = gap
    ? `the median resale price for a 5-room flat near Sembawang MRT was <strong>${money(Math.abs(gap))} ${gap < 0 ? 'lower' : 'higher'}</strong> than for a 4-room flat near Canberra MRT.`
    : `both groups had the same median resale price of <strong>${money(five.price)}</strong>.`;
  const summary = (id, r) => `<p><a href="${paths[id]}#mrt-prices"><span>${id} near ${r.station} MRT</span><br><strong>${money(r.price)}</strong> (${r.n} sales)<br>${r.area} m² · ${r.lease} years left</a></p>`;
  return `
  <h3 id="sembawang-canberra">5-room near Sembawang MRT or 4-room near Canberra MRT?</h3>
  <p>In the 12 months to ${monthLabel(latestFullMonth)}, ${answer}</p>
  <div class="callouts">${summary('5-room', five)}${summary('4-room', four)}</div>
  <p>Prices, floor areas and remaining leases are medians at sale. We measured up to 500 m in a straight line from each block to the nearest MRT exit. Floor level and lease length can also affect the price.</p>`;
}

export function mrtNote(comparison, latestFullMonth, esc) {
  if (!comparison) return '';
  const { town, id, anchor, rows } = comparison;
  const link = `/hdb-prices/#${anchor}`;
  const find = name => rows.find(r => r.station === name);
  const [a, b] = stationBudgetRows(comparison) || [];
  if (town === 'Queenstown' && a) {
    const years = a.budgetYears;
    const lease = years.length >= MIN_TYPE_SALES && years.every(y => y !== null && y >= 0)
      ? ` Of those, ${years.filter(y => y >= 60).length} had at least 60 years left on the lease.` : '';
    return `
  <h3 id="queenstown-mrt">4-room sales near Queenstown MRT</h3>
  <p data-ts-limit="${a.budget}">In the 12 months to ${monthLabel(latestFullMonth)}, <b>${sample(a)}</b> flats within 500 m of an exit (straight line) sold for ${money(a.budget)} or less.${lease} <a href="${link}">Compare stations</a>.</p>`;
  }
  if (town === 'Jurong East' && a && b) {
    return `${stationBudget(a, b, latestFullMonth)}
  <p>We included sales within 500 m of an MRT exit in a straight line. The walk may be longer. The median for all 3-room sales was ${money(a.price)} near Jurong East (${a.n} sales) and ${money(b.price)} near Chinese Garden (${b.n} sales). <a href="${link}">Compare leases and see how we matched blocks to exits</a>.</p>`;
  }
  if (town === 'Sembawang' && a && b) {
    const size = a.area && a.area === b.area ? ` Both groups had a median floor area of ${a.area} sqm.` : '';
    const leases = a.lease != null && b.lease != null
      ? ` The median remaining lease was ${a.lease} years near Sembawang and ${b.lease} near Canberra.` : '';
    return `
  <h3 id="sembawang-mrt">How much is a 4-room resale flat near Sembawang MRT?</h3>
  <p>In the 12 months to ${monthLabel(latestFullMonth)}, ${a.n} four-room flats within 500 m of a Sembawang MRT exit sold for a median <strong>${money(a.price)}</strong>. Near Canberra MRT, the median was <strong>${money(b.price)}</strong> across ${b.n} sales.${size}${leases}</p>${stationBudget(a, b, latestFullMonth)}
  <p>We measured straight-line distances from the block to an exit. Walk the route from the flat before making an offer. <a href="${link}">Compare stations and see how we matched HDB, SLA and LTA data</a>.</p>`;
  }
  const pioneer = find('Pioneer'), boonLay = find('Boon Lay');
  if (town === 'Jurong West' && pioneer && boonLay) {
    return `
  <p><strong>What did 5-room flats near Pioneer and Boon Lay MRT sell for?</strong> In the 12 months to ${monthLabel(latestFullMonth)}, the median was ${money(pioneer.price)} near Pioneer (${pioneer.n} sales) and ${money(boonLay.price)} near Boon Lay (${boonLay.n} sales). We used 500 m in a straight line from an exit. <a href="${link}">Compare remaining leases and check the HDB, SLA and LTA data</a>.</p>`;
  }
  if (comparisonTypes.has(town) && !['Queenstown', 'Sembawang', 'Jurong West', 'Woodlands'].includes(town)) {
    if (rows.length > 2) {
      // Keep the note short enough for the block index even if coverage grows.
      const low = money(rows[0].price), high = money(rows.at(-1).price);
      const range = low === high ? `were all ${low}` : `ranged from ${low} to ${high}`;
      return `
  <p>Within 500 m of an MRT exit in a straight line, median ${id} prices ${range} in the 12 months to ${monthLabel(latestFullMonth)}. <a href="${link}">Compare all ${rows.length} stations</a>.</p>`;
    }
    const sales = rows.map(r => `${money(r.price)} near ${esc(r.station)} (${r.n} sales)`);
    return `
  <p>Within 500 m of an MRT exit in a straight line, median ${id} prices were ${sales.join(' and ')} in the 12 months to ${monthLabel(latestFullMonth)}. <a href="${link}">Compare remaining leases</a>.</p>`;
  }
  return `
  <p><a href="${link}">Compare ${id} resale prices and leases near MRT stations in ${town}</a>.</p>`;
}

export function mrtTables({ comparisons, latestFullMonth, accessed, DATASET, esc }) {
  if (!comparisons.length) return '';
  const fields = ['Median price', 'Sales', 'Lease left'];
  const row = r => {
    const values = [money(r.price), r.n, r.lease == null ? '–' : r.lease + ' yrs'];
    const cells = values.map((v, i) => `<td role="cell" data-mrt-label="${fields[i]}">${v}</td>`);
    return `        <tr role="row"><th scope="row" role="rowheader">${esc(r.station)}</th>${cells.join('')}</tr>`;
  };
  const tables = comparisons.map(({ town, id, slug, anchor, rows }) => `
    <h3 id="${anchor}">${esc(town)} · ${id} flats</h3>
    <p class="src">Within 500 m of an exit in a straight line · 12 months to ${monthLabel(latestFullMonth)}</p>
    <div class="tbl"><table class="mini" role="table" aria-labelledby="${anchor}">
      <thead role="rowgroup"><tr role="row">${['MRT station', ...fields].map(f => `<th scope="col" role="columnheader">${f}</th>`).join('')}</tr></thead>
      <tbody role="rowgroup">
${rows.map(row).join('\n')}
      </tbody>
    </table></div>
    <p class="src mrt-links"><a href="/hdb-prices/${slug}/#${id}">See ${id} sales across ${esc(town)}</a> <a href="#mrt-method">How we measured distance</a> <a href="#near-mrt">Choose another town</a></p>`);
  return `  <section id="near-mrt">
    <h2>How much did HDB flats near MRT stations sell for?</h2>
    <p>Compare the median resale price and remaining lease for flats within 500 m of an MRT exit in a straight line. The walk can be longer. Flat size, age and storey can also affect the price.</p>
    <nav class="town-nav" aria-label="MRT prices by town and flat type">
      ${comparisons.map(c => `<a href="#${c.anchor}">${esc(c.town)} <span>${c.id}</span></a>`).join('\n      ')}
    </nav>${tables.join('')}
    <h3 id="mrt-method">How we matched flats to stations</h3>
    <p>We matched <a href="https://data.gov.sg/datasets/${DATASET}/view">registered HDB sales</a> by town, street and block. We counted a block only when all its address points shared a postcode and had their nearest exit at the same MRT station within 500 m. We show stations with at least ${MIN_TYPE_SALES} sales across three or more blocks for the selected flat type. Lease left is the median number of whole years remaining at registration.</p>
    <p class="src">Location data accessed ${esc(accessed)} from <a href="https://data.gov.sg/datasets/d_17f5382f26140b1fdae0ba2ef6239d2f/view">HDB Property Information</a>, <a href="https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view">LTA MRT Station Exit</a> and Singapore Land Authority addresses via <a href="https://github.com/openaddresses/openaddresses/blob/master/sources/sg/countrywide.json">OpenAddresses</a>. Used under the <a href="https://data.gov.sg/open-data-licence">Singapore Open Data Licence</a> and <a href="https://www.onemap.gov.sg/legal/opendatalicence.html">SLA’s open data licence</a>.</p>
  </section>`;
}
