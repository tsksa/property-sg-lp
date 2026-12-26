// Search only the links already in the directory. The question stays on the device.
function words(value) {
  return value.toLowerCase()
    .replace(/\bamk\b/g, 'ang mo kio')
    .replace(/\bdown payments?\b/g, 'downpayment')
    .replace(/\b(?:district|d)\s*0?(\d{1,2})\b/g, (_, n) => 'd' + n.padStart(2, '0'))
    .match(/[\p{L}\p{N}]+/gu) ?? [];
}

// Normalize directory topics only. A trailing "s" can be part of the
// word (news) or a place name (Tampines, Woodlands).
const regular = `agent agreement amount application balance bank block budget buyer calculator cap caveat ceiling
  change commission comparison condition condo condominium cost date day deadline debt developer district document
  downpayment ec example expense fee figure flat grant guide home instalment installment landlord lawyer lease lender
  letter limit listing loan median month owner payment period plan price project rate refund rent rental report
  request requirement room rule sale seller service step street submission tenant tool town unit update upgrader
  valuation week year yield`;
const singular = new Map([
  ...regular.split(/\s+/).map(word => [word + 's', word]),
  ['duties', 'duty'], ['families', 'family'], ['launches', 'launch'],
  ['policies', 'policy'], ['properties', 'property'], ['taxes', 'tax'],
]);
const topic = word => singular.get(word) ?? word;

const filler = new Set(['a', 'an', 'the', 'in', 'of', 'to', 'for', 'how', 'do', 'does', 'i', 'my', 'can', 'is', 'get', 'what', 'singapore']);
export function findGuides(entries, value) {
  const terms = [...new Set(words(value).map(topic))].filter(word => !filler.has(word));
  if (!terms.length) return [];
  const matches = [];
  for (const entry of entries) {
    const title = words(entry.title);
    const description = words(entry.kind + ' ' + entry.detail);
    const scores = terms.map(term => {
      if (title.some(word => topic(word) === term)) return 4;
      if (term.length >= 3 && title.some(word => word.startsWith(term))) return 3;
      if (description.some(word => topic(word) === term)) return 2;
      if (term.length >= 3 && description.some(word => word.startsWith(term))) return 1;
      return 0;
    });
    if (scores.every(Boolean)) {
      const startsWithQuery = terms.length <= title.length && terms.every((term, i) => term === topic(title[i]));
      matches.push({ entry, score: scores.reduce((a, b) => a + b, startsWithQuery ? 2 : 0) });
    }
  }
  return matches.sort((a, b) => b.score - a.score).map(match => match.entry);
}

// Alternate names for questions covered inside a guide, beyond its card summary.
const topics = {
  '/insights/hdb-valuation-explained.html': 'request for value home valuation report cash over valuation',
  '/insights/renting-out-hdb-condo-singapore.html': 'rental eligibility landlord whole flat unit approval room rental',
  '/insights/property-agent-commission-singapore.html': '99.co agent fee exclusive agreement',
  '/insights/selling-hdb-after-mop-singapore.html': 'minimum occupation period',
  '/insights/sell-hdb-first-or-buy-condo-first.html': 'before buying',
  '/insights/seller-stamp-duty-singapore.html': 'SSD',
  '/insights/use-cpf-buy-hdb-flat-singapore.html': 'use CPF',
  '/new-launches/chuan-grove.html': 'One Chuan Grove launch date balance units',
  '/new-launches/thomson-reserve.html': 'balance units dual key unit mix',
  '/calculator/': 'online HDB bank housing loan monthly payment instalment installment',
  '/sell/guide/': 'submit submission request for value',
  '/renovation-loan-calculator/': 'HDB renovation budget',
  '/neighbour-prices/': 'HDB resale prices street',
};

function directory() {
  const text = node => node.textContent.trim();
  const cards = Array.from(document.querySelectorAll('.blog-card'), link => ({
    href: link.href,
    title: text(link.querySelector('h2')),
    kind: text(link.querySelector('.cat')),
    detail: 'guide ' + text(link.querySelector('p')) + ' ' + (topics[link.pathname] ?? ''),
  }));
  const links = (selector, kind, detail) => Array.from(document.querySelectorAll(selector), link => ({
    href: link.href, title: text(link), kind, detail: topics[link.pathname] ?? detail,
  }));
  return [
    ...cards,
    ...links('#hdb-financing .blog-guide-tools a, .jt-sf-col a[href="/renovation-loan-calculator/"]', 'Tools and deadlines', ''),
    ...links('.jt-pl-towns a', 'HDB resale prices', 'flat sale 2 3 4 5 room'),
    ...links('.blog-districts-cols a', 'Condo resale prices', 'district condominium'),
    ...links('.jt-sf-col a[href^="/new-launches/"]', 'New launches', ''),
  ];
}

function setup(box) {
  const entries = directory();
  if (!entries.length) return;
  const search = box.querySelector('[role="search"]');
  const input = search.querySelector('input');
  const clear = search.querySelector('.guide-input button');
  const status = search.querySelector('[role="status"]');
  const results = search.querySelector('ul');
  const more = search.querySelector('.guide-more');
  const limit = 5;
  let matches = [];

  function result(entry) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    const kind = document.createElement('span');
    link.href = entry.href;
    kind.textContent = entry.kind;
    link.append(kind, entry.title);
    item.append(link);
    return item;
  }

  function update() {
    const query = input.value.trim();
    matches = query ? findGuides(entries, query) : [];
    results.replaceChildren(...matches.slice(0, limit).map(result));
    results.hidden = !matches.length;
    clear.hidden = !input.value;
    more.hidden = matches.length <= limit;
    more.textContent = `Show all ${matches.length} results`;
    if (!query) status.textContent = '';
    else if (matches.length) status.textContent = `${matches.length} result${matches.length === 1 ? '' : 's'}`;
    else {
      const district = words(query).find(word => /^d(?:0[1-9]|1\d|2[0-8])$/.test(word));
      const missing = district && !entries.some(entry => entry.href.endsWith(`/condo-prices/${district}/`));
      status.textContent = missing
        ? `No price guide for ${district.toUpperCase()}. We need at least 30 resale caveats in 12 months to show a district median.`
        : 'No results. Try “valuation”, “Bedok” or “D19”.';
    }
  }

  function reset() {
    input.value = '';
    update();
    input.focus();
  }
  input.addEventListener('input', update);
  search.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && input.value) {
      event.preventDefault();
      reset();
    } else if (event.target === input && ['ArrowDown', 'Enter'].includes(event.key) && matches.length) {
      event.preventDefault();
      results.querySelector('a').focus();
    }
  });
  clear.addEventListener('click', reset);
  more.addEventListener('click', () => {
    if (matches.length <= limit) return;
    results.append(...matches.slice(limit).map(result));
    more.hidden = true;
    results.children[limit].querySelector('a').focus();
  });
  update();
  const browse = box.querySelector('.guide-browse');
  const focused = browse === document.activeElement;
  browse.hidden = true;
  search.hidden = false;
  if (focused) input.focus({ preventScroll: true });
}

if (typeof document !== 'undefined') document.querySelectorAll('.guide-find').forEach(setup);
