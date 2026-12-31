import { compareBudget, parseBudget } from './hdb-budget.mjs';

let cached;
const number = value => value.toLocaleString('en-SG');

function townSummary(sales, { label, limit, period, minimum }) {
  const first = `${number(sales.matched)} of ${number(sales.total)} ${label} HDB flats sold for S$${number(limit)} or less across Singapore in the 12 months to ${period}.`;
  if (sales.matched && !sales.towns.length) return `${first} No town recorded ${minimum} or more sales in this range.`;
  return first;
}

export async function compareTownSales(dialog, example, price, signal) {
  const { month, period, min } = example.dataset;
  const option = dialog.querySelector('select').selectedOptions[0];
  const label = option.textContent;
  const type = option.value;
  const minimum = Number(min);
  const limit = parseBudget(price);
  let source = cached;
  if (!source) {
    const response = await fetch('/hdb-prices/budget-sales.json', {
      signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw new Error('Could not load HDB sales');
    source = await response.json();
  }
  if (signal.aborted) throw new Error('Comparison cancelled');
  const sales = compareBudget(source, { month, type, count: Number(option.dataset.count), minimum, limit });
  if (!sales) {
    cached = null;
    throw new Error('The sales and calculator dates or totals differ');
  }
  cached = source;
  dialog.querySelector('#townSalesStatus').textContent = townSummary(sales, { label, limit, period, minimum });
  const table = dialog.querySelector('table');
  const document = dialog.ownerDocument;
  const body = table.tBodies[0];
  body.replaceChildren();
  table.caption.textContent = `Towns with at least ${minimum} sales in budget, most first. Select a town for its ${label} prices.`;
  for (const { slug, town, matched } of sales.towns) {
    const row = body.insertRow();
    const link = document.createElement('a');
    link.href = `/hdb-prices/${slug}/#${type}`;
    link.textContent = town;
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.append(link);
    row.append(heading);
    row.insertCell().textContent = number(matched);
  }
  table.hidden = !sales.towns.length;
}
