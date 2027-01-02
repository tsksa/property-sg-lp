// "What did flats in your block sell for?" — the estimate-first widget (JOE-392).
//
// Progressive enhancement over a plain GET form to /neighbour-prices/: without
// JavaScript the visitor still reaches the full sold-prices page. With it,
// each widget takes a block and street directly or resolves a postal code
// via OneMap, then fetches HDB resale transactions from data.gov.sg.
//
// Postal searches dispatch a bubbling `jte:valuation` event to the host page.
// A manual search only suggests HDB when the block matches. No address passes
// to the valuation form, including when the visitor is already on that page.
//
// All API data is rendered with textContent and createElement; no response is
// ever parsed as HTML.

import {
  blockAddress, normalisePostal, flatTypesByVolume, summarise, validSalesRecords, saleBudget, proceedsInput, basisLabel, groupedAmount, salePriceLabel, leaseAtSale, flatModelLabel, modelBreakdown, MEDIAN_ROUNDING_LABEL, PROCEEDS_DEFAULTS,
} from './block-estimate-core.mjs';
import { fetchSales } from './block-sales-data.mjs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const money = (n) => (Number.isFinite(n) ? salePriceLabel(Math.round(n)) : '—');
const fmtMonth = (m) => { const [y, mo] = String(m).split('-'); return MONTHS[Number(mo) - 1] ? `${MONTHS[Number(mo) - 1]} ${y}` : String(m); };
const titleCase = (s) => String(s).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bAve\b/g, 'Ave');
const flatLabel = (t) => titleCase(String(t).replace(' ROOM', '-room'));

function track(name, params) {
  try { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); } catch { /* analytics never blocks the page */ }
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const child of children.flat()) if (child) node.append(child);
  return node;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// data.gov.sg answers bursts with 429; a lookup makes up to three calls in a
// row, so back off and retry twice before giving up.
async function fetchJSON(url, timeoutMs = 12000, retries = 2) {
  for (let attempt = 0; ; attempt += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (res.status === 429 && attempt < retries) { await sleep(1500 * (attempt + 1)); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }
}

async function lookupAddress(code, suggestBlock) {
  const res = await fetch('/api/postal-address', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({postal:code, suggestBlock}), signal:AbortSignal.timeout(15000)
    });
  if (!res.ok) throw Error(res.status === 504 ? 'timeout' : 'address');
  const data = await res.json();
  if (suggestBlock && data?.suggestion && data.results?.length === 0) return { suggestion: data.suggestion };
  const r = data?.results?.[0];
  if (!r || !r.ROAD_NAME) return null;
  return { block: String(r.BLK_NO || '').trim(), road: String(r.ROAD_NAME).trim(), building: r.BUILDING && r.BUILDING !== 'NIL' ? String(r.BUILDING) : '' };
}

function salesTable({ recent, recentScope, flatType }, road, hintId) {
  // Every row is for one flat type. Name it once so floor area fits on a phone.
  const street = recentScope === 'street';
  const scope = street ? `along ${road}` : 'in your block';
  const type = flatLabel(flatType).toLowerCase();
  const label = recent.length === 1 ? `Latest ${type} sale ${scope}` : `${recent.length} most recent ${type} sales ${scope}`;
  const caption = recent.some(r => leaseAtSale(r.remaining_lease)) ? label + ' · Lease left at sale' : label;
  const head = el('tr', {}, ...['Sold', 'Storey', 'Size', 'Price'].map((h) => el('th', { scope: 'col', text: h })));
  const rows = recent.map((r) => {
    const sqm = Number(r.floor_area_sqm);
    const lease = leaseAtSale(r.remaining_lease);
    const model = flatModelLabel(r.flat_model);
    return el('tr', {},
      el('td', { text: fmtMonth(r.month) },
        street && r.block && el('span', { class: 'jte-block', text: `Blk ${r.block}` }),
        model && el('span', { class: 'jte-block', text: model }),
        lease && el('span', { class: 'jte-block', text: lease })),
      el('td', { text: String(r.storey_range || '—').replace(/\s*TO\s*/i, '–') }),
      el('td', { text: Number.isFinite(sqm) && sqm > 0 ? `${sqm} m²` : '—' }),
      el('td', { class: 'jte-num', text: salePriceLabel(r.resale_price) }),
    );
  });
  return el('div', {},
    el('p', { class: 'jte-table-hint', id: hintId, text: 'If a column is out of view, scroll sideways or use the left and right arrow keys.' }),
    el('div', { class: 'jte-table-wrap', role: 'region', 'aria-label': label, 'aria-describedby': hintId, tabindex: '0' },
      el('table', { class: 'jte-table' }, el('caption', { text: caption }), el('thead', {}, head), el('tbody', {}, rows))));
}

function proceedsPanel(defaultPrice, idPrefix, flatType, example = false, root) {
  const allowsCents = key => ['loan', 'cpf', 'legal'].includes(key);
  const parse = (key, value) => proceedsInput(value, key === 'rate', allowsCents(key));
  const id = key => `${idPrefix}-${key}`;
  const fields = {};
  const hints = {};
  const touched = new Set();
  const field = (key, label, value, help) => {
    const hint = el('p', { class: 'jte-help', id: id(key + '-help'), text: help });
    const input = el('input', { id: id(key), class: 'jte-input', type: 'text',
      inputmode: key === 'rate' || allowsCents(key) ? 'decimal' : 'numeric', autocomplete: 'off',
      required: true, value: value === null ? '' : value.toLocaleString('en-SG'),
      placeholder: value === null ? '0 if none' : null, 'aria-describedby': hint.id });
    fields[key] = input;
    hints[key] = { hint, help };
    return el('div', { class: 'jte-field' },
      el('label', { for: input.id, text: label }), input, hint);
  };
  const flat = example ? el('select', { class: 'jte-input', id: id('type') },
    el('option', { value: '4 ROOM', text: '3-room or larger' }),
    el('option', { value: '2 ROOM', text: '1- or 2-room' })) : null;
  const gst = el('input', { type: 'checkbox', checked: true, id: id('gst') });
  const out = el('output', { class: 'jte-proceeds-out', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const breakdown = el('p', { class: 'jte-help' });
  const note = el('p', { class: 'jte-help', id: id('note') });
  const panel = el('div', { class: 'jte-proceeds', role: 'group', 'aria-label': 'Estimated HDB sale proceeds' },
    example ? el('p', { class: 'jte-help', text: 'Worked example. Replace the figures with your own.' })
      : el('h4', { text: 'What would I walk away with?' }),
    !example && el('p', { class: 'jte-help', text: 'Enter your loan and CPF refund. Use 0 if none. The price and fees are examples you can change.' }),
    el('div', { class: 'jte-fields' },
      field('price', 'Sale price (S$)', defaultPrice, 'Include the full deposit in this price.'),
      field('loan', 'Loan to repay (S$)', example ? 150000 : null, 'Use the amount due at completion.'),
      field('cpf', 'CPF refund (S$)', example ? 200000 : null, 'Include accrued interest for all owners.'),
      field('rate', 'Agent commission (%)', PROCEEDS_DEFAULTS.commissionRate, 'Use your rate before GST or 0 if none. Commission rounds to the nearest dollar.'),
      field('legal', 'Legal fees (S$)', PROCEEDS_DEFAULTS.legalFees, 'Use your quote, including cents.'),
      field('deposit', 'Deposit received (S$)', example ? 5000 : 0, 'Option and exercise fees, up to $5,000.'),
      flat && el('div', { class: 'jte-field' }, el('label', { for: flat.id, text: 'HDB flat type' }), flat)),
    el('label', { class: 'jte-gst', for: gst.id }, gst, 'Add 9% GST to the commission'),
    el('p', { class: 'jte-proceeds-label', id: id('label'), text: 'Estimated net cash including deposit' }),
    out, note, breakdown,
    el('p', { class: 'jte-help' }, 'Budget only. Excludes levies, loan penalties, subsidy recovery and other outstanding charges. ',
      comparisonLink(root, example ? '#worked-sale-proceeds' : '/insights/selling-hdb-after-mop-singapore.html#worked-sale-proceeds',
        'See the worked example and CPF rules'), '.'));
  const inputs = [...Object.values(fields), gst, ...(flat ? [flat] : [])];
  out.setAttribute('for', inputs.map(input => input.id).join(' '));
  out.setAttribute('aria-labelledby', id('label'));
  out.setAttribute('aria-describedby', note.id);
  const update = () => {
    const amounts = {};
    const issues = [];
    for (const [key, input] of Object.entries(fields)) {
      const n = parse(key, input.value);
      amounts[key] = n;
      let issue = '';
      if (!Number.isFinite(n)) {
        if (key === 'rate') issue = 'Enter a rate from 0 to 10 with up to 4 decimal places.';
        else if (key === 'price') issue = 'Enter a positive sale price in whole dollars.';
        else if (allowsCents(key)) issue = 'Enter a positive amount with up to 2 decimal places, or 0 if none.';
        else issue = 'Enter whole dollars, or 0 if none.';
      } else if (key === 'price' && n === 0) {
        issue = 'Enter a sale price above $0.';
      } else if (key === 'deposit' && n > 5000) {
        issue = 'The combined deposit cannot exceed $5,000.';
      } else if (key === 'deposit' && n > amounts.price) {
        issue = 'The deposit cannot exceed the sale price.';
      }
      if (issue) issues.push(key);
      // New block searches have no loan or CPF data. Prompt without marking
      // untouched fields as errors. An explicit zero is a valid amount.
      const invalid = !!issue && (touched.has(input) || !!input.value);
      const { hint, help } = hints[key];
      input.setAttribute('aria-invalid', String(invalid));
      hint.textContent = invalid ? issue : help;
    }
    const { price, loan, cpf, rate, legal, deposit } = amounts;
    if (issues.length) {
      const missing = issues.every(key => (key === 'loan' || key === 'cpf') && !fields[key].value.trim());
      out.classList.remove('is-negative');
      out.textContent = missing ? (issues.length === 2 ? 'Enter loan and CPF refund'
        : issues[0] === 'loan' ? 'Enter loan to repay' : 'Enter CPF refund') : 'Check your figures';
      note.textContent = missing ? 'Enter 0 for any amount you do not owe.' : 'Check the highlighted fields above.';
      breakdown.textContent = '';
      return;
    }
    try {
      const r = saleBudget({ salePrice: price, outstandingLoan: loan, cpfRefund: cpf, commissionRate: rate,
        gstRate: gst.checked ? PROCEEDS_DEFAULTS.gstRate : 0, legalFees: legal, deposit, flatType: flat?.value || flatType });
      out.classList.toggle('is-negative', !!r.review || r.cash < 0);
      breakdown.textContent = `Commission${gst.checked ? ' with GST' : ''} ${salePriceLabel(r.commission)} · legal fees ${salePriceLabel(legal)} · HDB application fee ${salePriceLabel(r.hdbFee)}.`;
      if (r.review === 'loan') {
        out.textContent = 'Check the loan balance';
        note.textContent = 'The sale price is below the loan repayment. Confirm the amount needed with your lender before relying on an estimate.';
      } else if (r.review === 'cpf') {
        out.textContent = 'Check the CPF refund';
        note.textContent = 'The full CPF refund exceeds what is left after the loan. The refund depends on market value. Check with CPF and HDB before spending the deposit. Selling costs still apply.';
      } else if (r.cash < 0) {
        out.textContent = `${salePriceLabel(-r.cash)} short of selling costs`;
        note.textContent = 'The sale covers the loan and CPF refund, but leaves too little for all the fees. The deposit is already part of the price.';
      } else {
        out.textContent = salePriceLabel(r.cash);
        note.textContent = !deposit
          ? 'This includes the full sale price less the amounts above. Enter any deposit already received to see what remains.'
          : r.balance < 0
          ? `The deposit already received exceeds this net amount by ${salePriceLabel(-r.balance)}. Allow for bills still to pay.`
          : `After the ${salePriceLabel(deposit)} already received, ${salePriceLabel(r.balance)} remains in the budget. Your actual bank credit depends on when you pay the fees.`;
      }
    } catch {
      out.classList.remove('is-negative');
      out.textContent = 'Check your figures';
      note.textContent = 'Use whole dollars for the price and deposit. The sale price must be above $0. Loan, CPF and legal fees can include cents. Use 0 for no deduction. Commission must be 0–10% and the deposit cannot exceed $5,000 or the price.';
      breakdown.textContent = '';
    }
  };
  inputs.forEach(input => input.addEventListener('input', () => {
    touched.add(input);
    update();
  }));
  for (const [key, input] of Object.entries(fields)) {
    if (key === 'rate') continue;
    input.addEventListener('blur', () => {
      const n = parse(key, input.value);
      if (Number.isFinite(n)) input.value = n.toLocaleString('en-SG', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });
    });
  }
  update();
  return panel;
}

function rangeDetails({ range, sample }) {
  const prices = el('dl');
  const row = (label, text) => prices.append(el('div', {}, el('dt', { text: label }), el('dd', { text })));
  const middle = sample.middle.map(salePriceLabel);
  row('Lowest sale', salePriceLabel(sample.lowest));
  row(middle.length === 1 ? 'Middle sale' : 'Two middle sales',
    middle[0] === middle[1] ? middle[0] + ' each' : middle.join(' and '));
  row('Highest sale', salePriceLabel(sample.highest));
  const bounds = range.count === 3
    ? 'With three sales, we use the lowest and highest prices.'
    : 'The range runs from the 25th to the 75th percentile. These limits can fall between actual sale prices.';
  const median = sample.middle.length === 1
    ? 'The median is the middle price.'
    : 'The median is the average of the two middle prices.';
  return el('details', { class: 'jte-basis' },
    el('summary', { text: 'How we calculated this range' }),
    prices,
    el('p', { class: 'jte-help', text: bounds + ' ' + median }),
    el('p', { class: 'jte-help', text: 'Check the storey, condition and remaining lease before comparing flats.' }));
}

// On the valuation guide, following a comparison must keep the in-page
// estimate, COV budget and proceeds inputs available without storing them.
function comparisonLink(root, href, text) {
  if (root?.dataset?.compareInNewTab !== 'true') return el('a', { href, text });
  return el('a', { href, target: '_blank', rel: 'noopener', text: text + ' (new tab)' });
}

function renderResult(root, state) {
  const { addr, sales, flatType, postal, now = new Date() } = state;
  const result = root.querySelector('.jte-result');
  result.textContent = '';
  const roadLabel = titleCase(addr.road);
  const types = flatTypesByVolume(sales.block.length ? sales.block : sales.street, now);
  const s = summarise({ blockRecords: sales.block, streetRecords: sales.street, flatType, now });
  const idPrefix = `${root.id || 'jte'}-p`;

  const heading = el('h3', { class: 'jte-address', tabindex: '-1', text: addr.block ? `Blk ${addr.block} ${roadLabel}` : roadLabel });
  result.append(heading);
  const town = (sales.block[0] || sales.street[0])?.town;
  if (town) result.append(el('p', { class: 'jte-town', text: titleCase(town) }));
  if (sales.streetUnavailable) {
    const id = idPrefix + '-scope';
    heading.setAttribute('aria-describedby', id);
    result.append(el('p', { id, class: 'jte-help', text: 'Showing this block only. The street comparison is temporarily unavailable.' }));
  }
  const matchedBlock = sales.block.length > 0;
  if (!matchedBlock) {
    const message = postal ? 'No sales matched this block. The HDB sales below are from other blocks on the same street.'
      : 'No sales matched this block. Check the block number. The figures below cover the street.';
    result.append(el('p', { class: 'jte-help', text: message }));
  }

  if (types.length > 1) {
    result.append(el('div', { class: 'jte-types', role: 'group', 'aria-label': 'Flat type' },
      types.slice(0, 5).map((t) => el('button', {
        type: 'button', class: 'jte-type', 'aria-pressed': String(t === flatType), text: flatLabel(t),
        onclick: () => { renderResult(root, { ...state, flatType: t }); root.querySelector('.jte-address')?.focus({ preventScroll: true }); },
      }))));
  }

  if (s.range) {
    const models = modelBreakdown(s.sampleSales);
    const range = el('div', { class: 'jte-range' },
      el('p', { class: 'jte-range-label', text: `Indicative range, ${flatLabel(flatType)}` }),
      el('p', { class: 'jte-range-value', text: `${money(s.range.low)} – ${money(s.range.high)}` }),
      el('p', { class: 'jte-help', text: `${basisLabel(s.range, roadLabel)} Rounded to the nearest $1,000. Not a valuation.` }),
      models && el('p', { class: 'jte-help', text: models }),
      rangeDetails(s));
    result.append(range);
    if (window.HTMLDialogElement?.prototype.showModal) {
      import('./block-sale-sample.mjs').then(({ offerSales }) => offerSales(range, s, roadLabel, sales))
        .catch(() => {}); // The range and recent sales are already on the page.
    }
  } else {
    result.append(el('p', { class: 'jte-help', text: `Too few recent ${flatLabel(flatType)} sales here for a fair range. The latest sales are below, and Joe can value it from wider comparisons.` }));
  }
  if (sales.blockTruncated || sales.streetTruncated) result.append(el('p', { class: 'jte-help', text: 'These summaries use the latest loaded sales; older sales within the stated periods may be missing.' }));

  const stats = el('dl', { class: 'jte-stats' });
  const stat = (k, v) => stats.append(el('div', {}, el('dt', { text: k }), el('dd', { text: v })));
  if (s.range) stat(MEDIAN_ROUNDING_LABEL, money(s.range.median));
  if (s.change !== null) stat('Street change (12 months)', `${s.change > 0 ? '+' : ''}${s.change}%`);
  if (s.latest) stat('Latest sale', `${salePriceLabel(s.latest.resale_price)} · ${fmtMonth(s.latest.month)}`);
  if (stats.childElementCount) result.append(stats);
  if (s.recent.length) result.append(salesTable(s, roadLabel, `${idPrefix}-table-hint`));

  const onValuation = root.dataset?.context === 'valuation';
  const valuationBtn = postal ? el('button', {
    type: 'button', class: 'jte-primary', text: "Get Joe's valuation",
    onclick: () => {
      track('estimate_cta', { cta: 'valuation', flat_type: flatType });
      // Nearby HDB sales alone do not identify the property at this postal code.
      const detail = { postal, block: addr.block, road: addr.road,
        flatType: matchedBlock ? flatType : '', propType: matchedBlock ? 'HDB' : '', range: matchedBlock ? s.range : null };
      root.dispatchEvent(new CustomEvent('jte:valuation', { bubbles: true, detail }));
    },
  }) : el('a', {
    class: 'jte-primary', text: "Get Joe's valuation",
    href: onValuation ? '#valForm' : matchedBlock ? '/valuation.html?propType=HDB#valForm' : '/valuation.html#valForm',
    onclick: () => {
      track('estimate_cta', { cta: 'valuation', flat_type: flatType });
      if (onValuation) root.dispatchEvent(new CustomEvent('jte:valuation', {
        bubbles: true, detail: { manual: true, propType: matchedBlock ? 'HDB' : '' },
      }));
    },
  });
  let panel = null;
  const proceedsBtn = el('button', {
    type: 'button', class: 'jte-secondary', 'aria-expanded': 'false', 'aria-controls': `${idPrefix}-panel`, text: 'What would I walk away with?',
    onclick: () => {
      const open = proceedsBtn.getAttribute('aria-expanded') !== 'true';
      proceedsBtn.setAttribute('aria-expanded', String(open));
      if (open && !panel) {
        panel = proceedsPanel(s.range ? s.range.median : Number(s.latest?.resale_price) || 0, idPrefix, flatType, false, root);
        panel.id = `${idPrefix}-panel`;
        proceedsBtn.after(panel);
        track('estimate_cta', { cta: 'proceeds', flat_type: flatType });
      }
      if (panel) panel.hidden = !open;
    },
  });
  // Block sale alerts (JOE-403): offered here because the visitor has just
  // looked this block up. The card is the shared component in
  // assets/block-alert.js; without it the button is not rendered at all.
  const alertHost = el('div', { class: 'jte-alert', id: `${idPrefix}-alert`, hidden: true });
  const alertBtn = postal && window.jtBlockAlert ? el('button', {
    type: 'button', class: 'jte-secondary', 'aria-expanded': 'false', 'aria-controls': `${idPrefix}-alert`,
    text: 'Tell me when the next flat sells',
    onclick: () => {
      const open = alertBtn.getAttribute('aria-expanded') !== 'true';
      alertBtn.setAttribute('aria-expanded', String(open));
      if (open) {
        window.jtBlockAlert.mount(alertHost, { postal_code: postal, block: addr.block, street_name: addr.road, town }, { source: 'estimate' });
        track('estimate_cta', { cta: 'block_alert', flat_type: flatType });
      }
      alertHost.hidden = !open;
    },
  }) : null;
  result.append(el('div', { class: 'jte-actions' }, valuationBtn, proceedsBtn, alertBtn));
  result.append(alertHost);
  result.append(el('p', { class: 'jte-foot' },
    postal ? comparisonLink(root, `/neighbour-prices/?postal=${postal}`, 'See more sales in this block and street')
      : comparisonLink(root, '/neighbour-prices/#block-search', 'Compare other blocks on Sold Prices'), ' · ',
    el('button', { type: 'button', class: 'jte-link', text: postal ? 'Search another postal code' : 'Search another block', onclick: () => reset(root) })));
  result.append(el('p', { class: 'jte-source' }, 'HDB updates its ',
    el('a', { class: 'jte-link', href: 'https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view',
      rel: 'noopener', text: 'resale records on data.gov.sg' }),
    ' daily. More sales may appear for the current month.'));
  result.hidden = false;
  root.classList.add('has-result');
  return heading;
}

function renderPrivate(root, { addr, postal }) {
  const result = root.querySelector('.jte-result');
  result.textContent = '';
  const address = addr.building ? titleCase(addr.building) : `${addr.block ? addr.block + ' ' : ''}${titleCase(addr.road)}`;
  const heading = el('h3', { class: 'jte-address', tabindex: '-1', text: address });
  result.append(heading,
    el('p', { class: 'jte-help', text: 'No matching HDB resale records were found. This can happen for newer blocks or private properties. Check the address or ask Joe to review it.' }),
    el('div', { class: 'jte-actions' },
      el('button', {
        type: 'button', class: 'jte-primary', text: 'Ask Joe to value it',
        onclick: () => {
          track('estimate_cta', { cta: 'private_valuation' });
          root.dispatchEvent(new CustomEvent('jte:valuation', { bubbles: true, detail: { postal, block: addr.block, road: addr.road, flatType: '', propType: '', range: null } }));
        },
      }),
      el('a', { class: 'jte-secondary', href: '/condo-prices/', text: 'Condo prices by district' })),
    el('p', { class: 'jte-foot' }, el('button', { type: 'button', class: 'jte-link', text: 'Search another postal code', onclick: () => reset(root) })));
  result.hidden = false;
  root.classList.add('has-result');
  return heading;
}

function clearResult(root) {
  const result = root.querySelector('.jte-result');
  result.hidden = true;
  result.textContent = '';
  root.classList.remove('has-result');
}

function reset(root) {
  clearResult(root);
  const input = root.querySelector('.jte-form input:enabled');
  input.value = '';
  const street = root.querySelector('.jte-street:enabled');
  if (street) street.value = '';
  input.focus();
}

async function renderPulse(root) {
  const slot = root.querySelector('[data-jte-pulse]');
  if (!slot) return;
  try {
    const p = await fetchJSON('/assets/market-pulse.json', 6000, 0);
    if (!p || !Number.isFinite(p.deals) || !Number.isFinite(p.median)) return;
    slot.textContent = `${fmtMonth(p.month)}: ${groupedAmount(p.deals)} HDB flats resold, median ${money(p.median)}. Source: HDB via data.gov.sg.`;
    slot.hidden = false;
  } catch { /* the line is a nicety; the widget works without it */ }
}

// The 26 town pages and the optional valuation lookup ship a small postal
// form. Add the second method without replacing the original input or button.
// A visitor may be typing, or have submitted, while the module is loading.
function addBlockMethod(form, postal, error, inUse) {
  const id = postal.id;
  const choice = (value, text, controls) => [
    el('input', { type: 'radio', class: 'jte-sr', id: id + '-' + value, name: id + '-method',
      value, checked: value === 'block', 'aria-controls': controls, autocomplete: 'off' }),
    el('label', { for: id + '-' + value, text }),
  ];
  const methods = el('fieldset', { 'data-jte-methods': true, hidden: true },
    el('legend', { class: 'jte-sr', text: 'Search HDB sales by' }),
    choice('block', 'Block & street', id + '-fields'), choice('postal', 'Postal code', id));
  const field = (key, text, example, limit) => el('label', { class: 'jte-label', for: id + '-' + key, text },
    el('input', { class: key === 'street' ? 'jte-input jte-street' : 'jte-input', type: 'text',
      id: id + '-' + key, maxlength: limit, autocomplete: 'off', placeholder: example,
      'aria-describedby': id + '-error', required: true }));
  const fields = el('fieldset', { id: id + '-fields', 'data-jte-fields': 'block', disabled: true, hidden: true },
    el('legend', { class: 'jte-sr', text: 'Block and street' }),
    field('number', 'Block', 'e.g. 640', 6), field('street', 'Street name', 'e.g. Ang Mo Kio Ave 6', 64));
  form.querySelector('.jte-label').dataset.jteFields = 'postal';
  postal.dataset.jteFields = 'postal';
  error.id = id + '-error';
  postal.setAttribute('aria-describedby', error.id);
  // Don't move the field or button under a visitor’s finger during a slow load.
  // Restore the usual tab order when they explicitly change methods.
  if (inUse) {
    form.after(methods);
    methods.addEventListener('change', (event) => {
      form.before(methods);
      event.target.focus({ preventScroll: true });
    }, { once: true });
  } else {
    form.before(methods);
  }
  form.prepend(fields);
  return methods;
}

function mount(root) {
  if (root.dataset.jteReady === 'true') return;
  const form = root.querySelector('.jte-form');
  let input = form.querySelector('input:enabled');
  let street = form.querySelector('.jte-street:enabled');
  const button = form.querySelector('button[type="submit"]');
  const error = form.querySelector('.jte-error');
  const status = form.querySelector('.jte-status');
  const inUse = button.disabled || document.activeElement === input || document.activeElement === button ||
    input.matches?.(':active') || button.matches?.(':active');
  let methods = root.querySelector('[data-jte-methods]');
  if (!methods && ['valuation', 'estate-page'].includes(root.dataset.context) && input.name === 'postal') {
    methods = addBlockMethod(form, input, error, inUse);
  }
  const alignStart = !!methods || root.dataset.scrollOnResult === 'start';
  let generation = 0;
  let suggestionCard;
  const setError = (msg, invalid = false) => {
    suggestionCard?.remove();
    suggestionCard = null;
    error.textContent = msg;
    error.hidden = !msg;
    input.setAttribute('aria-invalid', invalid ? 'true' : 'false');
    if (street) street.setAttribute('aria-invalid', 'false');
    if (msg && alignStart && !root.hidden) error.scrollIntoView({ block: 'center' });
  };

  const unlock = () => {
    button.disabled = false;
    input.readOnly = false;
    if (street) street.readOnly = false;
    status.textContent = '';
  };

  // Keep the original postal GET form available until switching is ready.
  if (methods) {
    const choose = () => {
      const mode = methods.querySelector('input:checked').value;
      // Let visitors switch while the postal provider is slow. A response
      // from the old method must never update or unlock the new search.
      generation++;
      unlock();
      setError('');
      clearResult(root);
      for (const fields of form.querySelectorAll('[data-jte-fields]')) {
        fields.disabled = fields.hidden = fields.dataset.jteFields !== mode;
      }
      input = form.querySelector('input:enabled');
      street = form.querySelector('.jte-street:enabled');
    };
    if (inUse || location.hash === '#' + input.id || input.value || root.dataset.postal) {
      methods.querySelector('[value="postal"]').checked = true;
    }
    methods.addEventListener('change', choose);
    choose();
    methods.hidden = false;
    const fallback = root.querySelector('[data-jte-fallback]');
    if (fallback && (!inUse || root.dataset.context === 'home')) fallback.hidden = true;
    form.addEventListener('input', () => {
      if (!error.hidden || suggestionCard) setError('');
      if (root.classList.contains('has-result')) clearResult(root);
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    const current = ++generation;
    const postal = street ? '' : normalisePostal(input.value);
    const manual = street && blockAddress(input.value, street.value);
    setError('');
    // A new search replaces the last answer; never leave another block's figures on screen.
    clearResult(root);
    if (manual?.error) {
      const field = manual.field === 'block' ? input : street;
      setError(manual.error);
      field.setAttribute('aria-invalid', 'true');
      field.focus();
      return;
    }
    if (!manual && !postal) { setError('Enter a 6-digit Singapore postal code.', true); input.focus(); return; }
    if (manual) input.readOnly = street.readOnly = true;
    else {
      input.value = postal;
      if (methods) input.readOnly = true;
    }
    button.disabled = true;
    status.textContent = 'Looking up official sales…';
    track('estimate_search', { context: root.dataset.context || '' });
    try {
      const addr = manual || await lookupAddress(postal, !!methods);
      if (current !== generation) return;
      if (addr?.suggestion && methods) {
        const { offerBlock } = await import('./block-suggestion.mjs');
        if (current !== generation || input.value !== postal) return;
        suggestionCard = offerBlock(form, input, addr.suggestion, (address, search) => {
          if (current !== generation) return;
          methods.querySelector('[value="block"]').click();
          input.value = address.block;
          street.value = address.road;
          if (search) form.requestSubmit();
          else input.focus();
        });
        return;
      }
      if (!addr) { track('estimate_error', {reason:'not_found'}); setError('That postal code was not found. Check it, or WhatsApp Joe and he will pull the numbers for you.', true); return; }
      const fetched = await fetchSales(addr, fetchJSON, { allowBlockOnly: true });
      if (current !== generation) return;
      const now = new Date();
      const sales = { ...fetched, block: validSalesRecords(fetched.block, now), street: validSalesRecords(fetched.street, now) };
      let heading;
      if (!sales.block.length && !sales.street.length) {
        track('estimate_shown', { found: false, scope: 'none' });
        if (manual) {
          setError('No matching HDB sales found. Check the block and street, or try the HDB street abbreviation.');
          return;
        }
        heading = renderPrivate(root, { addr, postal });
      } else {
        const types = flatTypesByVolume(sales.block.length ? sales.block : sales.street, now);
        heading = renderResult(root, { addr, sales, flatType: types[0], postal, now });
        track('estimate_shown', { found: true, scope: sales.block.length ? 'block' : 'street', flat_type: types[0] });
      }
      status.textContent = '';
      if (root.hidden) return;
      heading.focus({ preventScroll: true });
      if (root.dataset.scrollOnResult !== 'false') {
        const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        heading.scrollIntoView({ block: alignStart ? 'start' : 'nearest', behavior: reduceMotion ? 'instant' : 'smooth' });
      }
    } catch (err) {
      if (current !== generation) return;
      const timeout = ['TimeoutError','AbortError'].includes(err.name) || err.message === 'timeout';
      const reason = timeout ? 'timeout' : err.message === 'address' ? 'address_unavailable' : 'sales_unavailable';
      track('estimate_error', { reason, context: root.dataset.context || '' });
      if (!manual && methods) {
        setError(timeout ? 'The lookup took too long.' : 'This lookup is temporarily unavailable.');
        error.append(el('button', {
          type: 'button', class: 'jte-link', text: 'Search by block and street',
          onclick: () => { methods.querySelector('[value="block"]').click(); input.focus(); },
        }), 'Or ');
      } else {
        setError(timeout ? 'The lookup took too long. Try again or ' : 'The price lookup is temporarily unavailable. You can ');
        if (!manual) error.append(comparisonLink(root, '/neighbour-prices/#block-search', 'search by block and street'), ', ');
      }
      error.append(comparisonLink(root, '/hdb-prices/', 'check prices by town'), ' or ',
        el('a', {href:'https://wa.me/6581881488', text:'WhatsApp Joe'}), '.');
    } finally {
      if (current === generation) unlock();
    }
  });

  // Keep native validation for the GET fallback until this handler can clear
  // previous results and explain invalid entries itself.
  form.noValidate = true;
  root.dataset.jteReady = 'true';
  renderPulse(root);
  const preset = normalisePostal(root.dataset.postal || '');
  if (preset && !street) { input.value = preset; form.requestSubmit(); }
}

document.querySelectorAll('[data-jt-estimate]').forEach(mount);

document.querySelectorAll('[data-jt-sale-budget]').forEach(root => {
  root.append(proceedsPanel(600000, root.id, null, true));
});
