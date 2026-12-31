// Optional, loaded when a search has enough sales for a median. Only use
// the records already selected by summarise(). Never look the address up again.
import { flatModelLabel, flatTypeLabel, leaseAtSale, monthLabel, salePriceLabel } from './block-estimate-core.mjs';
import { priceCents } from './property-amount.mjs';

let stylesheet;
function styles() {
  if (!stylesheet) {
    stylesheet = new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/assets/block-sale-sample.css';
      link.onload = resolve;
      link.onerror = () => {
        link.remove();
        stylesheet = null;
        reject(new Error('Sale list styles unavailable'));
      };
      document.head.append(link);
    });
  }
  return stylesheet;
}

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function button(text, action) {
  const el = node('button', text);
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
}

function saleRow(sale, rank, middle) {
  const row = node('li');
  row.tabIndex = -1;
  const price = node('strong', salePriceLabel(sale.resale_price));
  const details = [monthLabel(sale.month)];
  if (sale.block) details.push('Blk ' + sale.block);
  const model = flatModelLabel(sale.flat_model);
  if (model) details.push(model);
  const area = Number(sale.floor_area_sqm);
  if (Number.isFinite(area) && area > 0) details.push(area + ' m²');
  if (sale.storey_range) details.push('Storeys ' + String(sale.storey_range).replace(/\s+TO\s+/i, '–'));
  row.append(node('span', String(rank), 'bss-rank'), price);
  if (middle) row.append(node('span', 'Middle price', 'bss-mark'));
  row.append(node('span', details.join(' · '), 'bss-details'));
  const lease = leaseAtSale(sale.remaining_lease);
  if (lease) row.append(node('span', lease + ' left at sale', 'bss-details'));
  return row;
}

// The rows are already sorted by registered price. Compare the exact amounts,
// never the median rounded to the nearest thousand.
function priceComparison(sales, jump) {
  const prices = sales.map(row => priceCents(String(Number(row.resale_price))));
  if (prices.includes(null)) return null;

  const box = node('details', '', 'bss-compare');
  const label = node('label', 'Asking price (S$)');
  const input = node('input');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.autocomplete = 'off';
  input.placeholder = 'e.g. 565,000';
  label.append(input);
  const fields = node('div', '', 'bss-fields');
  const answer = node('div', '', 'bss-answer');
  answer.setAttribute('role', 'status');
  answer.setAttribute('aria-atomic', 'true');
  const links = node('div', '', 'bss-nearest');

  function clear() {
    input.removeAttribute('aria-invalid');
    answer.textContent = '';
    links.textContent = '';
  }

  function revealAnswer() {
    // Move just the dialog if the counts would fall below the visible area.
    const dialog = box.closest('dialog');
    if (!dialog || !dialog.open || !box.open) return;
    const offset = answer.getBoundingClientRect().bottom - dialog.getBoundingClientRect().bottom;
    const space = Math.min(96, dialog.clientHeight * 0.15);
    if (offset + space > 0) dialog.scrollTop += Math.ceil(offset + space);
  }

  function compare() {
    clear();
    requestAnimationFrame(revealAnswer);
    const asking = priceCents(input.value);
    if (!asking) {
      input.setAttribute('aria-invalid', 'true');
      answer.textContent = 'Enter a positive price, such as 565,000 or 565k.';
      input.focus();
      return;
    }

    const below = prices.filter(price => price < asking).length;
    const same = prices.filter(price => price === asking).length;
    const counts = node('dl');
    for (const [name, count] of [['Below', below], ['Same price', same], ['Above', prices.length - below - same]]) {
      const group = node('div');
      group.append(node('dt', name), node('dd', String(count)));
      counts.append(group);
    }
    answer.append(counts);

    // An exact match goes to the first matching row. Show both prices when
    // the asking price falls halfway between two different registered prices.
    const sides = same ? [below] : [below - 1, below].filter(i => i >= 0 && i < prices.length);
    const gap = i => Math.abs(prices[i] - asking);
    const closest = Math.min(...sides.map(gap));
    links.append(node('span', same ? 'Matching price' : 'Closest to your price'));
    for (const i of sides.filter(index => gap(index) === closest)) {
      const link = button('View ' + salePriceLabel(sales[i].resale_price), () => jump(i));
      link.setAttribute('aria-label', link.textContent + ' sale, row ' + (i + 1));
      links.append(link);
    }
  }

  input.addEventListener('input', clear);
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    compare();
  });
  fields.append(label, button('Compare', compare));
  box.append(node('summary', 'Compare an asking price'), fields, answer, links,
    node('p', 'This compares past sales only. It cannot determine the HDB valuation.'));
  return box;
}

function openSales(trigger, { range, sampleSales }, road, truncated) {
  const { count, flatType, scope, startMonth, endMonth, median } = range;
  const title = `${flatTypeLabel(flatType)} · ${count} sales`;
  const dialog = node('dialog', '', 'bss');
  dialog.setAttribute('aria-label', title);
  const header = node('div', '', 'bss-top');
  const close = button('Close', () => dialog.close());
  close.autofocus = true;
  header.append(node('h2', title), close);
  const place = scope === 'block' ? 'Block ' + sampleSales[0].block + ', ' + road : 'Along ' + road;
  const intro = node('div', '', 'bss-intro');
  intro.append(
    node('p', `${place} · ${monthLabel(startMonth)} to ${monthLabel(endMonth)}`),
    node('strong', 'Median ' + salePriceLabel(median)),
    node('p', (count % 2 ? 'The middle price' : 'The average of the two middle prices') + ', rounded to the nearest $1,000.'),
  );
  if (truncated) intro.append(node('p', 'Only the loaded sales are included. Older sales may be missing.', 'bss-limit'));
  const list = node('ol');
  list.setAttribute('aria-label', 'Registered prices from lowest to highest');
  const mid = Math.floor((count - 1) / 2);
  const lastMid = Math.floor(count / 2);
  sampleSales.forEach((sale, i) => list.append(saleRow(sale, i + 1, i === mid || i === lastMid)));

  function jump(index) {
    const row = list.children[index];
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'center', behavior: 'instant' });
  }

  const comparison = priceComparison(sampleSales, jump);
  if (comparison) intro.append(comparison);
  const actions = node('div', '', 'bss-jumps');
  actions.append(button('Lowest', () => jump(0)), button('Middle', () => jump(mid)), button('Highest', () => jump(count - 1)));
  intro.append(actions);
  dialog.append(header, intro, list);
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  dialog.scrollTop = 0;
}

export async function offerSales(host, summary, road, { blockTruncated, streetTruncated }) {
  const { range, sampleSales } = summary;
  if (!range || sampleSales?.length !== range.count || range.count < 3 || sampleSales.some(sale => !sale.block)) return;
  await styles();
  if (!host.isConnected) return;
  const truncated = range.scope === 'block' ? blockTruncated : streetTruncated;
  const trigger = button(`View ${range.count} sales`, () => openSales(trigger, summary, road, truncated));
  trigger.className = 'bss-open';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-label', `${trigger.textContent} behind the ${flatTypeLabel(range.flatType)} median`);
  host.append(trigger);
}
