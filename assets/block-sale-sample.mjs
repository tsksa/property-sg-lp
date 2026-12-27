// Optional, loaded when a search has enough sales for a median. Only use
// the records already selected by summarise(). Never look the address up again.
import { flatTypeLabel, monthLabel, salePriceLabel } from './block-estimate-core.mjs';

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
  const area = Number(sale.floor_area_sqm);
  if (Number.isFinite(area) && area > 0) details.push(area + ' m²');
  if (sale.storey_range) details.push('Storeys ' + String(sale.storey_range).replace(/\s+TO\s+/i, '–'));
  row.append(node('span', String(rank), 'bss-rank'), price);
  if (middle) row.append(node('span', 'Middle price', 'bss-mark'));
  row.append(node('span', details.join(' · '), 'bss-details'));
  return row;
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
