import { compareBudget, parseBudget, budgetCoverage, prepareBudgetRanking } from './hdb-budget.mjs';

let cached;
const number = value => value.toLocaleString('en-SG');

function townSummary(sales, { label, limit, period, minimum }) {
  const first = `${number(sales.matched)} of ${number(sales.total)} ${label} HDB flats sold for S$${number(limit)} or less across Singapore in the 12 months to ${period}.`;
  let detail = '';
  if (sales.matched) detail = sales.long ? ` Of these, ${number(sales.long)} had at least 60 years left at sale.` :
    ' None had 60 years or more left at sale.';
  if (sales.matched && !sales.towns.length) detail += ` No town recorded ${minimum} or more sales in this range.`;
  if (sales.firstLimit) detail += ` The lowest limit with at least ${minimum} sales in one town was S$${number(sales.firstLimit)}.`;
  return first + detail;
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
  dialog.querySelector('#townSalesCoverage').textContent = budgetCoverage(sales).trim();
  const table = dialog.querySelector('table');
  const document = dialog.ownerDocument;
  const body = table.tBodies[0];
  body.replaceChildren();
  const entries = [];
  for (const { slug, town, matched, long } of sales.towns) {
    const row = body.insertRow();
    const link = document.createElement('a');
    link.href = `/hdb-prices/${slug}/#${type}`;
    link.textContent = town;
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.append(link);
    const place = document.createElement('small');
    if (sales.towns.length > 1) heading.append(place);
    row.append(heading);
    row.insertCell().textContent = number(matched);
    row.insertCell().textContent = number(long);
    row.setAttribute('role', 'row');
    [...row.cells].forEach((cell, i) => cell.setAttribute('role', i ? 'cell' : 'rowheader'));
    entries.push({ tr: row, place, town, matched, long });
  }
  if (entries.length) prepareBudgetRanking({
    entries, rows: body, headings: [...table.querySelectorAll('th[data-rank]')], description: table.caption,
    action: `Towns need at least ${minimum} sales in budget. Select a town for its ${label} prices.`,
  });
  table.hidden = !entries.length;
}
