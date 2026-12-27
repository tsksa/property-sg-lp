// A shared footer navigation block injected into every indexable page.
//
// Why: measured 2026-08-15, 70 of 74 pages had three or fewer footer links, so
// most of the site had no navigation safety net at all. More importantly for
// search, internal links are the only authority lever available here, and it
// was badly distributed — /valuation.html, the primary conversion funnel, had
// just 9 inbound links while /insights/ had 38. The best-ranking page on the
// site (the commission article, position 26.5) is also the most-linked, at 28.
//
// The markup is self-contained: scoped `jt-sf-` class names and its own inline
// style block, so it renders identically on 8 different page templates without
// depending on any of their stylesheets, and cannot be broken by one of them.
//
// The Google Ads landers (sell/, rent-out/, sell-hdb/singapore/) are linked TO
// from the 'Buy, sell or rent with Joe' group but do not carry the footer themselves:
// outbound links there leak paid traffic. The noindex utility pages are also
// excluded. JOE-448: before that group, /sell/ had one inbound link while every
// calculator had 80+, so Google read the site as loan tools, not a seller's agent.

export const FOOTER_MARKER = 'data-jt-site-footer';

const LINK_GROUPS = [
  ['Find your number', [
    ['/valuation.html', 'Free valuation'],
    ['/neighbour-prices/', "Your block's sold prices"],
    ['/hdb-prices/', 'HDB prices by town'],
    ['/condo-prices/', 'Condo prices by district'],
    ['/calculator/#hdb-budget', 'HDB flat budget calculator'],
    ['/bto-calculator/', 'BTO calculator'],
    ['/renovation-loan-calculator/', 'Renovation loan calculator'],
    ['/stamp-duty-calculator/', 'Stamp duty calculator'],
  ]],
  ['Browse', [
    ['/about-joe/', 'About Joe'],
    ['/new-launches/', 'New launches'],
    ['/insights/', 'Guides & insights'],
    ['/insights/#hdb-financing', 'HDB financing guides'],
    ['/glossary/', 'Property glossary'],
    ['/faq/', 'Selling and renting FAQ'],
  ]],
  ['Popular now', [
    ['/new-launches/hougang-central-residences.html', 'Hougang Central Residences updates'],
    ['/new-launches/chuan-grove.html', 'Chuan Grove updates'],
    ['/calculator/#repaymentPanel', 'HDB loan calculator'],
    ['/insights/property-agent-commission-singapore.html', 'Property agent commission guide'],
    ['/new-launches/thomson-reserve.html', 'Thomson Reserve updates'],
    ['/new-launches/keppel-bay-plot-6.html', 'Keppel Bay Plot 6 updates'],
  ]],
  ['Buy, sell or rent with Joe', [
    ['/sell-hdb/singapore/', 'HDB selling service'],
    ['/sell/', 'Sell a property'],
    ['/rent-out/', 'Rent out a property'],
    ['/buy/', 'Buy a resale home'],
    ['/rent/', 'Find a home to rent'],
  ]],
];

const STYLE = `<style>
.jt-sf{border-top:1px solid rgba(127,127,127,.22);margin-top:28px;padding-top:22px;text-align:left}
/* The nav is the first child of 8 footer templates whose own inner wrappers are
   1080, 1100 or 1180px wide (or absent), all text-align:center, and one of which
   is a flex row. Measured 2026-09-13: the copyright line sat centred under
   left-aligned columns on every page, its left edge 50-140px off the columns'
   depending on template. Give every direct child of the host footer one
   1080px, left-aligned box instead of editing each template. */
footer:has(> .jt-sf){display:block;text-align:left}
footer:has(> .jt-sf) > :is(p,div,span,nav){max-width:1080px;margin-left:auto;margin-right:auto;text-align:left}
footer:has(> .jt-sf) > span{display:block}
.jt-sf-cols{display:flex;flex-wrap:wrap;gap:28px 48px;max-width:1080px;margin:0 auto}
.jt-sf-col{min-width:180px}
/* No opacity here: at .62 these headings measured 2.61:1 in light mode and at
   .85 still only 4.12, both failing WCAG AA for small text. Uppercase, weight
   and letter-spacing carry the hierarchy instead. */
.jt-sf-col h2{font-size:.72rem;letter-spacing:.09em;text-transform:uppercase;margin:0 0 10px;font-weight:700}
.jt-sf-col ul{list-style:none;margin:0;padding:0}
.jt-sf-col li{margin:0 0 8px}
.jt-sf-col a{font-size:.9rem;text-decoration:none;opacity:.96}
.jt-sf-col a:hover{text-decoration:underline;opacity:1}
.jt-sf-contact{max-width:1080px;margin:18px auto 0;font-size:.9rem}
.jt-sf-contact a{font-weight:600;text-decoration:none}
.jt-sf-contact a:hover{text-decoration:underline}
/* On touch, make each link a full 44px row. At the inherited 19px line height
   these were the same undersized footer targets the UI audit already flagged. */
@media(max-width:600px){
.jt-sf-cols{gap:14px 32px}
.jt-sf-col{min-width:140px}
.jt-sf-col li{margin:0}
.jt-sf-col a{display:block;padding:12px 0}
.jt-sf-contact a{display:inline-block;padding:12px 0}
}
</style>`;

/** The block injected into each page's <footer>. Stable output — it is diffed. */
export function siteFooterHtml() {
  const cols = LINK_GROUPS.map(
    ([heading, links]) => `    <div class="jt-sf-col">
      <h2>${heading}</h2>
      <ul>
${links.map(([href, label]) => `        <li><a href="${href}">${label}</a></li>`).join('\n')}
      </ul>
    </div>`,
  ).join('\n');

  return `<nav class="jt-sf" ${FOOTER_MARKER} aria-label="Site sections">
  <div class="jt-sf-cols">
${cols}
  </div>
  <p class="jt-sf-contact">Talk to Joe directly — <a href="https://wa.me/6581881488" target="_blank" rel="noopener">WhatsApp +65 8188 1488</a> · <a href="tel:+6581881488">call</a></p>
</nav>${STYLE}`;
}
