#!/usr/bin/env python3
#!/usr/bin/env python3
"""Write the five quarterly market articles in insights/ (JOE-389).

    python3 scripts/market-articles/fetch_data.py
    python3 scripts/market-articles/analyse.py
    python3 scripts/market-articles/build_articles.py [slug ...]
    npm run apply:article-toc && npm run check

Pass one or more slugs to rebuild only those articles; the others keep their
committed files (their prose quotes the quarter they were written for).

Tables are generated from the analysed data in $MARKET_DATA_DIR; the prose quotes
figures from summary.json and official releases by hand, so a refresh means
updating config.py, re-running the three steps and rewriting the prose numbers
that changed. The page shell (head assets, top bar, footer, consent banner) is
copied from insights/ec-vs-private-condo-2027.html so it stays in step with the
site's apply-* scripts. Publish dates are PUB below, unless an article sets its
own 'published'.
"""
import json, re, html, sys
from datetime import date
from statistics import median
from pathlib import Path

from config import DATA_DIR, MIN_DEALS_YIELD, RENT_QUARTER, RENT_YEAR_AGO, ROOT

WT = ROOT
INS = WT / 'insights'
PUB = '2026-09-17'
PUB_H = 'Sep 17, 2026'

def human_date(iso):
    d = date.fromisoformat(iso)
    return f"{d:%b} {d.day}, {d.year}"

tpl = (INS / 'ec-vs-private-condo-2027.html').read_text()
HEAD_ASSETS = tpl[tpl.index('<link rel="preload" as="font"'):tpl.index('</head>')]
TOPBAR = re.search(r'<header class="jt-sh" data-jt-site-header>.*?</style>\s*</header>', tpl, re.S).group(0)
TAIL = tpl[tpl.index('<footer class="blog-footer">'):]
BYLINE = re.search(r'<div class="article-byline">.*?</div></div>', tpl, re.S).group(0)
DISCLAIMER_TPL = '<div class="callout"><strong>Important</strong><p>{}</p></div>'

esc = lambda s: html.escape(s, quote=True)
money = lambda v: f"${v:,.0f}"

def town_label(t):
    return {'KALLANG/WHAMPOA': 'Kallang/Whampoa', 'CENTRAL AREA': 'Central Area'}.get(t, t.title())

def town_slug(t):
    return t.lower().replace('/', '-').replace(' ', '-')

def town_link(t):
    return f'<a href="/hdb-prices/{town_slug(t)}/">{town_label(t)}</a>'

# ---------------------------------------------------------------- data
t2 = json.loads((DATA_DIR / 'town-quarter.json').read_text())
cheap = json.loads((DATA_DIR / 'cheapest.json').read_text())
rent = json.loads((DATA_DIR / 'median-rent.json').read_text())
projects = json.loads((WT / 'new-launches' / 'projects.json').read_text())['projects']

def rent_of(q, town, code):
    town = 'CENTRAL' if town == 'CENTRAL AREA' else town
    for r in rent:
        if r['quarter'] == q and r['town'].strip() == town and r['flat_type'] == code:
            v = r['median_rent']
            return int(float(v)) if v.replace('.', '').isdigit() else None
    return None

ARTICLES = []

# ================================================================ 1. HDB resale prices 3Q 2026 by town
# The 2Q 2026 edition (hdb-resale-prices-2q-2026-by-town.html) is kept as a static page:
# its prose quotes 2Q figures, so it is no longer rebuilt from the current quarter's data.
def a1():
    def table(label, columns, values):
        # Keep the figures and their mobile labels together in the same cells.
        heads = ''.join(f'<th scope="col" role="columnheader">{esc(name)}</th>' for name in columns)
        rows = []
        for name, *data in values:
            if len(data) != len(columns) - 1:
                raise ValueError(f'Check the number of columns in {label}')
            cells = ''.join(f'<td role="cell" data-label="{esc(key)}">{value}</td>'
                            for key, value in zip(columns[1:], data))
            rows.append(f'    <tr role="row"><th scope="row" role="rowheader">{name}</th>{cells}</tr>')
        body = '\n'.join(rows)
        return f'''<table role="table" aria-label="{esc(label)}">
  <thead role="rowgroup"><tr role="row">{heads}</tr></thead>
  <tbody role="rowgroup">
{body}
  </tbody>
</table>'''

    rows, jumps = [], []
    for town, rec in t2.items():
        def cell(ft):
            d = rec[ft]
            return f"{money(d['med'])} <small>({d['n']})</small>" if d['n'] >= 10 else '—'
        slug = town_slug(town)
        jumps.append(f'    <a href="#q3-{slug}">{town_label(town)}</a>')
        link = f'<a id="q3-{slug}" href="/hdb-prices/{slug}/">{town_label(town)}</a>'
        rows.append([link, cell('3 ROOM'), cell('4 ROOM'), cell('5 ROOM'), rec['all']['m1'], rec['all']['n']])
    jump_links = '\n'.join(jumps)
    town_table = table('Median resale prices calculated from public HDB records by town and flat type, July to September 2026',
                       ['Town', '3-room', '4-room', '5-room', '$1m+ deals', 'All deals'], rows)
    official = table(
        'HDB official resale market figures for 3Q 2026',
        ['Measure', '3Q 2026', 'Change'], [
            ['Resale Price Index', '202.5', '−0.1% on 2Q 2026 (202.8)'],
            ['Resale transactions', '7,645', '+19.5% on 2Q (6,396); +5.9% on 3Q 2025 (7,221)'],
            ['Flash estimate, 1 October', '202.4', '−0.2%'],
            ['Index in 1Q and 2Q 2026', '203.4, 202.8', '−0.1% and −0.3%'],
        ])
    flat_types = table(
        'Median HDB resale price by flat type, 3Q 2026',
        ['Flat type', 'Deals', 'Median 3Q 2026', '2Q 2026', '3Q 2025', 'Year on year'], [
            ['2-room', '206', '$370,000', '$378,000', '$375,000', '−1.3%'],
            ['3-room', '1,578', '$435,000', '$440,000', '$450,000', '−3.3%'],
            ['4-room', '3,265', '$628,000', '$630,000', '$630,000', '−0.3%'],
            ['5-room', '1,817', '$741,888', '$738,000', '$740,000', '+0.3%'],
            ['Executive', '531', '$920,000', '$920,000', '$900,888', '+2.1%'],
        ])
    budgets = table(
        'Jurong West and Queenstown resale flats within budget in July to September 2026',
        ['Flat and budget', 'Within budget', 'Of those, 60+ years left'], [
            ['<a href="/hdb-prices/jurong-west/#3-room">Jurong West 3-room</a><br>$400,000', '53 of 78', '5 of 53'],
            ['<a href="/hdb-prices/jurong-west/#5-room">Jurong West 5-room</a><br>$600,000', '37 of 113', '33 of 37'],
            ['<a href="/hdb-prices/queenstown/#3-room">Queenstown 3-room</a><br>$500,000', '55 of 105', '0 of 55'],
            ['<a href="/hdb-prices/queenstown/#4-room">Queenstown 4-room</a><br>$1,000,000', '33 of 95', '26 of 33'],
        ])
    leases = table(
        '4-room median resale price by remaining lease, 3Q 2026 against 3Q 2025',
        ['Remaining lease', 'Deals, 3Q 2026', 'Median 3Q 2026', 'Median 3Q 2025', 'Change'], [
            ['Under 60 years', '682', '$545,000', '$560,000', '−2.7%'],
            ['60 to under 80 years', '1,177', '$580,000', '$582,828', '−0.5%'],
            ['80 to under 95 years', '1,406', '$708,888', '$702,000', '+1.0%'],
        ])

    # The official volume and index use a different series. Refresh the
    # registration comparison only after checking the published figures and FAQ.
    resale = json.loads((DATA_DIR / 'resale.json').read_text())
    months = [resale[f'2026-{month}'] for month in (10, 11, 12)]
    quarter = [sale for month in months for sale in month]
    periods = [*months, quarter]

    def prices(sales, kind=None):
        return [float(s['resale_price']) for s in sales if not kind or s['flat_type'] == kind]

    if ([len(month) for month in months] != [2166, 2105, 2058]
            or len(prices(quarter, '4 ROOM')) != 2672
            or median(prices(quarter, '4 ROOM')) != 625000):
        raise ValueError('Check the revised registrations against the 4Q 2026 comparison before publishing')
    monthly_rows = [['All sales', *(f'{len(p):,}' for p in periods)]]
    for label, kind in [('All flats', None), ('3-room', '3 ROOM'), ('4-room', '4 ROOM'), ('5-room', '5 ROOM')]:
        monthly_rows.append([f'{label} median' if kind else 'Median, all flats', *(money(median(prices(p, kind))) for p in periods)])
    monthly_rows.append(['Sales at $1m or more', *(sum(v >= 1000000 for v in prices(p)) for p in periods)])
    monthly = table('HDB resale prices and counts from public records in October to December 2026',
                    ['Measure', 'Oct 2026', 'Nov 2026', 'Dec 2026', '4Q 2026'], monthly_rows)
    body = f'''
<div class="callout"><strong>The short version</strong><p>HDB recorded 7,645 resale transactions in 3Q 2026, up 19.5% from the previous quarter. Its Resale Price Index fell 0.1%. <a href="#3q-2026-resale-prices-by-town">Find a town</a>, <a href="#resale-budgets-by-town">compare budgets</a> or <a href="#october-early-read">see 4Q resale prices</a>.</p></div>

<h2 id="what-hdb-reported-for-3q-2026">What HDB reported for 3Q 2026</h2>
<p>HDB published its final third-quarter figures on 23 October 2026. Its flash estimate on 1 October had pointed to a 0.2% fall; the final figure was a little better.</p>
{official}
<p>On 28 July, HDB removed the 15-month wait for eligible private property owners buying a non-subsidised resale flat without an HDB loan. In its October release, HDB reported no significant increase in the prices or number of flats these buyers purchased.</p>
<p>This is the 3Q 2026 edition. <a href="hdb-resale-prices-2q-2026-by-town.html">The 2Q 2026 edition</a> has the April to June figures.</p>

<div class="article-cta">
  <h3>What is your own flat worth?</h3>
  <p>A town median mixes old and young leases, high and low floors. A free valuation accounts for your remaining lease, floor and condition, not just the town median.</p>
  <div class="article-cta-actions">
    <a href="/valuation.html?propType=HDB" data-cta-location="insights_resale_prices_3q_mid" data-lead-type="valuation">Get a free valuation →</a>
    <a class="article-cta-secondary" href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%20read%20your%20HDB%20resale%20prices%20by%20town%20guide%20and%20would%20like%20to%20ask%20about%20my%20flat%27s%20value." target="_blank" rel="noopener" data-cta-location="insights_resale_prices_3q_mid" data-lead-type="valuation">WhatsApp Joe</a>
  </div>
</div>

<h2 id="median-prices-by-flat-type">Median prices by flat type</h2>
<p>The index tracks price changes across the market. For the dollar amounts below, this guide uses <strong>7,402 public sale records</strong> registered from July to September 2026, downloaded on <time datetime="2026-12-23">23 December 2026</time>. The public dataset excludes some transactions, including sales of part shares and sales between relatives. Use HDB’s 7,645 for the overall volume.</p>
{flat_types}
<p>The five rows cover 7,397 sales. One 1-room flat and four multi-generation flats make up the remaining five. The median price per square foot was $582 for 3-room flats, $609 for 4-room flats and $578 for 5-room flats.</p>

<h2 id="3q-2026-resale-prices-by-town">3Q 2026 resale prices by town</h2>
<p>This table and the cover chart use the public records. The number in brackets is the sales count. A dash means fewer than ten sales. Select a town for a 12-month comparison by street and flat type.</p>
<p><strong>Why can the median differ from HDB’s figure?</strong> For a 3-room flat in Queenstown, <a href="https://www.hdb.gov.sg/-/media/hdb-pulse/news/2026/20261023-3rd-quarter-2026-public-housing-data-and-upcoming-flat-supply/Annex-C.pdf" rel="noopener">HDB’s official 3Q table (Annex C, PDF)</a> reports $491,500. The median of the 105 sales in the public dataset is $450,000. HDB excludes terrace and converted flats, rounds to the nearest $100 and omits medians for groups with fewer than 20 sales. Removing the one terrace flat in those 105 sales still leaves a median of $450,000. Rounding and that exclusion alone cannot explain the gap.</p>
<details class="quarterly-jump">
  <summary>Jump to a town</summary>
  <nav aria-label="Towns in the 3Q 2026 price table">
{jump_links}
  </nav>
</details>
{town_table}
<p>The lowest 4-room medians in these records were in {town_link('JURONG WEST')} ($538,000), {town_link('JURONG EAST')} ($540,944) and {town_link('WOODLANDS')} ($545,000). The highest were in {town_link('QUEENSTOWN')} ($1,065,000) and {town_link('TOA PAYOH')} ($1,023,500), both above $1 million, then {town_link('BUKIT MERAH')} ($934,000). {town_link('TAMPINES')} had the most resale deals of any town, 651. <a href="cheapest-4-room-5-room-hdb-resale-flats.html">The cheapest 4-room and 5-room towns guide</a> ranks every town over six months and separates cheap flats from short leases.</p>

<h2 id="resale-budgets-by-town">What could you buy in Jurong West or Queenstown in 3Q?</h2>
<p>From July to September 2026, 53 of 78 Jurong West 3-room flats sold for $400,000 or less. Five of those 53 had at least 60 years left on the lease. In Queenstown, all 55 of the 3-room flats that sold for $500,000 or less had under 60 years left.</p>
{budgets}
<p>These are registered prices and remaining leases at the time of sale. The 60-year cutoff is an example for comparing the flats. Select a town and flat type to compare the same budget over 12 months, or <a href="/buy/#resale-listings">check a current asking price against recent sales</a>.</p>

<h3 id="three-room-size">Which 3-room flats had at least 70 m² and 60 years left for $400,000 or less?</h3>
<p>In Jurong West, five 3-room flats met all three limits from July to September 2026. All measured 73 m² and were on Jurong West Street 91. Of the 36 Bukit Batok 3-room flats sold for $400,000 or less, 13 had at least 60 years left. Those 13 ranged from 60 to 69 m².</p>
<p>For a full year of sales, compare 3-room prices by floor area in <a href="/hdb-prices/jurong-west/3-room/#by-size">Jurong West</a> and <a href="/hdb-prices/bukit-batok/3-room/#by-size">Bukit Batok</a>. HDB floor areas are approximate.</p>

<h2 id="why-some-town-medians-moved">Why some town medians moved</h2>
<p>The Central Area’s 4-room median fell 38% from a year earlier to $830,000. The median remaining lease fell from 84 years to 58. With just 23 sales each quarter, a handful of newer flats can change the result substantially.</p>
<p>In Toa Payoh, the 4-room median rose 3.8% to $1,023,500. Flats with at least 90 years left made up 61% of sales, up from 40% a year earlier. In Queenstown the median rose 7.8%, while the median remaining lease grew from 86 to 89 years. Neither change tells you how much an individual flat gained.</p>
<p>Here is how 4-room flats with similar remaining leases compared across Singapore.</p>
{leases}
<p>For a flat with less than 60 years left, start with <a href="/neighbour-prices/">sales in the same block or street</a> and check how much lease remained. A town median may include far newer flats. See <a href="hdb-valuation-explained.html#hdb-valuation-result">how to check the HDB valuation result</a> before working out a cash shortfall.</p>

<h2 id="million-dollar-flats">Million-dollar flats</h2>
<p>596 flats sold for $1 million or more between July and September, a record at the time, up from 490 in the second quarter and 480 a year earlier. The count comes from the transaction records. Most were 4-room (241) and 5-room (202) flats, plus 146 executive flats, and 23 of the 26 towns had at least one. Toa Payoh (93), Queenstown (86) and Bukit Merah (56) led. The highest price was $1,720,000 for a 5-room flat on the 19th to 21st floors of Block 1C Cantonment Road, sold in September. For the latest 12 months, see <a href="/hdb-prices/million-dollar-flats.html">million-dollar flats by town and flat type</a>.</p>

<h2 id="october-early-read">What were HDB resale prices in 4Q 2026?</h2>
<p>The median price of a 4-room HDB resale flat was <strong>$625,000 in 4Q 2026</strong>, down $3,000 from 3Q. Across all flat types, the median rose from $638,000 to $645,000. The mix of flats sold matters. For example, 5-room flats accounted for 26% of sales in 4Q, up from 25% in 3Q.</p>
<p>The 4Q figures come from 6,329 public HDB resale records for October to December 2026. Each quarterly median uses individual sales across all three months. HDB’s official Resale Price Index measures price changes separately.</p>
{monthly}
<h3 id="lowest-town-medians-4q">Which towns had the lowest median prices in 4Q?</h3>
<p>Each comparison covers the 24 towns with at least ten sales of that flat type. Follow the town links for a full year of sales by street.</p>
<ul>
  <li><strong>3-room</strong> flats had the lowest median in <a href="/hdb-prices/geylang/#3-room">Geylang</a> at $371,500 (70 sales), followed by <a href="/hdb-prices/jurong-west/3-room/" aria-label="Jurong West 3-room resale prices over 12 months">Jurong West</a> at $376,500 (78).</li>
  <li><strong>4-room</strong> flats in <a href="/hdb-prices/jurong-west/4-room/" aria-label="Jurong West 4-room resale prices over 12 months">Jurong West</a> had a median of $519,000 (140 sales). <a href="/hdb-prices/woodlands/4-room/" aria-label="Woodlands 4-room resale prices over 12 months">Woodlands</a> came next at $535,000 (195).</li>
  <li><strong>5-room</strong> flats in <a href="/hdb-prices/jurong-west/5-room/" aria-label="Jurong West 5-room resale prices over 12 months">Jurong West</a> had the lowest median at $620,000 (119 sales). <a href="/hdb-prices/choa-chu-kang/#5-room">Choa Chu Kang</a> (82) and <a href="/hdb-prices/woodlands/5-room/" aria-label="Woodlands 5-room resale prices over 12 months">Woodlands</a> (128) tied for second at $650,000.</li>
</ul>
<p>With a $600,000 budget in Jurong West, 45 of the 119 5-room sales were within reach. Of those, 39 had at least 60 years left on the lease. In <a href="/hdb-prices/queenstown/#4-room">Queenstown</a>, 33 of 92 4-room flats sold for $1 million or less, including 28 with at least 60 years left. <a href="#resale-budgets-by-town">Compare those budgets in 3Q</a>.</p>
<p>For a longer comparison, see <a href="/hdb-prices/#resale-budgets">sales by budget and lease</a> or <a href="/hdb-prices/#near-mrt">resale prices near MRT stations</a>.</p>

<h2 id="what-it-means-if-you-are-selling-or-buying">What it means if you are selling or buying</h2>
<ul>
  <li><strong>More supply.</strong> HDB estimates that 13,500 BTO flats reach their minimum occupation period in 2026, up from 8,000 in 2025. A flat reaching that date only adds to buyers’ choices if the owner decides to sell.</li>
  <li><strong>Moving from private housing.</strong> The July change applies to certain resale purchases. Check <a href="15-month-wait-out-removed-private-owners-hdb.html">which rules apply if you need a grant or HDB loan</a> before you offer.</li>
  <li><strong>New flats.</strong> HDB <a href="https://www.hdb.gov.sg/hdb-pulse/news/2026/hdb-launches-7964-flats-across-seven-projects-in-nov-2026-bto-sales-exercise" rel="noopener">launched 7,964 flats in November</a>. If you applied, compare the project’s completion date with the date you need to move.</li>
  <li><strong>Selling an older flat.</strong> Compare recent sales of similar flats before setting an asking price. <a href="how-long-to-sell-hdb-singapore-2026.html">How long it takes to sell</a> explains how pricing affects the sale timeline.</li>
</ul>

<h2 id="your-next-steps">Your next steps</h2>
<ol>
  <li>Look up your own block's recent sales on <a href="/neighbour-prices/">neighbour prices</a> and your town page on <a href="/hdb-prices/">HDB prices by town</a>.</li>
  <li>Get a <a href="/valuation.html">free valuation</a> that accounts for your remaining lease, floor and condition, not just the town median.</li>
  <li>If you are selling to upgrade, <a href="/calculator/#repaymentPanel">estimate your next monthly repayment</a> and read <a href="selling-hdb-after-mop-singapore.html">selling after MOP</a>.</li>
</ol>
<p><a href="/#book">Book a call with me</a> to go through your block's numbers. If you are comparing agents, <a href="property-agent-commission-singapore.html">the commission guide</a> sets out what the fee should cover.</p>

<div class="article-cta">
  <h3>Buying a resale flat in one of these towns?</h3>
  <p>Once you have a flat in mind, check how much cash you need on top of your loan and CPF, including any cash over valuation.</p>
  <div class="article-cta-actions">
    <a href="/calculator/#resaleCashPanel" data-calculator="resale_cash_readiness" data-entry-point="resale_prices_guide" data-cta-location="insights_resale_prices_3q_end" data-lead-type="hdb_buyer">Check resale cash needed →</a>
    <a class="article-cta-secondary" href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%20read%20your%20HDB%20resale%20prices%20by%20town%20guide%20and%20would%20like%20help%20buying%20a%20resale%20flat." target="_blank" rel="noopener" data-cta-location="insights_resale_prices_3q_end" data-lead-type="hdb_buyer">Ask Joe about a town</a>
  </div>
</div>

<h2 id="sources-and-review-date">Sources and review date</h2>
<p>First published 31 October 2026. Updated the sales tables on 23 December 2026 and added the floor area comparison on 27 December 2026. Official figures come from HDB's <a href="https://www.hdb.gov.sg/hdb-pulse/news/2026/3rd-quarter-2026-public-housing-data-and-upcoming-flat-supply" rel="noopener">3rd Quarter 2026 public housing data</a> (23 October 2026), the <a href="https://www.hdb.gov.sg/hdb-pulse/news/2026/20261001-Flash-Estimate-of-3rd-Quarter-2026-Resale-Price-Index-and-Upcoming-Flat-Supply" rel="noopener">flash estimate</a> (1 October 2026) and HDB's <a href="https://www.hdb.gov.sg/hdb-pulse/news/2026/removal-of-the-15-month-wait-out-period-for-private-residential-property-owners" rel="noopener">wait-out announcement</a> (28 July 2026) for MOP supply. The 3Q town table, lease comparisons and budget counts use HDB’s <a href="https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view" rel="noopener">resale flat prices dataset</a> on data.gov.sg (Singapore Open Data Licence), downloaded 23 December 2026. The 4Q comparison uses the same dataset downloaded on <time datetime="2027-01-01">1 January 2027</time>, grouped by registration month. The revised file lists 2,166 October sales, one fewer than the December download.</p>
'''
    faqs = [
        ('Did HDB resale prices fall in 3Q 2026?', 'Barely. HDB’s Resale Price Index fell 0.1% in the third quarter of 2026 to 202.5, its third small quarterly fall in a row. Resale transactions rose 19.5% on the quarter to 7,645, so more flats sold at almost the same prices.'),
        ('What is the median price of a 4-room HDB resale flat in 3Q 2026?', 'The median 4-room resale price was $628,000 in July to September 2026, based on 3,265 transactions in HDB’s data.gov.sg records. That is 0.3% below a year earlier. Town medians ranged from $538,000 in Jurong West to $1,065,000 in Queenstown.'),
        ('Which towns had the lowest 4-room resale prices in 3Q 2026?', 'In the public sale records, Jurong West had the lowest 4-room median in 3Q 2026 at $538,000, followed by Jurong East at $540,944 and Woodlands at $545,000. Compare flats with similar remaining leases before making an offer.'),
        ('How many HDB flats sold for $1 million or more in 3Q 2026?', '596 flats sold for $1 million or more between July and September 2026 in HDB’s transaction records, a record at the time, up from 490 in the second quarter. Toa Payoh, Queenstown and Bukit Merah had the most.'),
        ('What was the median price of a 4-room HDB resale flat in 4Q 2026?', 'The median was $625,000 across 2,672 publicly recorded 4-room sales in Singapore from October to December 2026. Jurong West had the lowest town median at $519,000 across 140 sales, among 24 towns with at least ten 4-room sales.'),
    ]
    return dict(slug='hdb-resale-prices-3q-2026-by-town', title='HDB Resale Prices 3Q 2026 by Town', cat='Market data', mins=9,
                published='2026-10-31', modified='2027-01-01', quarterly=True,
                headline='HDB resale prices in 3Q 2026 by town: more flats sold, prices barely moved',
                crumb='HDB resale prices 3Q 2026',
                desc='Compare HDB resale prices by town in 3Q 2026 with 4Q medians from 6,329 public sales. See which Jurong West and Queenstown flats sold within budget.',
                og_desc='The 4-room median was $628,000 in 3Q 2026 and $625,000 in 4Q. Compare prices, remaining leases and budgets by town using HDB resale records.',
                lede='From July to September 2026, the median resale price was $435,000 for a 3-room flat, $628,000 for a 4-room flat and $741,888 for a 5-room flat. Check your town’s sales and see how much lease buyers got for their money.',
                card='Compare 3Q prices by town with 6,329 public sales in 4Q. See how many 5-room flats in Jurong West sold for $600,000 or less with at least 60 years left.',
                body=body, faqs=faqs,
                disclaimer='This guide is general market information, not a valuation or financial advice. Medians describe transactions that happened, not what a particular flat will fetch. Get a valuation for your own flat before setting a price.',
                related_top=[('/hdb-prices/', 'HDB resale prices by town'), ('/neighbour-prices/', 'Your block’s sold prices')])
ARTICLES.append(('hdb-resale-prices-3q-2026-by-town', a1))

# ================================================================ 2. wait-out removal
def a2():
    body = '''
<div class="callout"><strong>The short version</strong><p>Since <strong>28 July 2026</strong>, private property owners and former owners can buy an HDB resale flat of any size straight away, with no 15-month wait. Three conditions apply: the flat is bought without grants, it is bought without an HDB loan, and every private property is sold within six months of the flat purchase completing. Anyone who wants a subsidised flat, a new EC or an HDB loan still waits <strong>30 months</strong> after selling their private home.</p></div>

<h2 id="what-changed-on-28-july-2026">What changed on 28 July 2026</h2>
<p>HDB announced the change on 28 July 2026, effective immediately, as the Minister for National Development spoke at the Singapore Economic Review Conference. The rule it removed dated from the 30 September 2022 cooling measures. Private owners who sold their home had to wait 15 months before buying a resale flat. The only exemption was for citizens aged 55 and above moving to a 4-room or smaller flat.</p>
<table aria-label="Private property owners buying an HDB flat: rules before and after 28 July 2026">
  <thead><tr><th scope="col">Situation</th><th scope="col">Before 28 July 2026</th><th scope="col">From 28 July 2026</th></tr></thead>
  <tbody>
    <tr><th scope="row">Non-subsidised resale flat, no HDB loan, any age, any flat size</th><td>15-month wait after selling (except 55+ buying 4-room or smaller)</td><td>No wait. Sell all private property within six months of completing the flat purchase</td></tr>
    <tr><th scope="row">Resale flat with housing grants</th><td>30-month wait</td><td>30-month wait (unchanged)</td></tr>
    <tr><th scope="row">New flat from HDB, with or without grants</th><td>30-month wait</td><td>30-month wait (unchanged)</td></tr>
    <tr><th scope="row">New EC from a developer</th><td>30-month wait</td><td>30-month wait (unchanged)</td></tr>
    <tr><th scope="row">Any HDB flat bought with an HDB housing loan</th><td>30-month wait</td><td>30-month wait (unchanged)</td></tr>
  </tbody>
</table>
<p>HDB gave two reasons. First, resale prices have eased: the Resale Price Index fell 0.1% in the first quarter and 0.3% in the second, after five quarters of slow or no growth. Second, many more flats are reaching the end of their minimum occupation period (MOP): 8,000 in 2025, 13,500 in 2026, 15,000 in 2027 and 19,500 in 2028. The quarter's figures are in <a href="hdb-resale-prices-2q-2026-by-town.html">HDB resale prices 2Q 2026 by town</a>.</p>

<h2 id="what-happened-after-the-change">What happened after the change</h2>
<p>HDB's figures for the third quarter, the first to include the change, came out on 23 October 2026. Resale sales rose 19.5% to 7,645 flats while the Resale Price Index slipped another 0.1%. HDB said it had not seen a significant increase in the prices or the number of resale flats bought by private owners and former private owners since the wait-out was removed. In other words, the extra sales came mostly from ordinary buyers and sellers, and private owners have not pushed prices up so far. <a href="hdb-resale-prices-3q-2026-by-town.html">HDB resale prices 3Q 2026 by town</a> has the full figures.</p>

<h2 id="the-conditions-that-still-apply">The conditions that still apply</h2>
<ul>
  <li><strong>An HFE letter first.</strong> Private owners must get an HDB Flat Eligibility (HFE) letter before buying a resale flat, as every buyer does. The <a href="hfe-letter-singapore-guide.html">HFE letter guide</a> explains the timing.</li>
  <li><strong>No HDB loan.</strong> The flat must be paid for with a bank loan, CPF savings and cash. With an HDB loan, the 30-month wait still applies.</li>
  <li><strong>No grants.</strong> This covers only non-subsidised resale flats. With the <a href="enhanced-cpf-housing-grant-singapore.html">Enhanced CPF Housing Grant</a> or any other <a href="hdb-resale-grants-singapore.html">resale grant</a>, the 30-month wait applies.</li>
  <li><strong>Sell within six months.</strong> HDB requires all private residential property, in Singapore or overseas, to be sold within six months of completing the resale flat purchase.</li>
  <li><strong>Normal resale rules.</strong> Every other resale rule still applies, including the five-year MOP on the flat you buy.</li>
</ul>

<h2 id="stamp-duty-and-bank-loans-during-the-overlap">Stamp duty and bank loans during the overlap</h2>
<p>The new sequence means owning two homes for a while: the flat you have just bought and the private home you still have to sell. Two costs follow from that.</p>
<p><strong>Additional buyer's stamp duty (ABSD).</strong> IRAS's published answer for a Singapore citizen who owns a private home and buys an HDB resale flat is that ABSD remission is given upfront, because HDB requires the private home to be sold within six months. That citizen doesn't pay ABSD on the flat. Buyer's stamp duty still applies as usual; the <a href="/stamp-duty-calculator/">stamp duty calculator</a> works it out. If you are a permanent resident, or your ownership is unusual, confirm with IRAS before signing.</p>
<p><strong>Bank loan limits.</strong> A bank loan for a flat is capped at 75% of its price or valuation, whichever is lower, if you have no other housing loan. If your private home still has a mortgage when you take the new loan, MAS limits drop to 45%. On a $700,000 flat, that is the difference between borrowing $525,000 and $315,000. Most downgraders should therefore sell first, or pay off the private mortgage, before taking the flat's loan. <a href="hdb-loan-vs-bank-loan-singapore.html">HDB loan vs bank loan</a> and <a href="msr-vs-tdsr-singapore.html">MSR vs TDSR</a> explain the tests the bank will apply. Your CPF usage also depends on the flat's remaining lease; see <a href="use-cpf-buy-hdb-flat-singapore.html">using CPF to buy an HDB flat</a>.</p>

<h2 id="if-you-already-applied-or-appealed">If you already applied or appealed</h2>
<ul>
  <li><strong>You hold a valid HFE letter and your plans haven't changed:</strong> you are not affected.</li>
  <li><strong>Your HFE application was still being processed on 28 July:</strong> HDB updates your eligibility automatically. You don't need to do anything.</li>
  <li><strong>You had appealed for a waiver of the 15-month wait:</strong> you don't need to wait for HDB's reply. You can apply for an HFE letter directly, and HDB said it would contact appellants.</li>
  <li><strong>You are 55 or older and were exempted to buy a 4-room or smaller flat:</strong> if you now want a 5-room or larger flat, you can cancel your HFE letter and apply for a new one. HDB said it would tell affected buyers by email.</li>
</ul>

<h2 id="what-private-owners-should-do-now">What private owners should do now</h2>
<ol>
  <li><strong>Decide how you will pay first.</strong> If you need an HDB loan or a grant, nothing has changed for you: sell, wait 30 months, then buy. The shorter route only works with a bank loan, CPF and cash.</li>
  <li><strong>Work out your cash position.</strong> Add up what your private home will realistically sell for, the mortgage payoff, and the flat's downpayment and fees. The <a href="hdb-downpayment-cash-cpf-grants.html">downpayment guide</a> covers the cash-and-CPF split.</li>
  <li><strong>Choose an order.</strong> Selling first gives you the 75% loan limit and no deadline. Buying first gets you the flat you want but starts a six-month clock and may cut your loan to 45%. For most households with a mortgage, selling first, or at least agreeing the sale first, is the safer order.</li>
  <li><strong>Plan the six months.</strong> The clock starts when the flat purchase completes, not when you sign the option. Price the private home to sell within that window.</li>
</ol>

<h2 id="what-hdb-sellers-should-expect">What HDB sellers should expect</h2>
<p>For people selling a flat, the change adds buyers. The biggest effect is on flats that private owners want and that were previously off limits to most of them: 5-room and executive flats, flats in mature towns near family, and newer flats with long leases. Before 28 July, a 60-year-old downsizing from a condo could buy only a 4-room or smaller flat without waiting; now any private owner can buy any size.</p>
<p>These buyers bring more cash and less need for grants or HDB loans. They are more likely to accept a valuation gap and to compare your flat with a small condo. Overpricing still backfires: MOP supply keeps rising, and the index is still slipping. <a href="how-long-to-sell-hdb-singapore-2026.html">How long it takes to sell an HDB flat</a> and <a href="selling-hdb-after-mop-singapore.html">selling an HDB flat after MOP</a> cover the sale itself.</p>

<h2 id="your-next-steps">Your next steps</h2>
<ol>
  <li>Check what your target flats actually sold for on <a href="/neighbour-prices/">neighbour prices</a> or the <a href="/hdb-prices/">town price pages</a>.</li>
  <li>Get a <a href="/valuation.html">valuation</a> for the home you are selling, whether it is private or HDB.</li>
  <li>Ask your bank to confirm your loan limit for each order of sale. Use the quoted amount, term and rate to <a href="/calculator/#repaymentPanel">compare monthly repayments</a>. The HDB flat budget tool assumes a first housing loan and can overstate your budget if another housing loan is outstanding.</li>
</ol>
<p><a href="/#book">Book a call with me</a> to work out the sell-first or buy-first order for your household. If you need two agents for two transactions, <a href="property-agent-commission-singapore.html">the commission guide</a> explains what each fee should cover.</p>

<h2 id="sources-and-review-date">Sources and review date</h2>
<p>Reviewed 31 Oct 2026 against HDB's release <a href="https://www.mnd.gov.sg/newsroom/press-releases/view/removal-of-the-15-month-wait-out-period-for-private-residential-property-owners-purchasing-non-subsidised-hdb-resale-flats" rel="noopener">Removal of the 15-month wait-out period</a> (28 July 2026, published on MND's site and <a href="https://www.hdb.gov.sg/hdb-pulse/news/2026/removal-of-the-15-month-wait-out-period-for-private-residential-property-owners" rel="noopener">HDB's</a>), the <a href="https://www.mnd.gov.sg/newsroom/press-releases/view/joint-mas-mnd-hdb-press-release-measures-to-promote-sustainable-conditions-in-the-property-market-by-ensuring-prudent-borrowing-and-moderating-demand" rel="noopener">joint MAS–MND–HDB release</a> of 29 September 2022 that introduced the wait, IRAS's <a href="https://ask.gov.sg/iras/questions/cln4esmvj003o5v0xawe9oj18" rel="noopener">answer on ABSD for downgraders</a>, and MAS's <a href="https://www.mas.gov.sg/regulation/explainers/new-housing-loans/loan-tenure-and-loan-to-value-limits" rel="noopener">loan tenure and loan-to-value limits</a>. The third-quarter figures and HDB's comment on private owners' purchases are from HDB's <a href="https://www.hdb.gov.sg/hdb-pulse/news/2026/3rd-quarter-2026-public-housing-data-and-upcoming-flat-supply" rel="noopener">3rd Quarter 2026 public housing data</a> (23 October 2026). The 45% figure assumes a loan tenure of up to 30 years that ends by age 65; longer loans have lower limits.</p>
'''
    faqs = [
        ('Has the 15-month wait-out period been removed?', 'Yes. From 28 July 2026, private property owners and former owners can buy a non-subsidised HDB resale flat of any size without waiting 15 months, provided they do not take an HDB housing loan and sell all private residential property within six months of completing the flat purchase.'),
        ('Does the 30-month wait-out still apply?', 'Yes. Private property owners who want a new HDB flat, a resale flat with housing grants, a new executive condominium from a developer, or an HDB housing loan must still wait 30 months after selling their private property.'),
        ('Do I pay ABSD if I buy an HDB resale flat before selling my condo?', 'IRAS’s published answer for a Singapore citizen downgrading from private property is that ABSD remission is given upfront, because HDB requires the private property to be sold within six months. Buyer’s stamp duty still applies. Permanent residents and unusual ownership structures should confirm with IRAS.'),
        ('Can a private property owner take a bank loan for an HDB flat?', 'Yes, and it is the only loan available under the new route. The bank limit is 75% of the price or valuation with no other outstanding housing loan, but falls to 45% if the private property still has a mortgage, so many owners sell or redeem the mortgage first.'),
    ]
    return dict(slug='15-month-wait-out-removed-private-owners-hdb', title='15-Month Wait-Out Removed: What Owners Do Now', cat='Housing policy', mins=7, modified='2026-12-27',
                headline='The 15-month wait-out is gone: what private owners and HDB sellers should do now',
                crumb='15-month wait-out removed',
                desc='Since 28 July 2026, private owners can buy a resale flat without grants or an HDB loan with no 15-month wait. Conditions, ABSD, loan limits and next steps.',
                og_desc='From 28 July 2026, private owners can buy a non-subsidised resale flat of any size straight away. The conditions that remain, stamp duty, loan limits and the order to sell in.',
                lede='HDB removed the 15-month wait-out for private property owners on 28 July 2026. The headline is simple, but the conditions, the 30-month rule that remains and the loan limits during the overlap decide whether the faster route works for you.',
                card='Private owners can now buy any resale flat straight away. The conditions that remain, ABSD, bank loan limits and whether to sell or buy first.',
                body=body, faqs=faqs,
                disclaimer='This guide is general education, not legal, tax or financial advice. HDB decides eligibility, IRAS decides stamp duty and banks decide loans on your own circumstances. Check the official sources linked above before you sign an option to purchase.',
                related_top=[('/calculator/#repaymentPanel', 'Monthly repayment calculator'), ('/stamp-duty-calculator/', 'Stamp duty calculator')])
ARTICLES.append(('15-month-wait-out-removed-private-owners-hdb', a2))

# ================================================================ 3. cheapest 4-room / 5-room
def a3():
    # The commentary and chart caption describe this exact six-month snapshot.
    if cheap.get('months') != [f'2026-{month:02}' for month in range(7, 13)]:
        raise ValueError('Check the cheapest window and re-run analyse.py before rebuilding this guide')
    if cheap.get('budgets') != {'4 ROOM': 500000, '5 ROOM': 600000}:
        raise ValueError('Check the price limits and re-run analyse.py before rebuilding this guide')
    for ft, total, within, long in [('4 ROOM', 5937, 610, 57), ('5 ROOM', 3484, 307, 196)]:
        if len(cheap[ft]) != 26 or sum(x['n'] for x in cheap[ft]) != total:
            raise ValueError(f'Check the {ft} ranking against the article before publishing')
        if sum(x['within'] for x in cheap[ft]) != within or sum(x['within70'] for x in cheap[ft]) != long:
            raise ValueError(f'Check the {ft} budget counts against the article before publishing')
        if any('low70' not in x for x in cheap[ft]):
            raise ValueError('Re-run analyse.py to add lowest sales for flats with 70+ years left')
        lowest = min(x['low'] for x in cheap[ft])
        lowest70 = min(x['low70'] for x in cheap[ft] if x['n70'])
        expected = (320000, 443000) if ft == '4 ROOM' else (420000, 485000)
        if (lowest, lowest70) != expected:
            raise ValueError(f'Check the {ft} lowest sales against the article before publishing')

    def table(ft, size):
        budget = cheap['budgets'][ft]

        def price_cell(amount, count, matches, lowest):
            if not count:
                return '<span>Median —</span><small data-total="0"><b>0</b> sales</small>'
            low = f'<small data-low="{lowest}">Lowest {money(lowest)}</small>' if count >= 10 else ''
            return f'<span>Median {amount}</span><small data-total="{count}"><b>{matches}</b> of {count} sales at ${budget // 1000}k or less</small>{low}'

        columns = ['Rank', 'Town', 'All leases', '70+ years left', 'Lease, all sales', 'Size, all sales']
        heads = ''.join(f'<th scope="col" role="columnheader">{name}</th>' for name in columns)
        rows = []
        previous = None
        for i, x in enumerate(cheap[ft], 1):
            if x['med'] != previous:
                rank = i
                previous = x['med']
            long_median = x['med70'] if x['n70'] >= 10 else None
            long_price = money(long_median) if long_median is not None else '—'
            town = x['town']
            base = f'hdb-prices/{town_slug(town)}'
            guide = f'{base}/{size}-room'
            href = f'/{guide}/' if (ROOT / guide / 'index.html').is_file() else f'/{base}/#{size}-room'
            name = town_label(town)
            link = f'<a href="{href}" aria-label="{name} {size}-room sales over 12 months">{name}</a>'
            values = [rank, link, price_cell(money(x['med']), x['n'], x['within'], x['low']),
                      price_cell(long_price, x['n70'], x['within70'], x['low70']), f'{x["lease"]:.1f} yrs', f'{x["sqm"]:g} m²']
            cells = []
            for name, value in zip(columns, values):
                if name == 'Town':
                    cells.append(f'<th scope="row" role="rowheader">{value}</th>')
                else:
                    cells.append(f'<td role="cell" data-label="{name}">{value}</td>')
            prices = f'data-all="{x["med"]}"'
            if long_median is not None:
                prices += f' data-long="{long_median}"'
            rows.append(f'    <tr role="row" {prices}>{"".join(cells)}</tr>')
        targets = ''.join(f'<span id="rank-{size}-{sort}{lease}"></span>'
                          for sort in ('median', 'lowest') for lease in ('', '-70'))
        return f'''<div class="hdb-ranking">
  <p class="rank-period" id="rank-{size}-budget"><span id="rank-{size}-budget-70">{targets}{size}-room flats · July to December 2026</span>
    <small>Choose a town to see 12 months of sales across all leases.</small>
    <noscript>Ranks use the median for all leases. Both lease groups are shown.</noscript></p>
  <div class="rank-options" data-type="{size}-room" data-from="{cheap['months'][0]}" data-to="{cheap['months'][-1]}" hidden>
    <label>Lease left<br>
      <select id="rank-{size}" aria-label="Lease left for {size}-room flats">
        <option value="all">All leases</option>
        <option value="long">70+ years left</option>
      </select>
    </label>
    <label hidden>Rank towns by<br>
      <select id="rank-by-{size}" aria-label="Rank towns by price or sales for {size}-room flats" data-budget="{money(budget)}">
        <option value="price">Lowest median</option>
        <option value="count">Most in budget</option>
        <option value="low" hidden disabled>Lowest sale</option>
      </select>
    </label>
    <span role="status"></span>
  </div>
<table aria-label="Median {size}-room HDB resale price by town, July to December 2026" role="table">
  <thead role="rowgroup"><tr role="row">{heads}</tr></thead>
  <tbody role="rowgroup">
{chr(10).join(rows)}
  </tbody>
</table>
</div>'''

    body = f'''
<div class="callout rank-leaders"><strong>Which towns had the most sales within budget?</strong>
<p>Compare each town’s sales with the Singapore total for July to December 2026.</p>
<p id="limit-4"><b>4-room flats at $500,000 or less</b></p>
<a href="#rank-4-budget" aria-describedby="limit-4"><span>All leases</span> <b>Yishun · 118 of 610</b></a>
<a href="#rank-4-budget-70" aria-describedby="limit-4"><span>70+ years left</span> <b>Woodlands · 16 of 57</b></a>
<p id="limit-5"><b>5-room flats at $600,000 or less</b></p>
<a href="#rank-5-budget" aria-describedby="limit-5"><span>All leases</span> <b>Jurong West · 82 of 307</b></a>
<a href="#rank-5-budget-70" aria-describedby="limit-5"><span>70+ years left</span> <b>Sembawang · 42 of 196</b></a>
<noscript>The tables are ordered by median price. Each town’s row also shows sales within budget.</noscript>
<p><a href="#what-the-cheapest-flats-actually-sold-for">See the lowest individual sales</a></p></div>

<h2 id="how-this-ranking-works">How this ranking works</h2>
<p>The tables cover <strong>5,937 four-room and 3,484 five-room sales</strong> registered from July to December 2026. “Lowest sale” compares the least expensive flat sold in each town. “Lowest median” compares the middle price of each group. Both use all sales that meet the lease filter. We show prices only for groups of at least ten sales.</p>
<p>For a full year of sales across Singapore, by town, floor and lease, see <a href="/hdb-prices/4-room-flat-prices.html">4-room flat prices</a> and <a href="/hdb-prices/5-room-flat-prices.html">5-room flat prices</a>.</p>
<p>“Most in budget” ranks towns by how many flats sold at or below the price limit. Ties share a rank. The number of homes available today can differ.</p>
<p>Lease left and floor area are medians for all sales of that flat type in the town. The 70-year comparison uses the lease left at registration. Check <a href="use-cpf-buy-hdb-flat-singapore.html">how the remaining lease affects CPF use</a> for your own purchase.</p>

<div class="article-cta">
  <h3>Check the repayment before you pick a town</h3>
  <p>Put a price from the tables below into the HDB loan calculator to see the monthly instalment, then compare it with what your household can pay each month.</p>
  <div class="article-cta-actions">
    <a href="/calculator/" data-calculator="repayment" data-entry-point="cheapest_towns_guide" data-cta-location="insights_cheapest_towns_mid" data-lead-type="hdb_buyer">Estimate the monthly repayment →</a>
    <a class="article-cta-secondary" href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%20read%20your%20guide%20to%20the%20cheapest%20HDB%20resale%20towns%20and%20would%20like%20help%20shortlisting%20flats." target="_blank" rel="noopener" data-cta-location="insights_cheapest_towns_mid" data-lead-type="hdb_buyer">Ask Joe about these towns</a>
  </div>
</div>

<h2 id="cheapest-4-room-resale-flats-by-town">Cheapest 4-room resale flats by town</h2>
<p>{town_link('JURONG WEST')} had the lowest 4-room median at $530,000 across 313 sales. {town_link('JURONG EAST')} and {town_link('WOODLANDS')} shared second place at $540,000. Among flats with at least 70 years left, Woodlands had the lowest median at $555,000 across 276 sales.</p>
<a class="launch-skip" href="#cheapest-5-room-resale-flats-by-town">Skip to 5-room prices</a>
{table('4 ROOM', 4)}
<p>Of the 610 four-room flats sold for $500,000 or less, 57 had at least 70 years left. The cheapest of those was a 90 m² flat at Block 5A Marsiling Drive in Woodlands. It sold for $443,000 in September with 74 years and 8 months left.</p>

<h2 id="cheapest-5-room-resale-flats-by-town">Cheapest 5-room resale flats by town</h2>
<p>{town_link('JURONG WEST')} had the lowest 5-room median at $622,000. For flats with at least 70 years left, it also had the lowest median at $630,000 across 134 sales. {town_link('SEMBAWANG')} came next at $639,000. All 138 Sembawang sales had at least 70 years left.</p>
<a class="launch-skip" href="#what-the-cheapest-flats-actually-sold-for">Skip to the lowest individual sales</a>
{table('5 ROOM', 5)}
<p>Of the 307 five-room flats sold for $600,000 or less, 196 had at least 70 years left. The cheapest of those was a 111 m² flat in {town_link('CHOA CHU KANG')}. It sold for $485,000 in September at Block 683A Choa Chu Kang Crescent with 74 years and 11 months left.</p>
<script type="module" src="/assets/hdb-town-ranking.mjs"></script>

<h2 id="what-the-cheapest-flats-actually-sold-for">What the cheapest flats actually sold for</h2>
<p>A 92 m² <strong>4-room flat sold for $320,000</strong> at Block 97 Geylang Bahru in December. HDB recorded a storey range of 10 to 12 and 51 years and 2 months left on the lease. It was the only four-room sale below $380,000 in Singapore during these six months. The median across all 176 <a href="/hdb-prices/kallang-whampoa/#4-room">Kallang/Whampoa four-room sales</a> was $879,000.</p>
<p>All 21 four-room flats that sold for under $420,000 had less than 60 years left on their leases. To see what a similar flat sold for, compare homes on the same street with a similar floor area and lease.</p>
<p>The cheapest <strong>5-room flat sold for $420,000</strong> at Block 198 Boon Lay Drive in Jurong West in July, with 49 years and 5 months left. These are individual sales. To compare another block, <a href="/neighbour-prices/">look up recent transactions</a> and check the size, floor and lease. For a shorter comparison period, see <a href="hdb-resale-prices-3q-2026-by-town.html">HDB resale prices in the third quarter of 2026</a>.</p>

<h2 id="stretching-the-budget-grants-and-loans">Stretching the budget: grants and loans</h2>
<p>First-timers buying a resale flat may be able to take a CPF housing grant, the Enhanced CPF Housing Grant and the Proximity Housing Grant. The <a href="hdb-resale-grants-singapore.html">resale grants guide</a> and <a href="enhanced-cpf-housing-grant-singapore.html">EHG guide</a> set out the current amounts and the 2026 income ceilings from <a href="hdb-income-ceiling-2026-ndr-changes.html">the August changes</a>. For the loan, <a href="hdb-loan-eligibility-singapore.html">HDB loan eligibility</a> and <a href="hdb-loan-vs-bank-loan-singapore.html">HDB loan vs bank loan</a> cover the options, and <a href="hdb-downpayment-cash-cpf-grants.html">the downpayment guide</a> shows how much cash you need upfront. If you own private property, check <a href="15-month-wait-out-removed-private-owners-hdb.html">the conditions for buying a resale flat</a> first.</p>

<h2 id="your-next-steps">Your next steps</h2>
<ol>
  <li>Use the <a href="/calculator/#hdb-budget">HDB flat budget calculator</a> to estimate a price ceiling. Enter usable CPF funds only once. The tool does not determine which grants you qualify for.</li>
  <li>Open a town name to compare the street prices for that flat size over 12 months.</li>
  <li>Get your <a href="hfe-letter-singapore-guide.html">HFE letter</a> before you view seriously, so you know your grants and loan.</li>
  <li>If you are also selling, get a <a href="/valuation.html">valuation</a> and check the <a href="how-long-to-sell-hdb-singapore-2026.html">selling timeline</a>.</li>
</ol>
<p><a href="/#book">Book a call with me</a> to compare specific blocks in the towns you are considering. For newer homes, <a href="new-condo-launches-2026-2027-calendar.html">the new launch calendar</a> lists every condo and EC coming up.</p>

<div class="article-cta">
  <h3>Comparing blocks in these towns?</h3>
  <p>Send Joe the towns and flat type you are looking at. He can go through recent sales, remaining lease and upgrading history block by block before you view.</p>
  <a href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%20read%20your%20guide%20to%20the%20cheapest%20HDB%20resale%20towns%20and%20would%20like%20to%20compare%20some%20blocks." target="_blank" rel="noopener" data-cta-location="insights_cheapest_towns_end" data-lead-type="hdb_buyer">WhatsApp Joe about a block →</a>
</div>

<h2 id="sources-and-review-date">Sources and review date</h2>
<p>Prices and sale counts checked <time datetime="2027-01-01">1 January 2027</time> against <a href="https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view" rel="noopener">HDB resale registrations on data.gov.sg</a> under the Singapore Open Data Licence. The six complete months run from July to December 2026. The town links show a separate 12-month view. Registered prices describe past sales. Ask the seller whether a particular flat is available.</p>
'''
    faqs = [
        ('What was the cheapest 4-room resale flat in Singapore?', 'From July to December 2026, the lowest registered 4-room resale price was $320,000 at Block 97 Geylang Bahru in Kallang/Whampoa. The 92 m² flat had 51 years and 2 months left on its lease. The town median for 4-room flats was $879,000.'),
        ('Which town had the lowest median price for a 4-room HDB flat?', 'Jurong West had a median of $530,000 across 313 sales from July to December 2026. Jurong East and Woodlands shared second place at $540,000. For flats with at least 70 years left, Woodlands had the lowest median at $555,000 across 276 sales.'),
        ('Can a $500,000 budget buy a 4-room HDB flat with at least 70 years left?', 'HDB recorded 610 four-room sales at $500,000 or less from July to December 2026. Of those, 57 had at least 70 years left at registration. The lowest was $443,000 in Woodlands.'),
        ('Which town had the cheapest 5-room HDB resale flats?', 'Jurong West had both the lowest individual 5-room sale at $420,000 and the lowest town median at $622,000 from July to December 2026. Its median for 5-room flats with at least 70 years left was $630,000.'),
    ]
    return dict(slug='cheapest-4-room-5-room-hdb-resale-flats', title='Cheapest 4-Room and 5-Room HDB Resale Towns', cat='Buying', mins=7, modified='2027-01-01',
                headline='Cheapest 4-room and 5-room HDB resale flats in Singapore',
                crumb='Cheapest 4-room and 5-room resale flats',
                desc='The lowest 4-room HDB sale was $320,000 at Geylang Bahru. Compare 4-room and 5-room prices in 26 towns by budget and lease, July to December 2026.',
                og_desc='The lowest 4-room HDB sale was $320,000 at Geylang Bahru. Compare 4-room and 5-room prices in 26 towns by budget and lease, July to December 2026.',
                lede='From July to December 2026, the cheapest 4-room HDB resale flat sold for $320,000 at Block 97 Geylang Bahru. The lowest 5-room sale was $420,000 in Jurong West. Jurong West also had the lowest town medians for both 4-room ($530,000) and 5-room flats ($622,000).',
                card='Compare 9,421 sales across 26 towns. Find four-room flats that sold for up to $500,000 and five-room flats up to $600,000. Filter by remaining lease.',
                body=body, faqs=faqs,
                disclaimer='This guide is general market information, not financial advice. Medians describe past transactions; grants, CPF usage and loans are decided by HDB, CPF Board and banks on your own application. Verify your eligibility before you commit.',
                related_top=[('/hdb-prices/', 'HDB resale prices by town'), ('/calculator/#hdb-budget', 'HDB flat budget calculator')])
ARTICLES.append(('cheapest-4-room-5-room-hdb-resale-flats', a3))

# ================================================================ 4. rental market 3Q 2026
# The 2Q 2026 edition (singapore-rental-market-2q-2026.html) is kept as a static page:
# its prose quotes 2Q figures, so it is no longer rebuilt from the current quarter's data.
def a4():
    def town_table(label, columns, data):
        # Use one set of headings for both the desktop columns and phone labels.
        headers = ''.join(f'<th scope="col" role="columnheader">{esc(name)}</th>' for name in columns)
        rows = []
        for link, *values in data:
            assert len(values) == len(columns) - 1
            cells = ''.join(f'<td role="cell" data-label="{esc(name)}">{esc(value)}</td>'
                            for name, value in zip(columns[1:], values))
            rows.append(f'    <tr role="row"><th scope="row" role="rowheader">{link}</th>{cells}</tr>')
        body = '\n'.join(rows)
        return f'''<table class="resale-compare rent-towns" aria-label="{esc(label)}" role="table">
  <thead role="rowgroup"><tr role="row">{headers}</tr></thead>
  <tbody role="rowgroup">
{body}
  </tbody>
</table>'''

    rows = []
    towns = sorted(t2.keys())
    for town in towns:
        r3, r4, r5 = rent_of(RENT_QUARTER, town, '3-RM'), rent_of(RENT_QUARTER, town, '4-RM'), rent_of(RENT_QUARTER, town, '5-RM')
        r4y = rent_of(RENT_YEAR_AGO, town, '4-RM')
        if not any([r3, r4, r5]):
            continue
        ch = f"{(r4 / r4y - 1) * 100:+.1f}%" if r4 and r4y else '—'
        ch = ch.replace('+0.0%', '0.0%').replace('-', '−')
        f = lambda v: money(v) if v else '—'
        rental_link = f'<a href="/hdb-prices/{town_slug(town)}/#rent">{town_label(town)}</a>'
        rows.append((rental_link, f(r3), f(r4), ch, f(r5)))
    rent_table = town_table('HDB median monthly rent by town and flat type, 3Q 2026',
                            ('Town', '3-room', '4-room', '4-room, year on year', '5-room'), rows)
    y4 = sorted([('4 ROOM', t, rent_of(RENT_QUARTER, t, '4-RM'), int(rec['4 ROOM']['med']), rec['4 ROOM']['n'], rent_of(RENT_QUARTER, t, '4-RM') * 12 / rec['4 ROOM']['med'] * 100)
                 for t, rec in t2.items() if rec['4 ROOM']['n'] >= MIN_DEALS_YIELD and rent_of(RENT_QUARTER, t, '4-RM')], key=lambda y: -y[5])
    yield_table = town_table('Indicative gross rental yield for 4-room HDB flats by town, 3Q 2026',
                             ('Town (4-room)', 'Median rent', 'Median resale price', 'Gross yield', 'Resale records'),
                             [(town_link(town), money(rent), money(price), f'{rate:.1f}%', str(count))
                              for _, town, rent, price, count, rate in y4])
    body = f'''
<div class="callout"><strong>How much does it cost to rent a 4-room HDB flat?</strong><p>In 3Q 2026, the middle half of monthly rents in Singapore’s public 4-room records fell between <strong>$3,100 and $3,700</strong>. HDB’s town medians ranged from $3,000 in Bukit Panjang to $4,800 in the Central Area.</p>
<p><a href="#hdb-median-rents-by-town">Check rents by town</a>, <a href="#hdb-rents-after-september">see October and November rents</a> or <a href="#rental-renewal">compare a renewal with a month of vacancy</a>.</p></div>

<h2 id="the-official-3q-2026-figures">The official 3Q 2026 figures</h2>
<table aria-label="HDB and URA official rental market figures for 3Q 2026">
  <thead><tr><th scope="col">Measure</th><th scope="col">3Q 2026</th><th scope="col">Change</th></tr></thead>
  <tbody>
    <tr><th scope="row">HDB applications approved to rent out a flat</th><td>9,381</td><td>−6.2% on 2Q (10,002); −7.3% on 3Q 2025 (10,123)</td></tr>
    <tr><th scope="row">HDB flats rented out, end of quarter</th><td>59,378</td><td>+0.9% on 2Q (58,855)</td></tr>
    <tr><th scope="row">URA private rental index</th><td>—</td><td>+1.3% (2Q: +0.7%)</td></tr>
    <tr><th scope="row">Private non-landed rents: city centre (CCR)</th><td>—</td><td>−0.3%</td></tr>
    <tr><th scope="row">Private non-landed rents: city fringe (RCR)</th><td>—</td><td>+1.5%</td></tr>
    <tr><th scope="row">Private non-landed rents: suburbs (OCR)</th><td>—</td><td>+3.1%</td></tr>
    <tr><th scope="row">Vacancy, completed private homes</th><td>7.2%</td><td>up from 6.4%; CCR 8.4%, RCR 7.4%, OCR 6.5%</td></tr>
  </tbody>
</table>
<p>The 9,381 approved applications cover July to September. The 59,378 flats include earlier tenancies still in place at the end of September. On the private side, landed rents rose 2.1% and non-landed rents rose 1.2%. Developers completed 3,559 private homes including executive condominiums, the highest quarterly count since 3Q 2024.</p>
<p>This is the 3Q 2026 edition. <a href="singapore-rental-market-2q-2026.html">The 2Q 2026 edition</a> has the April to June figures.</p>

<div class="article-cta">
  <h3>Renting out or selling?</h3>
  <p>Compare what you could sell for with the rent you would keep after vacancy, fees and upkeep. For a rental estimate, share the block, flat type, condition and likely start date with Joe.</p>
  <div class="article-cta-actions">
    <a href="/valuation.html?propType=HDB" data-cta-location="insights_rental_3q_mid" data-lead-type="valuation">Get a free valuation →</a>
    <a class="article-cta-secondary" href="/rent-out/" data-cta-location="insights_rental_3q_mid" data-lead-type="landlord">Rent out with Joe</a>
  </div>
</div>

<h2 id="hdb-median-rents-by-town">HDB median rents by town</h2>
<p>These are <a href="https://data.gov.sg/datasets/d_23000a00c52996c55106084ed0339566/view" rel="noopener">HDB’s published monthly rents</a> for July to September 2026. The change compares the same quarter a year earlier. A dash means HDB did not publish a median. <a href="https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-a-flat/rental-statistics" rel="noopener">HDB rounds to the nearest $10</a> and withholds medians for fewer than 20 transactions.</p>
<p>Select a town for median rents and rental counts by flat type. Check the approval months on the town page before comparing them with this quarter.</p>
<a class="launch-skip" href="#gross-rental-yield-by-town">Skip to 4-room rental yields</a>
{rent_table}
<p>Four-room rents rose year on year in 19 of the 25 towns with a published median. Five were unchanged and only Ang Mo Kio fell. Queenstown’s median was $4,300, compared with $3,600 in Jurong West. That $700 monthly difference adds up to $8,400 over a year.</p>
<h3>Why does Jurong West show both $3,600 and $3,500?</h3>
<p>HDB published $3,600 for a 4-room flat in Jurong West in 3Q 2026. The median of the 263 public records for the same town, flat type and quarter was $3,500. The public file covers fewer rentals across Singapore than HDB’s headline total. The figures alone do not explain the full difference. The town table and gross yields here use HDB’s published rent.</p>

<h2 id="average-hdb-rent">What was the average HDB rent in Singapore by flat type?</h2>
<p>HDB reported <strong>9,381 approved applications</strong> for 3Q 2026. This calculation uses the <strong>8,861 public rental records</strong> for those three approval months in the <a href="https://data.gov.sg/datasets/d_c9f57187485a850908655db0e8cfe651/view" rel="noopener">24 December download</a>. Owners declare the rents. HDB does not verify the amounts.</p>
<table class="resale-compare rent-ranges" aria-label="Monthly HDB rent in Singapore by flat type, July to September 2026">
  <thead><tr><th scope="col">Flat type (records)</th><th scope="col">Average</th><th scope="col">Median</th><th scope="col">Middle 50%</th></tr></thead>
  <tbody>
    <tr><th scope="row">2-room <small>(288)</small></th><td>$2,300</td><td>$2,350</td><td>$2,200–$2,500</td></tr>
    <tr><th scope="row">3-room <small>(2,955)</small></th><td>$2,853</td><td>$2,900</td><td>$2,650–$3,100</td></tr>
    <tr><th scope="row">4-room <small>(3,247)</small></th><td>$3,419</td><td>$3,400</td><td>$3,100–$3,700</td></tr>
    <tr><th scope="row">5-room <small>(1,939)</small></th><td>$3,600</td><td>$3,500</td><td>$3,290–$4,000</td></tr>
    <tr><th scope="row">Executive <small>(429)</small></th><td>$3,876</td><td>$3,900</td><td>$3,500–$4,200</td></tr>
  </tbody>
</table>
<p>The five rows cover 8,858 rentals. The other three were 1-room flats, too few for a useful comparison. The average is the total monthly rent divided by the number of records, rounded to the nearest dollar. The median is the midpoint when rents are sorted. The middle 50% runs from the 25th to the 75th percentile.</p>

<h2 id="hdb-rents-after-september">Did 4-room HDB rents change in October and November 2026?</h2>
<p>The median stayed at <strong>$3,400 a month</strong>. The average rose by $45 between October and November. The later months cover only part of the fourth quarter, and the mix of flats can change each month.</p>
<table class="resale-compare" aria-label="Monthly rent for 4-room HDB flats in the public records by approval period">
  <thead><tr><th scope="col">Period</th><th scope="col">Records</th><th scope="col">Average</th><th scope="col">Median</th></tr></thead>
  <tbody>
    <tr><th scope="row">Jul–Sep 2026</th><td>3,247</td><td>$3,419</td><td>$3,400</td></tr>
    <tr><th scope="row">Oct 2026</th><td>1,049</td><td>$3,378</td><td>$3,400</td></tr>
    <tr><th scope="row">Nov 2026</th><td>1,163</td><td>$3,423</td><td>$3,400</td></tr>
  </tbody>
</table>

<h2 id="gross-rental-yield-by-town">Gross rental yield by town</h2>
<p>Multiply HDB’s monthly 4-room rent by 12 and divide by the median 4-room sale price in the same town. The sale prices come from <a href="hdb-resale-prices-3q-2026-by-town.html#3q-2026-resale-prices-by-town">public resale records for 3Q 2026</a>. The two groups of flats can differ in age, condition and location.</p>
<p>Jurong West (8.0%) and Jurong East (7.8%) had the highest estimated gross yields in 3Q 2026. The table ranks towns by yield before rounding and shows how many 4-room sales each median price is based on.</p>
<p>Of the 25 towns with a published 4-room rent, 24 had at least 20 public sales. Marine Parade had only seven, so it appears in the rent table but has no yield estimate.</p>
<a class="launch-skip" href="#rental-renewal">Skip to the lease renewal example</a>
{yield_table}
<p>For Jurong West, $3,600 a month gives $43,200 a year. Dividing by $538,000 gives about 8.0% gross. Queenstown’s rent was higher, but its $1,065,000 median sale price brings the ratio down to 4.8%. Neither figure accounts for tax, maintenance, agent fees or empty months.</p>

<h2 id="what-private-landlords-are-seeing">What private landlords are seeing</h2>
<p>The quarter split private landlords in two. In the suburbs, non-landed rents rose 3.1%, after slipping 0.3% in the second quarter. In the city centre they fell 0.3%. At the same time vacancy rose everywhere: from 5.6% to 6.5% in the suburbs, from 6.1% to 7.4% in the city fringe and from 8.3% to 8.4% in the centre. That combination suggests newly completed units are taking time to fill while well-located existing units still let. A new project nearby competes directly with your unit for the same tenants.</p>

<h2 id="what-landlords-can-expect-into-2027">What should landlords check before a 2027 lease?</h2>
<p>URA expects about 22,300 private homes, including executive condominiums, to be completed by the end of 2028. Check which nearby projects will finish around your lease start date. A competing unit in the same neighbourhood matters more to your asking rent than the national total.</p>

<h2 id="rental-renewal">Is a higher rent worth one month of vacancy?</h2>
<p>Suppose a tenant offers to renew at <strong>$3,400 a month</strong>. Over the next 12 months, that brings in $40,800. Waiting a month for $3,600 leaves 11 paid months in the same period, or $39,600. The renewal brings in <strong>$1,200 more</strong> before costs.</p>
<p>To match the renewal, divide $40,800 by 11 paid months. The lowest whole-dollar rent that covers it is <strong>$3,710 a month</strong>. If changing tenants costs extra, add those costs to $40,800 before dividing. Compare <a href="property-agent-commission-singapore.html#rental-commission">rental agent fees</a> for both options.</p>

<h2 id="rules-before-you-rent-out-an-hdb-flat">Rules before you rent out an HDB flat</h2>
<p>Only Singapore Citizen owners who meet the applicable Minimum Occupation Period can apply to rent out a whole flat. Permanent resident owners cannot. <strong>Prime and Plus flats cannot be rented out in full</strong> even after their 10-year MOP. Check <a href="https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-a-flat/eligibility" rel="noopener">HDB’s eligibility rules</a> for your flat.</p>
<p>Get HDB’s approval before tenants move in. The <a href="https://www.hdb.gov.sg/managing-my-home/home-ownership/renting-out-a-flat-or-bedrooms/renting-out-a-flat/regulations" rel="noopener">minimum rental period</a> is six months per tenant. The non-citizen quota for whole flats is 8% at neighbourhood level and 11% at block level. Check <a href="renting-out-hdb-condo-singapore.html#hdb-rental-quota">which households are exempt</a> and use the checker in the month you apply.</p>
<p>Allow for <a href="https://www.iras.gov.sg/taxes/individual-income-tax/basics-of-individual-income-tax/what-is-taxable-what-is-not/income-from-property-rented-out" rel="noopener">tax on net rental income</a> and the <a href="https://www.iras.gov.sg/taxes/property-tax/property-owners/your-situation/renting-out-my-property" rel="noopener">non-owner-occupier property tax rates</a> when letting the entire flat.</p>

<h2 id="your-next-steps">Your next steps</h2>
<ol>
  <li>Compare the <a href="#hdb-median-rents-by-town">rent for your town and flat type</a> with <a href="/neighbour-prices/">recent sales at your block</a> to estimate your gross yield.</li>
  <li>Check HDB's <a href="https://services2.hdb.gov.sg/webapp/BR12AWNCQuota/" rel="noopener">non-citizen quota for your block</a> before choosing tenants.</li>
  <li>If you are weighing renting against selling, get a <a href="/valuation.html">valuation</a> and read <a href="selling-hdb-after-mop-singapore.html">selling after MOP</a>.</li>
</ol>
<p><a href="/rent-out/">List your flat for rent with me</a> or <a href="/#book">book a call</a> to compare renting with selling on your own flat. <a href="property-agent-commission-singapore.html">The commission guide</a> covers what a rental agent's fee should include. Looking for a home to rent instead? See <a href="/rent/">how a tenant’s agent helps</a>.</p>

<h2 id="sources-and-review-date">Sources and review date</h2>
<p>Town comparisons updated <time datetime="2027-01-01">1 January 2027</time>. HDB’s <a href="https://www.hdb.gov.sg/hdb-pulse/news/2026/3rd-quarter-2026-public-housing-data-and-upcoming-flat-supply" rel="noopener">3rd Quarter 2026 public housing data</a> and URA’s <a href="https://www.ura.gov.sg/news/media/pr26-73/" rel="noopener">3rd Quarter 2026 real estate statistics</a> were released on 23 October 2026.</p>
<p>Calculations use HDB’s <a href="https://data.gov.sg/datasets/d_23000a00c52996c55106084ed0339566/view" rel="noopener">town rent medians</a>, <a href="https://data.gov.sg/datasets/d_c9f57187485a850908655db0e8cfe651/view" rel="noopener">individual rental records</a> and <a href="https://data.gov.sg/datasets/d_8b84c4ee58e3cfc0ece0d773c8ca6abc/view" rel="noopener">resale prices</a> downloaded on 24 December 2026 under the <a href="https://data.gov.sg/open-data-licence" rel="noopener">Singapore Open Data Licence</a>. Rental records use approval dates and resale records use registration dates. Public files can change after publication.</p>
'''
    faqs = [
        ('Are HDB rents going up in 2026?', 'In the public rental records, the median 4-room HDB rent held at $3,400 a month in both 2Q and 3Q 2026, up from $3,300 in 3Q 2025. It was also $3,400 in October and November 2026.'),
        ('What is the average rent for a 4-room HDB flat?', 'In Singapore, the average monthly rent for a 4-room HDB flat was $3,419 and the median was $3,400 across 3,247 public rental records for July to September 2026. The middle half ranged from $3,100 to $3,700 a month.'),
        ('Which HDB towns have the highest rental yield?', 'For 4-room flats in 3Q 2026, Jurong West (8.0%) and Jurong East (7.8%) had the highest estimated gross yields among the 24 towns with a published rent and at least 20 public sales. These estimates divide 12 months of HDB’s published median rent by the median public resale price in each town, before costs and vacancy.'),
        ('Did private condo rents rise in 3Q 2026?', 'URA’s private rental index rose 1.3% in 3Q 2026. Non-landed rents rose 3.1% in the suburbs and 1.5% in the city fringe and fell 0.3% in the city centre, while vacancy of completed private homes rose to 7.2%.'),
    ]
    return dict(slug='singapore-rental-market-3q-2026', title='Singapore Rental Market 3Q 2026: Landlord Guide', cat='Renting out', mins=8,
                published='2026-10-31', modified='2027-01-01',
                headline='Singapore’s rental market in 3Q 2026: HDB rents by town, yields, and what landlords can expect',
                crumb='Rental market 3Q 2026',
                desc='Compare HDB rental prices by town and flat type in 3Q 2026, check October and November rents and see when renewing beats a month of vacancy.',
                og_desc='The median 4-room HDB rent was $3,400 in 3Q 2026. Compare rents by town, gross yields and the cost of waiting for a higher offer.',
                lede='Four-room HDB flats in Singapore rented for an average of $3,419 a month from July to September 2026. The median was $3,400. Private rents rose 1.3% from the previous quarter as vacancy reached 7.2%.',
                card='Compare 3Q 2026 HDB rents in 25 towns and 4-room gross yields in 24. Check how a vacant month affects a renewal.',
                body=body, faqs=faqs,
                disclaimer='This guide is general market information, not tax, legal or investment advice. Rental approval, quotas and tax are decided by HDB and IRAS on your own case. Check the official pages linked above before signing a tenancy.',
                related_top=[('/rent-out/', 'Rent out your flat with Joe'), ('/hdb-prices/', 'HDB resale prices by town')])
ARTICLES.append(('singapore-rental-market-3q-2026', a4))

# ================================================================ 5. new launch calendar
def a5():
    P = {p['slug']: p for p in projects}
    def link(slug):
        p = P[slug]
        name = p['name'].replace(' - Singapore', '')
        return f'<a href="/new-launches/{slug}.html">{esc(name)}</a>'
    columns = ('When', 'Project', 'Location', 'District', 'Type', 'Tenure', 'Homes', 'Developer')
    headers = ''.join(f'<th scope="col" role="columnheader">{label}</th>' for label in columns)
    head = f'<thead role="rowgroup"><tr role="row">{headers}</tr></thead>'
    def row(when, slug, note=''):
        p = P[slug]
        tenure = 'Freehold' if p['tenure'] == 'freehold' else '99-year'
        kind = 'EC' if p['propertyType'] == 'executive-condominium' else 'Condo'
        extra = f"<br><small>{esc(note)}</small>" if note else ''
        fields = (when, link(slug) + extra, p['location'], f"{p['district']} · {p['region']}",
                  kind, tenure, f"{p['unitCount']:,}", p['developer'])
        # Use the same headings for the phone labels and the full-width table.
        assert len(fields) == len(columns)
        cells = ''.join(
            f'<th scope="row" role="rowheader">{value}</th>' if label == 'Project'
            else f'<td role="cell" data-label="{label}">{esc(value)}</td>'
            for label, value in zip(columns, fields)
        )
        return f'    <tr role="row">{cells}</tr>'
    upcoming = [
        ('Booking 16 Jan 2027', 'woodlands-drive-17-ec', 'E-applications 11\u201327 Dec 2026'),
        ('March 2027', 'chencharu-close', 'Formerly listed as Chencharu Close'),
        ('1Q 2027', 'chuan-grove', ''),
        ('1Q 2027', 'senja-close-ec', 'Formerly the Senja Close EC site'),
        ('1Q 2027', 'sembawang-road-ec', 'Reported as Fablewoode Residences'),
        ('1H 2027', 'dorset-road', 'Formerly the Dorset Road site'),
        ('1H 2027', 'upper-thomson-road', ''),
        ('2H 2027', 'hougang-central-residences', ''),
        ('Not announced', 'keppel-bay-plot-6', 'Keppel had aimed for 2H 2026'),
    ]
    launched = [
        ('Booking 17 Jan 2026', 'coastal-cabana', ''),
        ('Booking 31 Jan 2026', 'newport-residences', ''),
        ('Booking 31 Jan 2026', 'narra-residences', ''),
        ('Booking 7 Mar 2026', 'river-modern', ''),
        ('Booking 21 Mar 2026', 'rivelle-tampines', 'Check availability'),
        ('Booking 28 Mar 2026', 'pinery-residences', ''),
        ('Booking 25 Apr 2026', 'tengah-garden-residences', 'Sold out'),
        ('Booking 25 Apr 2026', 'vela-bay', ''),
        ('Booking 16 May 2026', 'hudson-place-residences', ''),
        ('Booking 18 Jul 2026', 'lentor-gardens-residences', ''),
        ('Booking 25 Jul 2026', 'dunearn-house', ''),
        ('Booking 26 Sep 2026', 'amberwood-at-holland', ''),
        ('Launched 3 Oct 2026', 'lucerne-grand', '61.4% sold on the 3\u20134 Oct launch weekend'),
        ('Launched 16 Oct 2026', 'the-serra-residences', 'Preview opened 2 Oct'),
        ('Launched 31 Oct 2026', 'thomson-reserve', '90.1% sold on the 30\u201331 Oct launch weekend'),
        ('Booking 18 Oct 2025', 'faber-residence', ''),
        ('Booking 25 Oct 2025', 'zyon-grand', ''),
        ('Booking 25 Oct 2025', 'w-residences-marina-view', ''),
    ]
    up_units = sum(P[s]['unitCount'] for _, s, _ in upcoming)
    q1_units = sum(P[s]['unitCount'] for w, s, _ in upcoming if w in ('1Q 2027', 'March 2027', 'Booking 16 Jan 2027'))
    ec_units = sum(P[s]['unitCount'] for w, s, _ in upcoming if P[s]['propertyType'] == 'executive-condominium')
    up_rows = '\n'.join(row(*u) for u in upcoming)
    la_rows = '\n'.join(row(*u) for u in launched)
    body = f'''
<div class="callout"><strong>The short version</strong><p>This calendar tracks {len(upcoming)} upcoming projects with about <strong>{up_units:,} homes</strong>. Five could launch in the first quarter of 2027. Booking starts on 16 January for {link('woodlands-drive-17-ec')}. Gamuda targets March for Chencharu Central Residences. The other dates are estimates. Keppel Bay Plot 6 has no confirmed launch window.</p></div>

<h2 id="upcoming-launches-september-2026-to-2027">Upcoming launches: January to December 2027</h2>
<p>The “Homes” column counts the whole project. Developers can release fewer homes on booking day. <a href="#2027-chuan-grove-three-ecs-and-hougang-central">Compare the three largest projects in this calendar</a>.</p>
<a class="launch-skip" href="#already-launched-selling-and-sold-out">Skip to projects already launched</a>
<div class="table-scroll" style="overflow-x:auto">
<table aria-label="Upcoming new condo and EC launches in Singapore, 2027" class="launch-rows launch-calendar" role="table">
  {head}
  <tbody role="rowgroup">
{up_rows}
  </tbody>
</table>
</div>

<div class="article-cta">
  <h3>Want the price list before the preview?</h3>
  <p>Each project in the table links to its own page, where you can send Joe an enquiry for floor plans and prices once the developer releases them. Not sure which project fits yet? Ask on WhatsApp.</p>
  <div class="article-cta-actions">
    <a href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%20read%20your%20new%20launch%20calendar%20and%20would%20like%20the%20price%20list%20and%20floor%20plans%20for%20a%20project." target="_blank" rel="noopener" data-cta-location="insights_launch_calendar_mid" data-lead-type="new_launch">Ask Joe about a launch →</a>
    <a class="article-cta-secondary" href="/new-launches/" data-cta-location="insights_launch_calendar_mid" data-lead-type="new_launch">Browse all new launches</a>
  </div>
</div>

<h2 id="the-fourth-quarter-of-2026">The fourth quarter of 2026</h2>
<p>{link('thomson-reserve')} at Bright Hill, the largest launch of the year, opened on 31 October 2026. After VIP bookings on 30 October, 1,143 of its 1,268 homes, or 90.1%, were sold over the two days at an average of about $2,900 psf, according to the developers. Every three- and four-bedroom unit was taken.</p>
<p>Three projects once guided for late 2026 have not launched. {link('chencharu-close')} has a March 2027 target. Wee Hur targets the first half of 2027 for {link('upper-thomson-road')}. Keppel told analysts in April 2026 that it intended to launch {link('keppel-bay-plot-6')} in the second half of the year, but we found no launch announcement as of 23 December.</p>

<h2 id="2027-chuan-grove-three-ecs-and-hougang-central">2027 project sizes and launch dates</h2>
<p>These are the three largest projects in this calendar with a 2027 launch target, ranked by planned homes.</p>
<ol>
  <li>{link('chuan-grove')} near Lorong Chuan MRT. <a href="https://singholdings.com/projects/one-chuan-grove/" rel="noopener">Sing Holdings</a> lists <strong>{P['chuan-grove']['unitCount']:,} homes</strong> and aims to launch by Q1 2027. <a href="/new-launches/chuan-grove.html#availability-chuan-grove">Check One Chuan Grove balance units</a>.</li>
  <li>{link('chencharu-close')} near Khatib MRT. <a href="https://www.gamudaland.com.my/developments/township/chencharu-central" rel="noopener">Gamuda Land</a> plans <strong>up to {P['chencharu-close']['unitCount']:,} homes</strong> and targets March 2027.</li>
  <li>{link('hougang-central-residences')} at Hougang MRT. <a href="https://www.capitaland.com/en/about-capitaland/newsroom/news-releases/international/2026/january/CICT-and-consortium-awarded-hougang-central-site.html" rel="noopener">CapitaLand</a> estimates <strong>about {P['hougang-central-residences']['unitCount']:,} homes</strong>. UOL targets the second half of 2027.</li>
</ol>
<p>One Chuan Grove and Chencharu Central Residences are among five projects targeting the first quarter of 2027, with about {q1_units:,} homes in total.</p>
<p>The other three are ECs with {ec_units:,} homes between them. They are {link('senja-close-ec')} in Bukit Panjang, {link('woodlands-drive-17-ec')} in Woodlands and {link('sembawang-road-ec')}. All three keep the $16,000 household income ceiling, because their sites were tendered before the 24 August 2026 cut-off. <a href="ec-vs-private-condo-2027.html">EC vs private condo in 2027</a> explains the ceiling and compares prices.</p>
<p><a href="https://links.sgx.com/FileOpen/CDL%20Operational%20Update%20for%20the%20Quarter%20Ended%2030%20Sep%202026.ashx?App=Announcement&amp;FileID=911007#page=1" rel="noopener">CDL’s November update</a> puts Solano Grand at 300 homes and Wynwood Grand at 430. <a href="https://www.edgeprop.sg/property-news/singapore-2027-residential-outlook-which-launches-will-be-next-blockbusters" rel="noopener">EdgeProp’s 2027 outlook</a> lists the 265-home Sembawang Road EC as Fablewoode Residences. The figures cover whole projects. Check the developer’s release for how many units are open for booking.</p>
<p>Wynwood Grand is the only one with confirmed dates and prices. <a href="https://www.cdl.com.sg/newsroom/cdl-to-launch-wynwood-grand-woodlands-first-executive-condominium-in-a-decade" rel="noopener">CDL</a> says three-bedroom homes start from $1.478 million, four-bedroom homes from $1.908 million and five-bedroom homes from $2.348 million. Its 430 homes keep the five-year Minimum Occupation Period and the Deferred Payment Scheme.</p>
<p>{link('dorset-road')}, about 428 homes in two towers in District 8, is targeted for the first half of 2027. So is {link('upper-thomson-road')}, with 596 homes beside Springleaf MRT.</p>
<p><a href="singapore-mega-launches-2027.html">Singapore’s 2027 mega launches</a> covers other planned projects and how to time a sale around them.</p>
<div class="callout"><strong>Hougang Central Residences launch date</strong><p>UOL’s target spans July to December 2027. The developer has yet to name a quarter. No preview or booking date has been announced. The <a href="/new-launches/hougang-central-residences.html">Hougang Central Residences page</a> tracks every verified step towards launch, and you can register there for the first official release.</p></div>

<h2 id="already-launched-selling-and-sold-out">Already launched: selling and sold out</h2>
<p>These projects have launched, most of them in 2026. Tengah Garden Residences had sold all 863 homes by the end of November 2026. The table shows the total number of homes in each project, including those already sold. Lentor Gardens has 499 homes and three separate commercial units. Check a current developer price list for available stacks and prices.</p>
<p><strong>Is Rivelle Tampines sold out?</strong> The April ballot drew a sell-out report. The <a href="https://www.99.co/singapore/insider/november-2026-developers-sales/" rel="noopener">November EC sales report</a> later recorded 16 launched but unsold homes at Rivelle Tampines and 111 at Coastal Cabana. <a href="/new-launches/rivelle-tampines.html#balance-rivelle-tampines">Compare the two dates</a> and ask the developer which units you can book today.</p>
<a class="launch-skip" href="#how-to-time-a-purchase-around-the-calendar">Skip to purchase timing tips</a>
<div class="table-scroll" style="overflow-x:auto">
<table aria-label="New condo and EC projects already launched, selling or sold out" class="launch-rows launch-calendar" role="table">
  {head}
  <tbody role="rowgroup">
{la_rows}
  </tbody>
</table>
</div>
<p>For HDB upgraders, launched projects have one advantage: you can see which unit types and stacks are left and what they cost now, rather than guessing a launch price. The <a href="/new-launches/">new launches page</a> lists every project and filters by region.</p>

<h2 id="how-to-time-a-purchase-around-the-calendar">How to time a purchase around the calendar</h2>
<ul>
  <li><strong>Sort out your HDB sale first.</strong> Most buyers of these projects are selling an HDB flat. A married couple who are Singapore citizens can buy first, pay ABSD and get it refunded if they sell the flat within six months of the new condo's TOP or CSC, whichever is earlier. The deadline is strict. <a href="how-long-to-sell-hdb-singapore-2026.html">How long it takes to sell</a> and <a href="selling-hdb-after-mop-singapore.html">selling after MOP</a> set out the sale timeline.</li>
  <li><strong>Get your loan limit before the preview.</strong> Booking a unit takes a 5% booking fee on the day, so have a bank's in-principle loan approval ready. Use your bank’s quote to <a href="/calculator/#repaymentPanel">estimate monthly repayments</a> and read <a href="msr-vs-tdsr-singapore.html">MSR vs TDSR</a> before you visit a show flat. <a href="hdb-loan-vs-bank-loan-singapore.html">HDB loan vs bank loan</a> explains why new condos need a bank loan.</li>
  <li><strong>Compare with resale.</strong> Several suburban launches sit near older condos and large HDB estates. Check the <a href="/condo-prices/">condo prices by district</a> and <a href="hdb-resale-prices-2q-2026-by-town.html">HDB resale prices by town</a> before accepting a launch price per square foot.</li>
  <li><strong>Price the stamp duty.</strong> The <a href="/stamp-duty-calculator/">stamp duty calculator</a> works out buyer's stamp duty and any ABSD, which depends on what you already own when you buy.</li>
</ul>

<h2 id="your-next-steps">Your next steps</h2>
<ol>
  <li>Shortlist two or three projects from the tables and open their pages for maps, photos and unit mix.</li>
  <li>Get a <a href="/valuation.html">valuation</a> for the flat you are selling, so your budget uses a real number.</li>
  <li>Ask for a project's price list and floor plans on its page or by WhatsApp before the preview weekend.</li>
</ol>
<p><a href="/#book">Book a 15-minute call with me</a> to match launches to your budget and sale timeline. <a href="property-agent-commission-singapore.html">The commission guide</a> explains who pays the agent on a new launch.</p>

<div class="article-cta">
  <h3>Selling an HDB flat to buy a launch?</h3>
  <p>Price the flat before the preview weekend. The sale sets your budget, and the booking fee is due on the day you book.</p>
  <div class="article-cta-actions">
    <a href="/valuation.html?propType=HDB" data-cta-location="insights_launch_calendar_end" data-lead-type="valuation">Get a free valuation →</a>
    <a class="article-cta-secondary" href="https://wa.me/6581881488?text=Hi%20Joe%2C%20I%20read%20your%20new%20launch%20calendar%20and%20would%20like%20help%20timing%20my%20HDB%20sale%20with%20a%20new%20launch." target="_blank" rel="noopener" data-cta-location="insights_launch_calendar_end" data-lead-type="upgrader">Plan my timeline with Joe</a>
  </div>
</div>

<h2 id="sources-and-review-date">Sources and review date</h2>
<p>Reviewed 17 Sep 2026 and updated 29 Dec 2026. We checked launch targets against <a href="https://links.sgx.com/FileOpen/Response%20to%20Queries%20on%20FY2025%20Annual%20Report.ashx?App=Announcement&amp;FileID=884373#page=2" rel="noopener">Sing Holdings’ annual report answers (PDF)</a>, <a href="https://www.gamudaland.com.my/news/gamuda-banks-on-rm10b-in-launches-to-lift-property-sales" rel="noopener">Gamuda’s launch plans</a> and <a href="https://links.sgx.com/1.0.0/corporate-announcements/3CFDCDH76FO4QD3O/900463_UOL%201H2026%20Results%20Presentation.pdf#page=14" rel="noopener">UOL’s half-year results (PDF)</a>.</p>
<p>The calendar also uses developer announcements and results filings (City Developments, UOL, CapitaLand, GuocoLand, Sing Holdings, Keppel, Wee Hur, Far East Organization, Sim Lian), HDB's list of upcoming EC sites, URA's list of uncompleted private projects and published launch coverage. Target dates can change. Check the developer’s latest notice before making plans. The <a href="https://www.mas.gov.sg/regulation/explainers/new-housing-loans/loan-tenure-and-loan-to-value-limits" rel="noopener">loan limits</a> are MAS's and the ABSD refund rule is <a href="https://www.iras.gov.sg/taxes/stamp-duty/for-property/buying-or-acquiring-property/additional-buyer's-stamp-duty-(absd)" rel="noopener">IRAS's</a>.</p>
'''
    faqs = [
        ('What new condo launches are coming in early 2027?', f'Wynwood Grand EC opens for booking on 16 January 2027. Chencharu Central Residences, One Chuan Grove, Solano Grand EC and Sembawang Road EC are also expected in the first quarter. Together they have about {q1_units:,} homes.'),
        ('Which ECs are launching in 2027?', 'Three ECs are expected in the first quarter of 2027: Wynwood Grand (Woodlands Drive 17), with booking from 16 January, Solano Grand at Senja Close and the Sembawang Road EC, reported as Fablewoode Residences. All three keep the $16,000 income ceiling because their land tenders closed before 24 August 2026.'),
        ('What is the biggest new launch in 2026?', 'Thomson Reserve at Bright Hill Drive, with 1,268 homes, is the largest launch of 2026. It opened on 31 October and sold 90.1% that weekend, per the developers.'),
        ('Which 2027 projects in this calendar have the most homes?', f"One Chuan Grove has {P['chuan-grove']['unitCount']:,} planned homes, followed by Chencharu Central Residences with up to {P['chencharu-close']['unitCount']:,} and Hougang Central Residences with about {P['hougang-central-residences']['unitCount']:,}. The developer’s release list shows which homes you can book."),
        ('Are new launch dates confirmed?', 'Only Wynwood Grand has confirmed dates: e-applications from 11 to 27 December 2026 and booking from 16 January 2027. The other dates in the table are targets or estimates from developer announcements, results filings and published reporting. Check the project page for a dated sales notice.'),
    ]
    return dict(slug='new-condo-launches-2026-2027-calendar', modified='2026-12-29', title='New Condo Launches 2026–2027: Launch Calendar', cat='New launches', mins=7,
                headline='New condo and EC launches in Singapore for 2027: the launch calendar',
                crumb='New launch calendar 2026–2027',
                desc=f'Compare {len(upcoming)} upcoming Singapore condo and EC projects with about {up_units:,} homes. Check 2027 launch targets, locations and confirmed booking dates.',
                og_desc=f'Compare {len(upcoming)} projects with about {up_units:,} homes, including Wynwood Grand, Solano Grand and the Sembawang Road EC. Check the target dates for 2027.',
                lede='Compare upcoming private and executive condominiums by location, tenure and project size. Each project links to its latest sales information. A target quarter can move, so check for an application or booking date before planning a sale.',
                card=f'Compare {len(upcoming)} upcoming projects with about {up_units:,} homes, from Wynwood Grand and Solano Grand to Hougang Central Residences. Check which dates are confirmed.',
                body=body, faqs=faqs,
                disclaimer='This calendar is general information, not investment advice. Launch timing, prices and unit mix are set by developers and change; confirm dates and terms with the developer’s sales team before committing to a purchase.',
                related_top=[('/new-launches/', 'All new launches'), ('/calculator/#repaymentPanel', 'Monthly repayment calculator')])
ARTICLES.append(('new-condo-launches-2026-2027-calendar', a5))

# ---------------------------------------------------------------- assemble
ONLY = set(sys.argv[1:])
unknown = ONLY - {slug for slug, _ in ARTICLES}
if unknown:
    raise SystemExit(f'unknown article slug(s): {", ".join(sorted(unknown))}')
built = [f() for slug, f in ARTICLES if not ONLY or slug in ONLY]
for a, (slug, _) in zip(built, [x for x in ARTICLES if not ONLY or x[0] in ONLY]):
    assert a['slug'] == slug, (a['slug'], slug)

def existing_titles():
    out = []
    for f in sorted(INS.glob('*.html')):
        if f.name == 'index.html':
            continue
        if f.stem in {b['slug'] for b in built}:
            continue
        t = re.search(r'<title>([^<]+)</title>', f.read_text()).group(1)
        out.append((f.stem, html.unescape(t).replace(' | PropertySG', '')))
    return out

EXISTING = existing_titles()

def updated_html(a, pub):
    """The visible update date must match dateModified in the page's schema."""
    mod = a.get('modified', pub)
    return '' if mod == pub else f'<span class="dot" aria-hidden="true">·</span><span>Updated <time datetime="{mod}">{human_date(mod)}</time></span>'

def room_labels(text):
    """Keep flat types together on narrow screens without changing their text."""
    return re.sub(r'\b([2-5]-room)\b', r'<span class="room-label">\1</span>', esc(text))

def page(a):
    url = f"https://joetay.com/insights/{a['slug']}.html"
    pub = a.get('published', PUB)
    faq_ld = {'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [
        {'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': ans}} for q, ans in a['faqs']]}
    art_ld = {'@context': 'https://schema.org', '@type': 'Article', 'headline': a['headline'], 'description': a['desc'],
              'image': 'https://joetay.com/joetay-social-preview.jpg', 'datePublished': pub, 'dateModified': a.get('modified', pub), 'inLanguage': 'en-SG',
              'author': {'@type': 'Person', '@id': 'https://joetay.com/about-joe/#joe-tay', 'name': 'Joe Tay', 'url': 'https://joetay.com/about-joe/', 'identifier': 'CEA R009618D'},
              'publisher': {'@type': 'RealEstateAgent', '@id': 'https://joetay.com/#agent', 'name': 'PropertySG', 'url': 'https://joetay.com/', 'alternateName': 'Joe Tay'},
              'mainEntityOfPage': url}
    bc_ld = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://joetay.com/'},
        {'@type': 'ListItem', 'position': 2, 'name': 'Insights', 'item': 'https://joetay.com/insights/'},
        {'@type': 'ListItem', 'position': 3, 'name': a['headline'], 'item': url}]}
    j = lambda o: json.dumps(o, indent=2, ensure_ascii=False)
    siblings = [(b['slug'], b['title']) for b in built if b['slug'] != a['slug']] + EXISTING
    related = '\n'.join([f'    <li><a href="{h}">{t}</a></li>' for h, t in a['related_top']] +
                        [f'    <li><a href="{s}.html">{esc(t)}</a></li>' for s, t in siblings])
    faq_html = '\n'.join(f'<h3>{esc(q)}</h3>\n<p>{esc(ans)}</p>' for q, ans in a['faqs'])
    return f'''<!DOCTYPE html>
<html lang="en-SG">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>{esc(a['title'])} | PropertySG</title>
<meta name="description" content="{esc(a['desc'])}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">
<meta name="theme-color" content="#0b1e3f">
<link rel="manifest" href="/site.webmanifest">
<link rel="canonical" href="{url}">
<link rel="alternate" hreflang="en-SG" href="{url}">
<link rel="alternate" hreflang="x-default" href="{url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="PropertySG">
<meta property="og:title" content="{esc(a['headline'])}">
<meta property="og:description" content="{esc(a['og_desc'])}">
<meta property="og:url" content="{url}">
<meta property="og:locale" content="en_SG">
<meta property="og:image" content="https://joetay.com/joetay-social-preview.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(a['headline'])}">
<meta name="twitter:description" content="{esc(a['og_desc'])}">
<meta name="twitter:image" content="https://joetay.com/joetay-social-preview.jpg">
<meta property="article:author" content="Joe Tay">
<meta property="article:published_time" content="{pub}">
<meta property="article:modified_time" content="{a.get('modified', pub)}">
<meta property="article:section" content="{esc(a['cat'])}">
<script type="application/ld+json">
{j(art_ld)}
</script>
<script type="application/ld+json">
{j(bc_ld)}
</script>
<script type="application/ld+json">
{j(faq_ld)}
</script>
{HEAD_ASSETS}</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
{TOPBAR}
<main id="main" tabindex="-1" class="blog-main"><article class="article">
<div class="article-breadcrumb" role="navigation" aria-label="Breadcrumb"><a href="/">Home</a><span class="sep">›</span><a href="/insights/">Insights</a><span class="sep">›</span><span aria-current="page">{room_labels(a['crumb'])}</span></div>
<header class="article-header"><div class="article-meta-top"><span class="cat">{esc(a['cat'])}</span><span class="dot" aria-hidden="true">·</span><span>{a['mins']} min read</span><span class="dot" aria-hidden="true">·</span><time datetime="{pub}">{PUB_H if pub == PUB else human_date(pub)}</time>{updated_html(a, pub)}</div>
<h1 id="article-title">{room_labels(a['headline'])}</h1><p class="article-lede">{room_labels(a['lede'])}</p>
{BYLINE}</header>
<section class="article-body" aria-labelledby="article-title">
{a['body'].strip()}
<aside class="callout" aria-labelledby="related-guides-title"><strong id="related-guides-title">Related guides and tools</strong><ul style="margin-bottom:0">
{related}
  </ul></aside>
<h2 id="frequently-asked-questions">Frequently asked questions</h2>
{faq_html}
{DISCLAIMER_TPL.format(esc(a['disclaimer']))}
</section></article></main>
{TAIL}'''

def wrap_tables(doc, quarterly=False):
    doc = re.sub(r'<div class="table-scroll" style="overflow-x:auto">\n(<table.*?</table>)\n</div>', r'\1', doc, flags=re.S)
    # Focusable, labelled region so keyboard users can scroll a table that is wider than a phone screen.
    def wrap(m):
        label = re.search(r'aria-label="([^"]*)"', m.group(1))
        name = f' aria-label="{label.group(1)}"' if label else ''
        classes = 'table-scroll quarterly-figures' if quarterly else 'table-scroll'
        return f'<div class="{classes}" role="region"{name} tabindex="0" style="overflow-x:auto">\n{m.group(1)}\n</div>'
    return re.sub(r'(<table.*?</table>)', wrap, doc, flags=re.S)

for a in built:
    (INS / f"{a['slug']}.html").write_text(wrap_tables(page(a), quarterly=a.get('quarterly', False)))
    words = len(re.sub(r'<[^>]+>', ' ', a['body']).split())
    print(f"{a['slug']:48} title={len(a['title']) + 13:>2} desc={len(a['desc']):>3} words~{words}")
