import { findProjects, validDirectory } from './condo-districts.mjs';
import { hasProjectName, sizeBand } from './condo-projects.mjs';
import { areaThousandths, dollars, listingRates } from './listing-comparison.mjs';
import { priceCents } from './property-amount.mjs';

const districts = new Set(Array.from({ length: 28 }, (_, index) => index + 1));
const month = new Intl.DateTimeFormat('en-SG', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export function condoDirectory(data) {
  if (typeof data?.period !== 'string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(data.period) ||
      !Array.isArray(data.projects) || !data.projects.length ||
      !validDirectory(data, data.period, data.projects.length, districts)) return null;
  const [year, end] = data.period.split('-').map(Number);
  const startLabel = month.format(Date.UTC(year, end - 12, 1));
  const endLabel = month.format(Date.UTC(year, end - 1, 1));
  const projects = data.projects.filter(p => hasProjectName(p.project));
  if (!projects.length) return null;
  return { projects, period: startLabel + ' to ' + endLabel };
}

// Compare against the two published medians separately. Do not infer the
// size of a typical unit by dividing one median by the other.
export function compareCondo(project, input) {
  const rates = listingRates(input);
  if (!rates) return null;
  function difference(value, median) {
    const gap = value - BigInt(median) * 100n;
    if (!gap) return 'matches';
    return 'is ' + dollars(gap < 0n ? -gap : gap) + (gap < 0n ? ' below' : ' above');
  }
  return {
    rate: dollars(rates.perSqft) + ' per sq ft',
    text: 'Your asking price ' + difference(rates.cents, project.price) + ' the project median. ' +
      'Your price per sq ft ' + difference(rates.perSqft, project.psf) + ' the published median per sq ft.',
  };
}

// A project spans many sizes. A district spans many projects. Never use one
// median to fill a gap in the other, including with an older directory.
export function districtComparison(sizes, district, area, unit) {
  const size = areaThousandths(area);
  if (!size || !['sqft', 'sqm'].includes(unit)) return null;
  const { label } = sizeBand(size / 1000, unit);
  const group = sizes?.[district]?.[label];
  const title = 'District ' + Number(district) + ' · ' + label;
  if (!group || group.sales < 5 || ![group.price, group.psf, group.sales].every(n => Number.isSafeInteger(n) && n > 0)) {
    return { title, text: 'No median available here for this size. Check the district table.' };
  }
  const money = value => 'S$' + value.toLocaleString('en-SG');
  return {
    title,
    text: 'The median was ' + money(group.price) + ' across ' + group.sales.toLocaleString('en-SG') +
      ' resales in this size range. The median per sq ft was ' + money(group.psf) + '.',
  };
}

export async function setupComparison(root) {
  const response = await fetch('/condo-prices/projects.json', { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Project prices unavailable');
  const directory = await response.json();
  const data = condoDirectory(directory);
  if (!data) throw new Error('Invalid project directory');

  const get = id => root.querySelector('#cv-' + id);
  const search = get('search');
  const status = get('status');
  const options = get('options');
  const selection = get('selection');
  const price = get('price');
  const area = get('area');
  const unit = get('unit');
  const answer = get('answer');
  let selected;
  const money = number => 'S$' + number.toLocaleString('en-SG');

  function clearAnswer() {
    answer.replaceChildren();
    for (const field of [price, area]) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    }
  }

  function select(project) {
    selected = project;
    search.value = project.project;
    options.replaceChildren();
    status.textContent = '';
    get('name').textContent = project.project;
    get('period').textContent = 'D' + project.district + ' · ' + project.street + ' · ' + data.period;
    get('median').textContent = money(project.price);
    get('psf').textContent = money(project.psf);
    get('sample').textContent = project.sales + (project.sales === 1 ? ' resale caveat.' : ' resale caveats.') +
      (project.sales < 5 ? ' With so few sales, one unusual home can move the median.' : '');
    get('source').href = '/condo-prices/d' + project.district + '/#' + project.id;
    selection.hidden = false;
    get('name').focus();
  }

  function list() {
    selected = null;
    selection.hidden = true;
    price.value = area.value = '';
    unit.value = 'sqft';
    clearAnswer();
    options.replaceChildren();
    const query = search.value.trim();
    if (!query) {
      status.textContent = '';
      return;
    }
    const matches = findProjects(data.projects, query, 'sales');
    let shown = 0;
    function more() {
      const first = shown;
      for (const project of matches.slice(first, first + 5)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = project.project;
        const address = document.createElement('span');
        address.textContent = 'D' + project.district + ' · ' + project.street;
        button.append(address);
        button.addEventListener('click', () => select(project));
        options.append(button);
        shown++;
      }
      if (first) options.children[first].focus();
      status.textContent = shown ? 'Choose a project. Showing ' + shown + ' of ' + matches.length + '.'
        : 'No matching project. Try a street name or check the district prices below.';
      if (shown < matches.length) {
        const next = document.createElement('button');
        next.type = 'button';
        next.textContent = 'Show more projects';
        next.addEventListener('click', () => { next.remove(); more(); });
        options.append(next);
      }
    }
    more();
  }

  function compare() {
    if (!selected) return;
    clearAnswer();
    const district = districtComparison(directory.sizes, selected.district, area.value, unit.value);
    const asking = price.value.trim();
    if (!district || (asking && !priceCents(asking))) {
      const field = district ? price : area;
      answer.textContent = field === price ? 'Enter a positive asking price, such as 1,800,000 or 1.8m, or leave it blank.'
        : 'Enter a positive floor area with up to three decimal places. Check the unit too.';
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', answer.id);
      field.focus();
      return;
    }
    if (asking) {
      const result = compareCondo(selected, { price: asking, area: area.value, unit: unit.value });
      const rate = document.createElement('strong');
      rate.textContent = result.rate;
      answer.append(rate, result.text);
    }
    const group = document.createElement('span');
    group.className = 'cv-district';
    const title = document.createElement('strong');
    title.textContent = district.title;
    const link = document.createElement('a');
    link.href = '/condo-prices/d' + selected.district + '/#district-sizes';
    link.textContent = 'View all sizes in District ' + Number(selected.district);
    group.append(title, data.period + '. ' + district.text, document.createElement('br'), link);
    answer.append(group);
    if (answer.getBoundingClientRect().bottom > window.innerHeight - 90) answer.scrollIntoView({ block: 'start' });
  }

  search.addEventListener('input', list);
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing && options.firstElementChild) {
      event.preventDefault();
      options.firstElementChild.focus();
    }
  });
  for (const field of [price, area, unit]) field.addEventListener('input', clearAnswer);
  unit.addEventListener('change', clearAnswer);
  for (const field of [price, area]) field.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      compare();
    }
  });
  get('compare').addEventListener('click', compare);
  get('reset').addEventListener('click', () => {
    search.value = '';
    list();
    search.focus();
  });
  list();
}
