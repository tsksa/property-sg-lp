// Lead-capture block for the /hdb-prices/<town>/ estate pages.
//
// These pages rank for the highest-intent queries on the site ("<town> hdb
// resale price") and had no form and no WhatsApp link — only two anchors to
// other pages, so a seller had to click twice before they could reach anyone.
// The submit handler lives in /js/estate-lead.js so it is not duplicated 26
// times; the honeypot is injected by /js/recaptcha-helper.js.

// Watch from first paint, even while estate-lead.js is waiting on a slow
// deferred script. Keep the head snippet small for the town page byte limit.
export const TOWN_LINK_GUARD = `<script>
if(location.hash&&window.AbortController){
  const g=window.jtTownLink=new AbortController();
  for(const e of ['pointerdown','touchstart','wheel','keydown','pagehide','hashchange'])
    addEventListener(e,()=>g.abort(),{passive:true,signal:g.signal});
}
</script>`;

export const LEAD_CAPTURE_CSS = `
.est-lead{margin-top:14px;max-width:520px}
.est-lead fieldset{min-width:0;border:0}
.est-lead fieldset:not([hidden]){display:grid;gap:10px}
.est-lead-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:.9rem}
.est-lead label{min-width:0}
@media(max-width:600px){.est-lead-row{grid-template-columns:1fr}}
.est-lead input{width:100%;margin-top:4px;padding:12px 14px;border-radius:10px;border:0;outline:1px solid #94a3b8;font:inherit;font-size:16px;background:#fff;color:#111}
.est-lead :focus-visible{outline:2px solid #6ee7c1;outline-offset:2px}
.est-lead button{padding:13px 20px;border:0;border-radius:10px;background:var(--emerald-aa);color:#fff;font-family:inherit;font-weight:700;font-size:.95rem;cursor:pointer}
.est-lead button:hover{background:#065f46}
.est-lead button:disabled{opacity:.7}
.est-lead [data-jt-form-wait]{color:#fff!important}
.est-lead .est-lead-note{font-size:.84rem;margin:0}
.est-lead a{text-decoration:underline}
.est-lead [href^=tel]{display:inline-block;line-height:44px}
.est-form-err a{color:#6ee7c1}
.est-form-err{scroll-margin-bottom:90px}
.est-lead:has(.est-form-err)+.est-wa{display:none}
.est-form-done{margin-top:14px;padding:14px;border-radius:10px;background:#065f46;font-weight:600;color:#fff}
.est-wa{display:inline-block;line-height:44px;font-weight:600;color:var(--emerald-text)}
.cta .est-wa,.cta .est-lead-note a{color:#6ee7c1}
`;

/**
 * The form + WhatsApp fallback for one town page.
 * @param {string} town  display name, e.g. "Tampines"
 * @param {(v: unknown) => string} esc
 */
export function leadCaptureHtml(town, esc) {
  const t = esc(town);
  const wa = encodeURIComponent(`Hi Joe, what's my flat in ${town} worth right now?`);
  return `  <form id="estateLeadForm" class="est-lead" data-town="${t}" method="post" novalidate>
    <fieldset disabled hidden>
      <p class="est-lead-note">Joe Tay will ask for your block to compare recent ${t} sales.</p>
      <div class="est-lead-row">
        <label>Your name<input type="text" name="name" autocomplete="name" required></label>
        <label>Phone number<input type="tel" name="phone" placeholder="e.g. 9123 4567" autocomplete="tel" required pattern="^(\\+65[\\s\\-]?)?[689]\\d{3}[\\s\\-]?\\d{4}$" title="Singapore phone number"></label>
      </div>
      <button type="submit">Get my ${t} valuation →</button>
      <p class="est-lead-note">Free, no obligation. <a href="/privacy-policy.html">Privacy Policy</a></p>
    </fieldset>
    <p class="est-lead-note"><a href="tel:+6581881488">Call Joe on +65 8188 1488</a></p>
  </form>
  <a class="est-wa" href="https://wa.me/6581881488?text=${wa}" target="_blank" rel="noopener" data-cta="whatsapp-estate" onclick="if(typeof gtag==='function')gtag('event','whatsapp_cta_click',{cta_location:'estate-page',town:'${t}'});">WhatsApp Joe Tay →</a>`;
}

// Seller block (AUDIT.md S1, U6, C2). The town pages rank for price queries and
// were read by owners deciding whether to sell, but the only contact prompt sat
// under a dozen data sections. This block goes directly under the price card:
// it says what the median does and does not tell a seller, embeds the block
// sold-price lookup (assets/block-estimate.js, the same widget as the homepage
// and /valuation.html; /js/estate-lead.js loads it when the block nears view) and offers WhatsApp with the town already in the message.
//
// The lookup's "Get Joe's valuation" button dispatches `jte:valuation`; on these
// pages /js/estate-lead.js hands the visitor to the valuation form at the foot of
// the page. Keep this block lean: town pages are capped at 65KB
// (tests/estate-schema.test.mjs).
export const SELLER_BLOCK_CSS = `
.est-sell{margin:8px 0 34px;padding:24px 26px;background:#fff;border:1px solid rgba(11,30,63,0.1);border-radius:18px}
.est-sell>h2{margin:0 0 8px}
.est-sell>p{margin:0 0 16px;color:#34425a;max-width:62ch}
.est-sell .jte{padding-top:16px;border-top:1px solid rgba(11,30,63,0.1)}
.est-sell .jte-heading{font-size:1.1rem}
.est-sell-actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px 18px;margin-top:18px}
.est-sell-wa{display:inline-flex;align-items:center;min-height:44px;padding:11px 18px;border-radius:10px;background:var(--emerald-aa);color:#fff;font-weight:700;text-decoration:none}
.est-sell-wa:hover{background:var(--navy);text-decoration:none}
.est-sell-alt{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
html.jt-theme-dark .est-sell{background:#102447;border-color:rgba(255,255,255,.12)}
html.jt-theme-dark .est-sell>p{color:#c1cad8}
html.jt-theme-dark .est-sell .jte{border-top-color:rgba(255,255,255,.12)}
html.jt-theme-dark .est-sell-wa{background:#6ee7c1;color:#052e22}
@media(max-width:600px){.est-sell{padding:20px 18px}.est-sell-wa{width:100%;justify-content:center}}
`;

/**
 * @param {string} town  display name, e.g. "Tampines"
 * @param {(v: unknown) => string} esc
 */
export function sellerBlockHtml(town, esc) {
  const t = esc(town);
  const wa = encodeURIComponent(`Hi Joe, I'm thinking of selling my HDB flat in ${town}. What do the recent sales in my block say?`);
  return `  <section class="est-sell" aria-labelledby="est-sell-h">
    <h2 id="est-sell-h">Selling your HDB flat in ${t}?</h2>
    <p>The ${t} median covers the whole town. <a href="/neighbour-prices/#block-search">Search by block and street</a> for flats of the same type, size and storey range. Allow for differences in remaining lease and condition when you set a price.</p>
    <div class="jte" data-jt-estimate data-context="estate-page">
      <h3 class="jte-heading" id="est-sell-lookup-h">What did flats in your block sell for?</h3>
      <form class="jte-form" action="/neighbour-prices/" method="get" novalidate aria-labelledby="est-sell-lookup-h">
        <label class="jte-label" for="estSellPostal">Your postal code</label>
        <div class="jte-row">
          <input class="jte-input" id="estSellPostal" name="postal" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="postal-code" placeholder="e.g. 560123" required>
          <button type="submit" class="jte-go">Show sold prices</button>
        </div>
        <p class="jte-error" role="alert" hidden></p>
        <p class="jte-status" role="status" aria-live="polite"></p>
      </form>
      <section class="jte-result" hidden aria-label="Sold prices for your block"></section>
    </div>
    <div class="est-sell-actions">
      <a class="est-sell-wa" href="https://wa.me/6581881488?text=${wa}" target="_blank" rel="noopener" data-cta="whatsapp-estate-seller" onclick="if(typeof gtag==='function')gtag('event','whatsapp_cta_click',{cta_location:'estate-seller-block',town:'${t}'});">WhatsApp Joe about your ${t} flat</a>
      <a class="est-sell-alt" href="#estateLeadForm">Or leave your number for a valuation</a>
    </div>
  </section>`;
}

/**
 * Seller block for the /condo-prices/dNN/ district pages (AUDIT.md G7): the
 * condo counterpart of sellerBlockHtml, under the price card and styled by the
 * same SELLER_BLOCK_CSS. There is no block lookup for private homes, so it
 * points at the page's own per-project table instead.
 *
 * @param {{ dn: number, area: string, hasProjects: boolean }} district
 *   dn is the district number, area its first area name (e.g. "Orchard").
 */
export function condoSellerBlockHtml({ dn, area, hasProjects }) {
  const wa = encodeURIComponent(`Hi Joe, I'm thinking of selling my condo in District ${dn} (${area}). What do the recent sales in my project say?`);
  const start = hasProjects
    ? `Start with your project in the <a href="#district-projects">table of District ${dn} projects</a>.`
    : 'Start with the most recent transactions below.';
  return `  <section class="est-sell" aria-labelledby="est-sell-h">
    <h2 id="est-sell-h">Selling your condo in District ${dn}?</h2>
    <p>The District ${dn} median mixes every project, unit size and tenure in the district, so it is a starting point, not your price. A condo is priced from recent sales in its own project, then adjusted for size, floor, facing and remaining lease. ${start} See <a href="/sell/">how Joe sells condos</a>.</p>
    <div class="est-sell-actions">
      <a class="est-sell-wa" href="https://wa.me/6581881488?text=${wa}" target="_blank" rel="noopener" data-cta="whatsapp-condo-seller" onclick="if(typeof gtag==='function')gtag('event','whatsapp_cta_click',{cta_location:'condo-seller-block',district:'District ${dn}'});">WhatsApp Joe about your District ${dn} condo</a>
      <a class="est-sell-alt" href="/valuation.html">Or request a free valuation</a>
    </div>
  </section>`;
}
