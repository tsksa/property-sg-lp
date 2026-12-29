import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Guards insights/feed.xml (Atom) and insights/feed.json (JSON Feed) against
// drifting from the source article titles. Both feeds are hand-maintained
// (no generator script — see ARCHITECTURE.md) and are advertised via
// <link rel="alternate"> on the homepage and every /insights/ page, so a
// mangled title is live in feed readers, not a dead file.
//
// The two formats decode differently, and copy-pasting one escaped string
// into both broke each in an opposite way:
//   - Atom/XML titles are escaped text: a literal "&" must appear as "&amp;".
//     Pasting an already-HTML-escaped title in verbatim double-escapes it
//     ("&amp;" -> "&amp;amp;"), so the reader shows the entity name itself.
//   - JSON Feed titles are plain text (JSON needs no entity escaping for
//     "&"), so the same HTML-escaped string ships the literal "&amp;" to
//     the reader instead of "&".
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INSIGHTS_DIR = path.join(ROOT, 'insights');

test('launch calendar counts match the projects, buyer answers, feeds and share graphics', () => {
  const slug = 'new-condo-launches-2026-2027-calendar';
  const html = fs.readFileSync(path.join(INSIGHTS_DIR, slug + '.html'), 'utf8');
  const data = JSON.parse(fs.readFileSync(path.join(INSIGHTS_DIR, '../new-launches/projects.json'), 'utf8'));
  const table = html.split('<tbody role="rowgroup">')[1].split('</tbody>')[0];
  const projects = data.projects.filter(p => p.status === 'upcoming');
  assert.equal((table.match(/<tr role="row">/g) || []).length, projects.length);
  for (const project of projects) {
    const row = table.split(`/new-launches/${project.slug}.html">`)[1]?.split('</tr>')[0];
    assert.ok(row && row.includes(`<td role="cell" data-label="Homes">${project.unitCount.toLocaleString('en-SG')}</td>`), project.slug);
  }
  const count = list => list.reduce((n, p) => n + p.unitCount, 0).toLocaleString('en-SG');
  const q1 = projects.filter(p => /^2027-(Q1|0[123])/.test(p.bookingDate || p.launchWindow));
  const ecs = q1.filter(p => p.propertyType === 'executive-condominium');
  assert.ok(html.includes(count(projects) + ' homes'));
  assert.ok(html.includes(count(q1) + ' homes'));
  assert.ok(html.includes(count(ecs) + ' homes'));
  for (const pathName of ['index.html', 'feed.xml', 'feed.json', 'article-covers.json']) {
    const text = fs.readFileSync(path.join(INSIGHTS_DIR, pathName), 'utf8');
    assert.ok(text.includes(count(projects)), pathName);
    assert.doesNotMatch(text, /4,866 homes/);
  }
  assert.match(html, /2H 2027<\/td><th scope="row" role="rowheader"><a href="\/new-launches\/hougang-central-residences/);
  assert.match(html, /March 2027<\/td><th scope="row" role="rowheader"><a href="\/new-launches\/chencharu-close/);
  assert.doesNotMatch(html, /2,928 homes|997 homes|Oriental Pacific Holdings|4Q 2027/);
});

test('2027 launch comparison and FAQ rank projects by planned homes', () => {
  const html = fs.readFileSync(path.join(INSIGHTS_DIR, 'new-condo-launches-2026-2027-calendar.html'), 'utf8');
  const { projects } = JSON.parse(fs.readFileSync(path.join(INSIGHTS_DIR, '../new-launches/projects.json'), 'utf8'));
  const largest = projects.filter(p => p.status === 'upcoming' && /^2027-/.test(p.bookingDate || p.launchWindow))
    .sort((a, b) => b.unitCount - a.unitCount).slice(0, 3);
  const id = '2027-chuan-grove-three-ecs-and-hougang-central';
  assert.ok(html.includes(`href="#${id}"`));
  const comparison = html.split(`<h2 id="${id}">`)[1].split('</ol>')[0];
  const items = comparison.split('<li>').slice(1);
  assert.equal(items.length, 3);
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const questions = schemas.find(s => s['@type'] === 'FAQPage').mainEntity;
  const answer = questions.find(q => q.name.includes('2027 projects in this calendar')).acceptedAnswer.text;
  assert.ok(html.includes(`<p>${answer}</p>`));
  let remaining = answer;
  for (const [i, project] of largest.entries()) {
    const homes = project.unitCount.toLocaleString('en-SG');
    assert.ok(items[i].includes(`href="/new-launches/${project.slug}.html">${project.name}</a>`));
    assert.ok(items[i].includes(homes + ' homes'));
    const pos = remaining.indexOf(project.name);
    assert.ok(pos >= 0, project.name);
    remaining = remaining.slice(pos + project.name.length);
    assert.equal(remaining.match(/\d[\d,]*/)?.[0], homes, project.name);
  }
  assert.doesNotMatch(questions.find(q => q.name.includes('in 2026')).acceptedAnswer.text, /2027/);
  assert.ok(comparison.includes('href="/new-launches/chuan-grove.html#availability-chuan-grove"'));
  const chuan = fs.readFileSync(path.join(INSIGHTS_DIR, '../new-launches/chuan-grove.html'), 'utf8');
  assert.equal(chuan.split('id="availability-chuan-grove"').length, 2);
});

test('English and Chinese EC guides use the land tender dates for both eligibility changes', () => {
  for (const folder of ['.', '../zh/insights']) {
    const html = fs.readFileSync(path.join(INSIGHTS_DIR, folder, 'ec-vs-private-condo-2027.html'), 'utf8');
    const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
    const answers = schemas.find(s => s['@type'] === 'FAQPage').mainEntity;
    for (const answer of answers) assert.ok(html.includes('<p>' + answer.acceptedAnswer.text + '</p>'));
    assert.match(answers[2].acceptedAnswer.text, /five-year or ten-year|五年还是十年/);
    assert.match(answers[3].acceptedAnswer.text, /sell to an eligible buyer or rent out the whole unit|可转售给符合资格的买家，或整套出租/);
    assert.match(html, /Acquisition-of-HDB-Flats-and-new-Executive-Condominium/);
    assert.doesNotMatch(html, /16,000 to buy|买房看 1\.6 万元|Stamp duties are identical|印花税完全相同/);
    assert.match(answers[0].acceptedAnswer.text, /24 August 2026|2026 年 8 月 24 日/);
    assert.match(answers[1].acceptedAnswer.text, /1 October 2026|2026 年 10 月 1 日/);
    assert.match(answers[3].acceptedAnswer.text, /8 May 2026|2026 年 5 月 8 日/);
    const rows = html.replace(/<td\b[^>]*>/g, '<td>');
    for (const part of ['ec-sites-sold.pdf', 'Annex-A.pdf', 'conditions-after-buying-an-ec', 'FileID=911007',
      'Clovelle of Woodlands', 'Fablewoode Residences', 'Oriental Pacific Development Pte. Ltd.', 'CDL Constellation</td><td>300', 'CDL Divine</td><td>430']) {
      assert.ok(rows.includes(part), part);
    }
    assert.doesNotMatch(rows, /Oriental Pacific Holdings|<td>295<\/td>|<td>420<\/td>|2028 at the earliest|最早也要 2028/);
  }
});

test('Q3 2026 URA guide uses final figures with consistent cover, sources and update dates', () => {
  const slug = 'q3-2026-ura-private-home-prices';
  const url = `https://joetay.com/insights/${slug}.html`;
  const html = fs.readFileSync(path.join(INSIGHTS_DIR, `${slug}.html`), 'utf8');
  const source = 'https://www.ura.gov.sg/news/media/pr26-73/';
  const updated = '2026-10-28';
  // URA's full release, 23 October 2026, paragraphs 2–4. Keep Q2 comparators.
  const figures = [
    ['All private homes', '+0.5%', '+1.4%'],
    ['Non-landed private homes', '−0.1%', '+1.0%'],
    ['Core Central Region (CCR), non-landed', '+1.8%', '+0.3%'],
    ['Rest of Central Region (RCR), non-landed', '−1.2%', '0.0%'],
    ['Outside Central Region (OCR), non-landed', '−0.1%', '+2.3%'],
    ['Landed homes', '+2.5%', '+2.9%'],
  ];
  for (const [label, q2, q3] of figures) {
    assert.ok(html.includes(`<th scope="row" role="rowheader" data-label="Segment">${label}</th><td role="cell" data-label="Q2 2026">${q2}</td><td role="cell" data-label="Q3 2026 final figures">${q3}</td>`), label);
  }
  assert.ok(html.includes('<th scope="col" role="columnheader">Q3 2026 final figures</th>'));
  assert.ok(html.includes(source));
  assert.ok(html.includes('23 October 2026'));
  assert.doesNotMatch(html, /URA schedules|numbers may be revised|Treat volume comparisons as provisional/);
  const schema = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(m => JSON.parse(m[1])).find(s => s['@type'] === 'Article');
  assert.equal(schema.mainEntityOfPage, url);
  assert.equal(schema.datePublished, '2026-10-03');
  assert.equal(schema.dateModified, updated);
  assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
  assert.ok(html.includes(`<meta property="article:published_time" content="2026-10-03">`));
  assert.ok(html.includes(`<meta property="article:modified_time" content="${updated}">`));
  assert.ok(html.includes(`<time datetime="${updated}">Updated Oct 28, 2026</time>`));
  for (const key of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
    assert.ok(html.includes(`<meta ${key} content="${schema.description}">`));
  }
  assert.match(schema.description, /final figures/);
  const cover = JSON.parse(fs.readFileSync(path.join(INSIGHTS_DIR, 'article-covers.json'), 'utf8'))
    .covers.find(c => c.slug === slug);
  assert.deepEqual(cover.figures, [
    { value: '1.4%', label: 'overall price growth · final figures' },
    { value: '2.3%', label: 'OCR non-landed growth · final figures' },
  ]);
  for (const { value, label } of cover.figures) assert.ok(html.includes(`${value} ${label}`));
  const item = JSON.parse(fs.readFileSync(path.join(INSIGHTS_DIR, 'feed.json'), 'utf8')).items.find(i => i.id === url);
  assert.equal(item.date_published, '2026-10-03T00:00:00+08:00');
  assert.equal(item.date_modified, `${updated}T00:00:00+08:00`);
  assert.equal(item.summary, schema.description);
  assert.equal(item.content_text, schema.description);
  const xml = fs.readFileSync(path.join(INSIGHTS_DIR, 'feed.xml'), 'utf8');
  const entry = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].find(m => m[1].includes(url))[1];
  assert.ok(entry.includes(`<published>${item.date_published}</published>`));
  assert.ok(entry.includes(`<updated>${item.date_modified}</updated>`));
  assert.ok(entry.includes(item.summary));
  // A newer article can move the feed timestamp on; it must never fall behind this entry.
  const feedUpdated = xml.split('<entry>')[0].match(/<updated>([^<]+)<\/updated>/)[1];
  assert.ok(Date.parse(feedUpdated) >= Date.parse(item.date_modified), feedUpdated);
  // The homepage shows only the six newest guides (patch-homepage-insights.mjs),
  // so an article leaves it as newer ones publish; the insights index keeps it.
  for (const file of ['insights/index.html']) {
    assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(item.summary), file);
  }
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const lastmod = loc => [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)]
    .find(m => m[1].includes(`<loc>${loc}</loc>`))?.[1].match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
  // Later related-reads links can move a page's lastmod on; it must never fall behind the update.
  for (const loc of [url, 'https://joetay.com/', 'https://joetay.com/insights/']) {
    assert.ok(lastmod(loc) >= updated, loc);
  }
});

test('upgrader guide preserves funding and tax caveats and discoverability', () => {
  const slug = 'sell-hdb-first-or-buy-condo-first';
  const html = fs.readFileSync(path.join(INSIGHTS_DIR, slug + '.html'), 'utf8');
  for (const phrase of [
    'Illustrative assumptions, not a loan offer or client result',
    'excluding any ABSD', 'The deposit is counted once',
    'TOP or CSC, whichever is earlier', 'at least one Singapore citizen',
    'not a private-condo approval assessment',
    '$230,000', '$280,000', '$480,000', '$435,000', '$45,000', '$25,000'
  ]) assert.ok(html.includes(phrase), phrase);
  for (const host of ['www.hdb.gov.sg', 'www.iras.gov.sg', 'www.cpf.gov.sg']) {
    assert.ok(html.includes('https://' + host + '/'));
  }
  // The homepage shows only the six newest guides (patch-homepage-insights.mjs),
  // so an article leaves it as newer ones publish; the insights index keeps it.
  for (const file of ['insights/index.html', 'insights/feed.xml', 'insights/feed.json', 'sitemap.xml']) {
    assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(slug), file);
  }
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const article = schemas.find(s => s['@type'] === 'Article');
  assert.ok(article.mainEntityOfPage.endsWith('/' + slug + '.html'));
  assert.equal(article.datePublished, '2026-09-20');
  assert.equal(article.dateModified, '2026-12-27');
  assert.ok(html.includes(`<link rel="canonical" href="${article.mainEntityOfPage}">`));
  assert.ok(html.includes(`<time datetime="${article.dateModified}">Updated Dec 27, 2026</time>`));
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, 4);
  for (const entry of faq.mainEntity) {
    assert.ok(html.includes(`>${entry.name}</h2>\n<p>${entry.acceptedAnswer.text}</p>`), entry.name);
  }
  const jumps = html.match(/<nav class="seller-jumps"[\s\S]*?<\/nav>/)[0];
  for (const id of ['eligibility', 'worked-example', 'absd', 'timeline']) {
    assert.ok(jumps.includes(`href="#${id}"`));
    assert.ok(html.includes(`<h2 id="${id}">`));
  }
  assert.match(html, /notify HDB before the condo option is exercised/);
  assert.match(html, /within six months of acquiring the local condo, even if it is still under construction/);
  assert.ok(html.includes('https://www.mas.gov.sg/'));
  assert.ok(html.includes('selling-hdb-after-mop-singapore.html#hdb-sale-proceeds-calculator'));
  const anchor = 'renting-out-a-whole-hdb-flat';
  const rentalGuide = 'renting-out-hdb-condo-singapore.html';
  assert.ok(html.includes(`href="${rentalGuide}#${anchor}">whole-flat rental eligibility</a>`));
  assert.ok(fs.readFileSync(path.join(INSIGHTS_DIR, rentalGuide), 'utf8').includes(`<h2 id="${anchor}">`));
});

test('HDB upgrade example separates freed cash, reusable CPF and upfront duty', () => {
  const html = fs.readFileSync(path.join(INSIGHTS_DIR, 'sell-hdb-first-or-buy-condo-first.html'), 'utf8');
  const tables = [...html.matchAll(/<table class="upgrade-cash"[\s\S]*?<\/table>/g)];
  assert.equal(tables.length, 2);
  const values = tables.map(([table]) => {
    assert.equal((table.match(/<th scope="col" role="columnheader">/g) || []).length, 2);
    return [...table.matchAll(/<th scope="row" role="rowheader" data-label="[^"]+">[^\n]+?<\/th><td role="cell" data-label="Amount">\$([\d,]+)<\/td>/g)]
      .map(m => Number(m[1].replaceAll(',', '')));
  });
  const cash = 700_000 - 250_000 - 200_000 - 20_000;
  const usable = cash + 50_000 + 200_000;
  assert.deepEqual(values[0], [cash, cash + 50_000, usable]);
  const priceBalance = 1_500_000 - 1_125_000;
  const bsd = (180_000 + 180_000 * 2 + 640_000 * 3 + 500_000 * 4) / 100;
  const needed = priceBalance + bsd + 15_400;
  assert.deepEqual(values[1], [priceBalance, bsd, 15_400, needed, usable - needed]);
  assert.ok(html.includes('$300,000 in ABSD'));
  assert.ok(html.includes('$25,000 short if the deposit comes first'));
  assert.ok(html.includes('$5,000 shortfall'));
});

function decodeHtmlEntities(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function sourceTitle(slug) {
  const html = fs.readFileSync(path.join(INSIGHTS_DIR, `${slug}.html`), 'utf8');
  const match = html.match(/<title>([^<]+)<\/title>/);
  assert.ok(match, `${slug}.html has no <title> to compare against`);
  return decodeHtmlEntities(match[1]).replace(/\s*\|\s*PropertySG$/, '').trim();
}

function slugFromUrl(url) {
  return path.basename(new URL(url).pathname, '.html');
}

test('Atom and JSON Feed preserve each guide’s publication and update dates', () => {
  const xml = fs.readFileSync(path.join(INSIGHTS_DIR, 'feed.xml'), 'utf8');
  const feed = JSON.parse(fs.readFileSync(path.join(INSIGHTS_DIR, 'feed.json'), 'utf8'));
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(match => match[1]);
  const byId = new Map(entries.map(entry => [entry.match(/<id>([^<]+)<\/id>/)[1], entry]));
  assert.equal(byId.size, entries.length, 'duplicate Atom ID');
  assert.equal(entries.length, feed.items.length);
  for (const item of feed.items) {
    const slug = slugFromUrl(item.url);
    const entry = byId.get(item.id);
    assert.ok(entry, `${slug} must appear once in both feeds`);
    byId.delete(item.id);
    const html = fs.readFileSync(path.join(INSIGHTS_DIR, `${slug}.html`), 'utf8');
    const article = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(match => JSON.parse(match[1])).find(row => row['@type'] === 'Article');
    assert.equal(item.id, article.mainEntityOfPage, slug);
    assert.equal(item.url, item.id, slug);
    assert.ok(html.includes(`<time datetime="${article.dateModified}">`), slug);
    assert.equal(item.date_published, `${article.datePublished}T00:00:00+08:00`, slug);
    assert.equal(item.date_modified, `${article.dateModified}T00:00:00+08:00`, slug);
    assert.ok(entry.includes(`<published>${item.date_published}</published>`), slug);
    assert.ok(entry.includes(`<updated>${item.date_modified}</updated>`), slug);
  }
});

test('feed.xml entry titles match their source article title exactly once-decoded', () => {
  const xml = fs.readFileSync(path.join(INSIGHTS_DIR, 'feed.xml'), 'utf8');
  const entryRe = /<entry>([\s\S]*?)<\/entry>/g;
  let entries = 0;
  let match;
  while ((match = entryRe.exec(xml))) {
    entries += 1;
    const block = match[1];
    const title = block.match(/<title>([^<]+)<\/title>/)[1];
    const link = block.match(/<link href="([^"]+)"/)[1];
    const slug = slugFromUrl(link);
    assert.equal(
      decodeHtmlEntities(title),
      sourceTitle(slug),
      `feed.xml <title> for ${slug} doesn't match the article title once XML-decoded — check for double-escaped entities (e.g. "&amp;amp;")`,
    );
  }
  assert.ok(entries > 0, 'feed.xml has no <entry> elements to check');
});

test('feed.json item titles are raw text, not HTML-escaped', () => {
  const feed = JSON.parse(fs.readFileSync(path.join(INSIGHTS_DIR, 'feed.json'), 'utf8'));
  assert.ok(feed.items.length > 0, 'feed.json has no items to check');
  for (const item of feed.items) {
    const slug = slugFromUrl(item.url);
    assert.equal(
      item.title,
      sourceTitle(slug),
      `feed.json title for ${slug} doesn't match the article title — JSON Feed values are plain text, ` +
        'so an HTML entity like "&amp;" here ships the literal entity name instead of the character',
    );
  }
});

test('District 19 comparison ties the launch dates, land sale and resale examples to dated sources', () => {
  const slug = 'singapore-mega-launches-2027';
  const read = name => fs.readFileSync(path.join(INSIGHTS_DIR, name), 'utf8');
  const html = read(`${slug}.html`);
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const article = schemas.find(s => s['@type'] === 'Article');
  const questions = schemas.find(s => s['@type'] === 'FAQPage').mainEntity;
  assert.equal(article.mainEntityOfPage, `https://joetay.com/insights/${slug}.html`);
  assert.equal(article.datePublished, '2026-09-13');
  assert.ok(html.includes(`<link rel="canonical" href="${article.mainEntityOfPage}">`));
  assert.ok(html.includes(`<time datetime="${article.dateModified}">Updated Dec 27, 2026</time>`));
  for (const key of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
    assert.ok(html.includes(`<meta ${key} content="${article.description}">`));
  }
  const body = html.split('<section class="article-body"')[1].split('</section>')[0];
  for (const url of article.citation) assert.ok(body.includes(`href="${url.replaceAll('&', '&amp;')}"`), url);
  assert.equal(questions.length, 5);
  for (const q of questions) {
    assert.ok(body.includes(`<h3>${q.name}</h3>`));
    assert.ok(body.includes(`<p>${q.acceptedAnswer.text}</p>`));
  }
  const intro = body.split('<table class="launch-compare" role="table">')[0];
  assert.ok(intro.includes('<a href="/new-launches/chuan-grove.html">One Chuan Grove</a>'));
  assert.ok(intro.includes('<a href="/new-launches/hougang-central-residences.html">Hougang Central</a>'));
  assert.match(body, /data-label="One Chuan Grove">By Q1 2027<\/td><td role="cell" data-label="Hougang Central">2H 2027/);
  assert.match(body, /March 2027 is the proposed start of a separate land sale/);
  assert.match(body, /2030 or 2031 as the target for completing the commercial space/);
  assert.match(body, /S\$1,179 per square foot per plot ratio/);
  assert.doesNotMatch(body, /\$2,500 psf|2,000 new homes|first plots/);
  const table = body.match(/<table class="launch-compare launch-resales" role="table">([\s\S]*?)<\/table>/)[1];
  const rows = [...table.matchAll(/href="\/condo-prices\/d19\/#(p-[^"]+)">[^<]+<\/a><\/th><td role="cell" data-label="Sales">(\d+)<\/td><td role="cell" data-label="Median psf">S\$([\d,]+)<\/td>/g)]
    .map(([, id, count, psf]) => [id, Number(count), Number(psf.replaceAll(',', ''))]);
  // The figures in this article cover a fixed period. The district page rolls forward each month.
  assert.deepEqual(rows, [
    ['p-the-florence-residences', 109, 1904], ['p-riverfront-residences', 107, 1752],
    ['p-the-scala', 13, 1991], ['p-the-springbloom', 11, 1652],
  ]);
  const gap = rows[0][2] - rows[1][2];
  assert.ok(body.includes(`S$${gap} psf`));
  assert.ok(body.includes(`S$${(gap * 900).toLocaleString('en-SG')}`));
  const feed = JSON.parse(read('feed.json')).items.find(item => item.url === article.mainEntityOfPage);
  assert.equal(feed.summary, article.description);
  assert.equal(feed.content_text, feed.summary);
  assert.equal(feed.date_modified, `${article.dateModified}T00:00:00+08:00`);
  const entry = [...read('feed.xml').matchAll(/<entry>([\s\S]*?)<\/entry>/g)].find(m => m[1].includes(feed.id))[1];
  assert.ok(entry.includes(`<updated>${feed.date_modified}</updated>`));
  assert.ok(entry.includes(feed.summary) && read('index.html').includes(feed.summary));
});

test('MOP seller guide preserves canonical, FAQ parity, sources and consistent review dates', () => {
  const slug = 'selling-hdb-after-mop-singapore';
  const html = fs.readFileSync(path.join(INSIGHTS_DIR, `${slug}.html`), 'utf8');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const article = schemas.find(s => s['@type'] === 'Article');
  assert.equal(article.mainEntityOfPage, `https://joetay.com/insights/${slug}.html`);
  assert.equal(article.datePublished, '2026-04-21');
  assert.equal(article.dateModified, '2026-12-30');
  assert.ok(html.includes(`<link rel="canonical" href="${article.mainEntityOfPage}">`));
  assert.match(html, /<meta name="robots" content="index,follow/);
  assert.match(html, /<time datetime="2026-12-30">Updated Dec 30, 2026<\/time>/);
  assert.match(html, /<meta property="article:modified_time" content="2026-12-30">/);
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, 6);
  for (const entry of faq.mainEntity) {
    assert.ok(html.includes(`<h3>${entry.name}</h3>`));
    assert.ok(html.includes(`<p>${entry.acceptedAnswer.text}</p>`));
  }
  for (const phrase of ['10-year MOP', 'non-occupation', 'Retirement Account', 'market value', 'within seven calendar days of each other', 'not an automatic ABSD refund', 'TOP or CSC, whichever is earlier', 'Illustrative assumptions, not a client result or fee quote']) {
    assert.ok(html.includes(phrase), phrase);
  }
  for (const obsolete of ['3–4 months minimum', '10 working days', '6 days to endorse', 'The agent who sold the BTO', 'often $25,000 to $50,000']) assert.ok(!html.includes(obsolete), obsolete);
  for (const host of ['www.hdb.gov.sg', 'www.cpf.gov.sg', 'www.iras.gov.sg']) assert.ok(html.includes(`https://${host}/`));
  const feed = JSON.parse(fs.readFileSync(path.join(INSIGHTS_DIR, 'feed.json'), 'utf8')).items.find(i => i.id === article.mainEntityOfPage);
  assert.equal(feed.date_published, '2026-04-21T00:00:00+08:00');
  assert.equal(feed.date_modified, '2026-12-30T00:00:00+08:00');
  const entry = [...fs.readFileSync(path.join(INSIGHTS_DIR, 'feed.xml'), 'utf8').matchAll(/<entry>([\s\S]*?)<\/entry>/g)].find(m => m[1].includes(article.mainEntityOfPage))[1];
  assert.ok(entry.includes(`<updated>${feed.date_modified}</updated>`));
  assert.ok(entry.includes(feed.summary));
  assert.ok(fs.readFileSync(path.join(INSIGHTS_DIR, 'index.html'), 'utf8').includes(feed.summary));
  for (const [file, anchor] of [['sell-hdb/singapore/index.html', 'the-common-mistakes'], ['insights/how-long-to-sell-hdb-singapore-2026.html', 'worked-sale-proceeds']]) {
    assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(`/insights/${slug}.html#${anchor}`));
    assert.ok(html.includes(`id="${anchor}"`));
  }
});
