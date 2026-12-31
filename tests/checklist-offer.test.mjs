import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const client = read('assets/checklist-offer.js');

// AUDIT.md C1: the Seller's Checklist was offered only in the homepage exit
// popup. It is now offered inline on the seller guides and the town pages.
const SELLER_GUIDES = [
  'how-to-sell-hdb-flat-singapore',
  'how-long-to-sell-hdb-singapore-2026',
  'selling-hdb-after-mop-singapore',
  'hdb-valuation-explained',
  'property-agent-commission-singapore',
  'sell-hdb-first-or-buy-condo-first',
];

test('every seller guide carries one checklist slot above its closing call to action', () => {
  for (const guide of SELLER_GUIDES) {
    const html = read(`insights/${guide}.html`);
    assert.equal(html.split('<div data-jt-checklist></div>').length - 1, 1, `${guide}: expected one slot`);
    assert.ok(html.includes('<script src="/assets/checklist-offer.js" defer></script>'), `${guide}: script not loaded`);
    // The form posts to submit-lead, so the page needs the honeypot and reCAPTCHA helper.
    assert.ok(html.includes('<script src="/js/recaptcha-helper.js" defer></script>'), `${guide}: reCAPTCHA helper not loaded`);
    assert.ok(html.indexOf('data-jt-checklist') < html.indexOf('<div class="article-cta">'), `${guide}: slot should precede the closing CTA`);
  }
});

test('town pages get the offer from the lead script, with no change to their HTML', () => {
  const lead = read('js/estate-lead.js');
  assert.match(lead, /document\.querySelector\('\.est-sell'\)/);
  assert.match(lead, /setAttribute\('data-jt-checklist', ''\)/);
  assert.match(lead, /checklistScript\.src = '\/assets\/checklist-offer\.js'/);
  assert.ok(!read('hdb-prices/yishun/index.html').includes('data-jt-checklist'));
});

test('the checklist links to deadline tools and keeps one non-indexed download for both offers', () => {
  const homepage = read('index.html');
  const page = read('downloads/seller-checklist-2026.html');
  assert.ok(homepage.includes('href="/downloads/seller-checklist-2026.html"'));
  assert.ok(page.includes('<meta name="robots" content="noindex,nofollow">'));
  assert.ok(!read('sitemap.xml').includes('/downloads/seller-checklist'));
  assert.ok(client.includes("href: '/sell/guide/#valuation-deadlines'"));
  for (const source of [homepage, client]) {
    assert.ok(source.includes('Get the HDB seller’s checklist'));
    assert.ok(source.includes('18 steps'));
    assert.ok(!source.includes('April 2026 HDB process'));
  }
  for (const key of ['7 days before granting', 'next working day', '4pm, 21 calendar days',
    'Clause 12', '7 calendar days', 'after HDB accepts', 'Seller’s Stamp Duty']) {
    assert.ok(page.includes(key), key);
  }
  for (const domain of ['hdb', 'cpf', 'iras', 'cea']) {
    assert.ok(page.includes('href="https://www.' + domain + '.gov.sg/'), domain);
  }
  for (const [path, anchor] of [
    ['insights/how-to-sell-hdb-flat-singapore.html', 'intent-dates'],
    ['insights/selling-hdb-after-mop-singapore.html', 'hdb-sale-proceeds-calculator'],
    ['sell/guide/', 'valuation-deadlines'],
  ]) {
    assert.ok(page.includes('href="/' + path + '#' + anchor + '"'));
    assert.ok(read(path.endsWith('/') ? path + 'index.html' : path).includes('id="' + anchor + '"'));
  }
});

test('the printable checklist counts marked and cleared steps locally, including restored controls', () => {
  const page = read('downloads/seller-checklist-2026.html');
  const items = page.match(/<li><label><input type="checkbox" autocomplete="off">/g);
  assert.equal(items.length, 18);
  const js = page.split('</main>')[1].match(/<script>([\s\S]*?)<\/script>/)[1];
  const tools = { hidden: true }, progress = {}, count = {}, events = {};
  const register = (event, callback) => { events[event] = callback; };
  const selectors = { '.tools': tools, '.tools progress': progress, '.steps': { addEventListener: register } };
  const ids = {
    'step-count': count, 'print-list': { addEventListener: register },
    'save-steps': { hidden: true }, 'save-copy': { addEventListener: (type, fn) => register('bottom-' + type, fn) },
  };
  const marked = [];
  let prints = 0;
  vm.runInNewContext(js, {
    window: { addEventListener: register, print: () => { prints++; } },
    document: {
      querySelector: key => selectors[key], getElementById: key => ids[key],
      querySelectorAll: key => ({ '.checklist input[type=checkbox]': items, '.checklist input:checked': marked })[key],
    },
  });
  assert.equal(tools.hidden, false);
  assert.equal(ids['save-steps'].hidden, false);
  assert.equal(progress.max, 18);
  assert.equal(count.textContent, '0 of 18 complete');
  marked.push(1, 3);
  events.change();
  assert.equal(progress.value, 2);
  marked.pop();
  events.change();
  assert.equal(progress.value, 1);
  events.click();
  assert.equal(prints, 1);
  events['bottom-click']();
  assert.equal(prints, 2);
  marked.pop();
  events.pageshow();
  assert.equal(progress.value, 0);
  assert.equal(count.textContent, '0 of 18 complete');
});

test('the email route sends what the homepage exit popup sends', () => {
  const homepage = read('index.html');
  for (const field of ["lead_type:'newsletter_signup'", "lead_magnet:'seller_checklist_2026'"]) {
    assert.ok(homepage.includes(field), `homepage exit popup no longer sends ${field}`);
  }
  assert.match(client, /lead_type: 'newsletter_signup'/);
  assert.match(client, /lead_magnet: 'seller_checklist_2026'/);
  assert.match(client, /source_widget: 'inline_checklist'/);
  assert.match(client, /email_address: address/);
  assert.match(client, /newsletter_opt_in: 1/);
  // The monthly email is disclosed next to the form, in the popup's own words.
  assert.ok(homepage.includes('one market update email per month (unsubscribe anytime)'));
  assert.ok(client.includes('one market update email per month (unsubscribe anytime)'));
  assert.ok(fs.existsSync(path.join(ROOT, 'downloads/seller-checklist-2026.html')));
  assert.match(client, /CHECKLIST_URL = '\/downloads\/seller-checklist-2026\.html'/);
});

test('the offer never reports success for a submit the server would silently drop', () => {
  const serverFloor = read('netlify/functions/submit-lead.js').match(/tOnForm\s*<\s*(\d+)/);
  const clientGate = client.match(/Date\.now\(\) - loadedAt < (\d+)\) return;/);
  assert.ok(serverFloor && clientGate);
  assert.ok(Number(clientGate[1]) >= Number(serverFloor[1]));
  assert.match(client, /if \(honeypot\.value\) return;/);
  assert.match(client, /result\.ok !== true\) throw new Error/);
});

test('there is always a WhatsApp route, on the number the site footer shows', () => {
  const number = read('scripts/lib/site-footer.mjs').match(/https:\/\/wa\.me\/(\d+)/)[1];
  assert.ok(client.includes(`https://wa.me/${number}?text=`));
  assert.match(client, /'data-cta-location': 'inline_checklist'/);
});
