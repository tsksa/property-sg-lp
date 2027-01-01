import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MINIMUM_AA_RATIO = 4.5;
const sourceCache = new Map();

function source(file) {
  if (!sourceCache.has(file)) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    // HDB towns now share table and footer rules. Only use them when
    // the document actually loads the stylesheet with its colour tokens.
    const link = '<link rel="stylesheet" href="/assets/town-sales.css">';
    sourceCache.set(file, text.replace(link, () => source('assets/town-sales.css')));
  }
  return sourceCache.get(file);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function declaration(file, selector, property) {
  const rules = source(file).matchAll(
    new RegExp(`${escapeRegExp(selector)}\\s*\\{([^}]*)\\}`, 'g'),
  );
  let matchedRule = false;

  for (const rule of rules) {
    matchedRule = true;
    const value = rule[1].match(
      new RegExp(`(?:^|;)\\s*${escapeRegExp(property)}\\s*:\\s*([^;}]+)`),
    );
    if (value) return value[1].trim();
  }

  assert.ok(matchedRule, `${file}: missing CSS rule ${selector}`);
  assert.fail(`${file}: ${selector} is missing ${property}`);
}

// Global tokens come from :root. new-launches.css also remaps --navy and the
// --ink tokens inside dark-mode project sections (JOE-451); those scoped values
// must not leak into the light-mode cases, so they are only read when a file
// has no :root block at all.
function variables(file) {
  const values = new Map();
  const roots = [...source(file).matchAll(/:root\s*\{([^}]*)\}/g)].map((block) => block[1]);
  for (const text of roots.length ? roots : [source(file)]) {
    for (const match of text.matchAll(/--([a-z0-9-]+)\s*:\s*([^;}]+)/gi)) {
      values.set(match[1], match[2].trim());
    }
  }
  return values;
}

function parseHex(value) {
  const hex = value.slice(1);
  if (hex.length === 3) {
    return [...hex].map((part) => parseInt(part + part, 16));
  }
  return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
}

function blend(foreground, background, alpha) {
  return foreground.map((channel, index) =>
    Math.round(channel * alpha + background[index] * (1 - alpha)),
  );
}

function resolveColor(file, value, backdrop = '#ffffff') {
  const variable = value.match(/^var\(--([a-z0-9-]+)\)$/i);
  if (variable) {
    const resolved = variables(file).get(variable[1]);
    assert.ok(resolved, `${file}: missing CSS variable --${variable[1]}`);
    return resolveColor(file, resolved, backdrop);
  }

  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value)) {
    return parseHex(value);
  }

  const rgb = value.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  );
  if (rgb) {
    const channels = rgb.slice(1, 4).map(Number);
    const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]);
    return alpha === 1
      ? channels
      : blend(channels, resolveColor(file, backdrop), alpha);
  }

  assert.fail(`${file}: unsupported colour value ${value}`);
}

function luminance([red, green, blue]) {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045
      ? value / 12.92
      : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(foreground, background) {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

function cssColour(file, selector, property, backdrop) {
  return resolveColor(file, declaration(file, selector, property), backdrop);
}

const cases = [
  ...['.val-chip:has(input:checked)', '.val-next'].flatMap(control =>
    ['', 'html.jt-theme-dark #valForm '].map(prefix => {
      const selector = prefix + control;
      return {name:'valuation ' + selector, file:'valuation.html',
        foreground:[selector, 'color'], background:[selector, 'background']};
    })),
  {
    name: 'dark valuation retry text and fallback contact',
    file: 'valuation.html',
    foreground: ['html.jt-theme-dark #valForm :is(.val-retry,.val-retry a,[data-jt-form-recovery] span)', 'color'],
    background: '#fff1f2',
  },
  ...['.repayment-action-primary', '.repayment-action-secondary', '.repayment-copy'].map(control => {
    const selector = 'html.jt-theme-dark #repaymentOutput ' + control;
    return {name:'dark mortgage result ' + control, file:'assets/decision-tools.css',
      foreground:[selector, 'color'], background:[selector, 'background']};
  }),
  { name: 'Rent-out final form heading', file: 'rent-out/ads-landing.css', foreground: [".lp-final .lp-form-card h2", "color"], background: [".lp-final-form .lp-form-card", "background"] },
  { name: 'Rent-out form button', file: 'rent-out/ads-landing.css', foreground: [".lp-form-card .lp-cta", "color"], background: [".lp-form-card .lp-cta", "background"] },
  { name: 'Rent-out form button hover', file: 'rent-out/ads-landing.css', foreground: [".lp-form-card .lp-cta", "color"], background: [".lp-form-card .lp-cta:hover", "background"] },
  { name: 'Rent-out field label', file: 'rent-out/ads-landing.css', foreground: [".lp-field label", "color"], background: "#ffffff" },
  { name: 'Rent-out privacy reassurance', file: 'rent-out/ads-landing.css', foreground: [".lp-form-micro", "color"], background: "#ffffff" },
  { name: 'Rent-out privacy link', file: 'rent-out/ads-landing.css', foreground: [".lp-form-micro a", "color"], background: "#ffffff" },
  { name: 'HDB seller final form heading', file: 'sell-hdb/singapore/ads-landing.css', foreground: ['.lp-final .lp-form-card h2', 'color'], background: ['.lp-final-form .lp-form-card', 'background'] },
  { name: 'HDB seller form button', file: 'sell-hdb/singapore/ads-landing.css', foreground: ['.lp-form-card .lp-cta', 'color'], background: ['.lp-form-card .lp-cta', 'background'] },
  { name: 'HDB seller form button hover', file: 'sell-hdb/singapore/ads-landing.css', foreground: ['.lp-form-card .lp-cta', 'color'], background: ['.lp-form-card .lp-cta:hover', 'background'] },
  {
    name: 'dark repayment labels and amounts, including the first pair',
    file: 'assets/site-theme.css',
    foreground: ['html.jt-theme-dark #repaymentOutput .decision-summary :is(dt,dd)', 'color'],
    background: ['html.jt-theme-dark #repaymentOutput .decision-summary', 'background'],
  },
  {
    name: 'dark detected valuation address',
    file: 'assets/site-theme.css',
    foreground: ['html.jt-theme-dark .val-address-detected', 'color'],
    background: ['html.jt-theme-dark .val-address-detected', 'background'],
  },
  {
    name: 'dark valuation lookup fallback',
    file: 'assets/site-theme.css',
    foreground: ['html.jt-theme-dark .val-address-error', 'color'],
    background: ['html.jt-theme-dark .val-address-error', 'background'],
  },
  { name: 'dark optional valuation lookup', file: 'valuation.html', foreground: ['html.jt-theme-dark .val-lookup summary', 'color'], background: '#030a1a' },
  { name: 'dark related calculations', file: 'calculator/index.html', foreground: ['html.jt-theme-dark .calc-other-tools a', 'color'], background: '#030a1a' },
  { name: 'other calculator chips', file: 'calculator/index.html', foreground: ['.calc-tools a', 'color'], background: ['.calc-tools a', 'background'] },
  { name: 'dark other calculator chips', file: 'calculator/index.html', foreground: ['html.jt-theme-dark .calc-tools a', 'color'], background: '#030a1a' },
  { name: 'dark other calculator label', file: 'calculator/index.html', foreground: ['html.jt-theme-dark .calc-tools-label', 'color'], background: '#030a1a' },
  { name: 'dark catalog archive link', file: 'new-launches/new-launches.css', foreground: ['html.jt-theme-dark .nl-archive-link', 'color'], background: '#102447' },
  { name: 'homepage task links over the hero image', file: 'index.html', foreground: ['.hero-paths a', 'color'], background: ['.hero-paths a', 'background'] },
  { name: 'homepage WhatsApp task link', file: 'index.html', foreground: ['.hero-paths a', 'color'], background: ['.hero-paths a.hero-paths-wa', 'background'] },
  { name: 'valuation WhatsApp alternative', file: 'valuation.html', foreground: ['.val-wa-alt', 'color'], background: '#ffffff' },
  { name: 'valuation WhatsApp alternative link', file: 'valuation.html', foreground: ['.val-wa-alt a', 'color'], background: '#ffffff' },
  { name: 'dark valuation WhatsApp alternative', file: 'valuation.html', foreground: ['html.jt-theme-dark .val-wa-alt', 'color'], background: '#030a1a' },
  { name: 'dark valuation WhatsApp alternative link', file: 'valuation.html', foreground: ['html.jt-theme-dark .val-wa-alt a', 'color'], background: '#030a1a' },
  { name: 'catalog eyebrow on cream', file: 'new-launches/new-launches.css', foreground: ['.nl-controls-eyebrow', 'color'], background: '#faf6ec' },
  { name: 'catalog eyebrow on white', file: 'new-launches/new-launches.css', foreground: ['.nl-controls-eyebrow', 'color'], background: '#ffffff' },
  { name: 'catalog archive link', file: 'new-launches/new-launches.css', foreground: ['.nl-archive-link', 'color'], background: '#faf6ec' },
  {
    name: 'homepage hero consultation confirmation',
    file: 'index.html',
    foreground: ['.hero-form .form-success h3', 'color'],
    background: '#f0f0f0',
  },
  {
    name: 'homepage hero consultation next step',
    file: 'index.html',
    foreground: ['.hero-form .form-success p', 'color'],
    background: '#f0f0f0',
  },
  {
    name: 'dark newsletter recovery link on the light error notice',
    file: 'index.html',
    foreground: ['body.dark-mode footer .form-error-banner a', 'color'],
    background: ['.form-error-banner', 'background'],
  },
  {
    name: 'dark homepage consultation submit',
    file: 'index.html',
    foreground: ['body.dark-mode .consult-form button', 'color'],
    background: ['body.dark-mode .consult-form button', 'background'],
  },
  {
    name: 'light hero reassurance text',
    file: 'assets/site-theme.css',
    foreground: ['html:not(.jt-theme-dark) .hero-form .hero-response', 'color'],
    background: '#f0f0f0',
  },
  {
    name: 'shared conversion buttons in both themes',
    file: 'assets/site-theme.css',
    foreground: ['html :is(.hero-form .cta-submit,.np-row button,.np-alert button,#withdrawCookieConsent)', 'color'],
    background: ['html :is(.hero-form .cta-submit,.np-row button,.np-alert button,#withdrawCookieConsent)', 'background'],
  },
  {
    name: 'shared conversion button hover',
    file: 'assets/site-theme.css',
    foreground: ['html :is(.hero-form .cta-submit,.np-row button,.np-alert button,#withdrawCookieConsent):hover:not(:disabled)', 'color'],
    background: ['html :is(.hero-form .cta-submit,.np-row button,.np-alert button,#withdrawCookieConsent):hover:not(:disabled)', 'background'],
  },
  {
    name: 'dark profile filled CTA',
    file: 'assets/site-theme.css',
    foreground: ['html.jt-theme-dark main a.button-primary', 'color'],
    background: ['html.jt-theme-dark main a.button-primary', 'background'],
  },
  {
    name: 'HDB inline stamp-duty link',
    file: 'calculator/index.html',
    foreground: ['.calc-cta p a', 'color'],
    background: ['.calc-cta', 'background'],
  },
  {
    name: 'valuation eyebrow',
    file: 'valuation.html',
    foreground: ['.val-eyebrow', 'color'],
    background: ['.val-eyebrow', 'background', '#faf6ec'],
  },
  {
    name: 'valuation optional label',
    file: 'valuation.html',
    foreground: ['.val-optional', 'color'],
    background: '#ffffff',
  },
  {
    name: 'valuation submit button',
    file: 'valuation.html',
    foreground: ['.val-submit', 'color'],
    background: ['.val-submit', 'background'],
  },
  {
    name: 'homepage valuation submit button',
    file: 'index.html',
    foreground: ['.val-popup-form button[type="submit"]', 'color'],
    background: ['.val-popup-form button[type="submit"]', 'background'],
  },
  {
    name: 'homepage valuation close button',
    file: 'index.html',
    foreground: ['.val-popup-close', 'color'],
    background: ['.val-popup-close', 'background'],
  },
  {
    name: 'calculator skip link',
    file: 'calculator/index.html',
    foreground: ['a', 'color'],
    background: '#f7f5ef',
  },
  {
    name: 'calculator shared header CTA',
    file: 'calculator/index.html',
    foreground: ['.jt-sh-nav>a.jt-sh-cta', 'color'],
    background: ['.jt-sh-nav>a.jt-sh-cta', 'background'],
  },
  {
    name: 'calculator eyebrow',
    file: 'calculator/index.html',
    foreground: ['.calc-hero .eyebrow', 'color'],
    background: '#ffffff',
  },
  {
    name: 'calculator form helper',
    file: 'calculator/index.html',
    foreground: ['.calc-form .sub', 'color'],
    background: '#ffffff',
  },
  {
    name: 'calculator results CTA',
    file: 'calculator/index.html',
    foreground: ['.calc-cta p', 'color'],
    background: ['.calc-cta', 'background'],
  },
  {
    name: 'calculator budget text and stamp duty link, dark',
    file: 'calculator/index.html',
    foreground: ['html.jt-theme-dark #affordabilityResults .calc-cta :is(p,p a)', 'color'],
    background: ['.calc-cta', 'background'],
  },
  {
    name: 'calculator budget booking link, dark',
    file: 'calculator/index.html',
    foreground: ['html.jt-theme-dark #affordabilityResults .calc-cta>a:not(.calc-cta-whatsapp)', 'color'],
    background: ['.calc-cta>a', 'background'],
  },
  {
    // JOE-470: must out-rank site-theme.css's (1,1,2) dark :is(...) p grey.
    name: 'calculator guide-end CTA text, dark',
    file: 'calculator/index.html',
    foreground: ['html.jt-theme-dark .calc-guide #calc-guide-cta-title ~ p', 'color'],
    background: ['.calc-cta', 'background'],
  },
  {
    name: 'calculator WhatsApp CTA',
    file: 'calculator/index.html',
    foreground: ['.calc-cta a.calc-cta-whatsapp', 'color'],
    background: ['.calc-cta a.calc-cta-whatsapp', 'background'],
  },
  {
    name: 'calculator disclaimer',
    file: 'calculator/index.html',
    foreground: ['.calc-disclaimer', 'color'],
    background: '#f7f5ef',
  },
  {
    name: 'calculator footer',
    file: 'calculator/index.html',
    foreground: ['.calc-footer', 'color'],
    background: ['.calc-footer', 'background'],
  },
  {
    name: 'calculator credentials',
    file: 'calculator/index.html',
    foreground: ['.calc-footer .creds', 'color'],
    background: ['.calc-footer', 'background'],
  },
  {
    // The seller comparison table moved from the homepage to /sell/ (JOE-393).
    name: 'sell page comparison header',
    file: 'sell/ads-landing.css',
    foreground: ['.lp-compare thead th', 'color'],
    background: ['.lp-compare thead th', 'background'],
  },
  {
    name: 'sell page comparison typical-agent column',
    file: 'sell/ads-landing.css',
    foreground: ['.lp-compare tbody td:nth-child(2)', 'color'],
    background: '#ffffff',
  },
  {
    name: 'homepage newsletter description',
    file: 'index.html',
    foreground: ['.footer-newsletter-text span', 'color'],
    background: ['footer', 'background'],
  },
  {
    name: 'homepage footer links and legal text',
    file: 'index.html',
    foreground: ['.footer-bottom', 'color'],
    background: ['footer', 'background'],
  },
  {
    name: 'homepage WhatsApp button',
    file: 'index.html',
    foreground: ['.mobile-bar .mb-wa', 'color'],
    background: ['.mobile-bar .mb-wa', 'background'],
  },
  {
    name: 'homepage cookie accept button',
    file: 'index.html',
    foreground: ['.cookie-banner button', 'color'],
    background: ['.cookie-banner button', 'background'],
  },
  {
    // The shared header (scripts/lib/site-header.mjs) is cream in light mode and
    // navy in dark mode. Its colours are pinned literals rather than var()
    // references, so nothing else in the page can correct them — assert the
    // links in both themes and the CTA so a palette edit cannot quietly fail AA.
    name: 'shared header links, light',
    file: 'hdb-prices/ang-mo-kio/index.html',
    foreground: ['.jt-sh-nav>a', 'color'],
    background: '#faf6ec',
  },
  {
    name: 'shared header links, dark',
    file: 'hdb-prices/ang-mo-kio/index.html',
    foreground: ['html.jt-theme-dark .jt-sh-nav>a', 'color'],
    background: '#061430',
  },
  {
    name: 'shared header CTA',
    file: 'hdb-prices/ang-mo-kio/index.html',
    foreground: ['.jt-sh-nav>a.jt-sh-cta', 'color'],
    background: ['.jt-sh-nav>a.jt-sh-cta', 'background'],
  },
  {
    // Value card on the town and district price pages (JOE-394). The card is
    // white in light mode and #102447 in dark mode.
    name: 'value card small print, light',
    file: 'hdb-prices/ang-mo-kio/index.html',
    foreground: ['.vc-note', 'color'],
    background: '#ffffff',
  },
  {
    name: 'value card labels, light',
    file: 'hdb-prices/ang-mo-kio/index.html',
    foreground: ['.vc .vc-k', 'color'],
    background: '#ffffff',
  },
  {
    name: 'value card falling change, light',
    file: 'hdb-prices/ang-mo-kio/index.html',
    foreground: ['.vc-facts dd.down', 'color'],
    background: '#ffffff',
  },
  {
    name: 'value card rising change, light',
    file: 'hdb-prices/ang-mo-kio/index.html',
    foreground: ['.vc-facts dd.up', 'color'],
    background: '#ffffff',
  },
  {
    name: 'value card chart axis, light',
    file: 'hdb-prices/ang-mo-kio/index.html',
    foreground: ['.vc-svg .vc-axis', 'fill'],
    background: '#ffffff',
  },
  {
    name: 'resale median and sales count, dark',
    file: 'assets/site-theme.css',
    foreground: ['html.jt-theme-dark .vc :is(.vc-v,.vc-range strong,.vc-facts dd,.vc-trend strong)', 'color'],
    background: ['html.jt-theme-dark .vc', 'background'],
  },
  {
    name: 'value card chart axis, dark',
    file: 'assets/site-theme.css',
    foreground: ['html.jt-theme-dark .vc-svg .vc-axis', 'fill'],
    background: ['html.jt-theme-dark .vc', 'background'],
  },
  {
    name: 'value card falling change, dark',
    file: 'assets/site-theme.css',
    foreground: ['html.jt-theme-dark .vc-facts dd.down', 'color'],
    background: ['html.jt-theme-dark .vc', 'background'],
  },
  {
    // Block sale alert card (JOE-403): white in light mode, #102447 in dark.
    name: 'block alert submit button, light',
    file: 'assets/block-alert.css',
    foreground: ['.jt-ba button', 'color'],
    background: ['.jt-ba button', 'background'],
  },
  {
    name: 'block alert body text, light',
    file: 'assets/block-alert.css',
    foreground: ['.jt-ba p', 'color'],
    background: ['.jt-ba', 'background'],
  },
  {
    name: 'block alert consent text, light',
    file: 'assets/block-alert.css',
    foreground: ['.jt-ba-consent', 'color'],
    background: ['.jt-ba', 'background'],
  },
  {
    name: 'block alert submit button, dark',
    file: 'assets/block-alert.css',
    foreground: ['html.jt-theme-dark .jt-ba button', 'color'],
    background: ['html.jt-theme-dark .jt-ba button', 'background'],
  },
  {
    name: 'block alert body text, dark',
    file: 'assets/block-alert.css',
    foreground: ['html.jt-theme-dark .jt-ba p,html.jt-theme-dark .jt-ba-consent', 'color'],
    background: ['html.jt-theme-dark .jt-ba', 'background'],
  },
  {
    name: 'insights skip link',
    file: 'insights/blog.css',
    foreground: ['a', 'color'],
    background: '#ffffff',
  },
  {
    name: 'insights shared header CTA',
    file: 'insights/index.html',
    foreground: ['.jt-sh-nav>a.jt-sh-cta', 'color'],
    background: ['.jt-sh-nav>a.jt-sh-cta', 'background'],
  },
  {
    name: 'insights card metadata',
    file: 'insights/blog.css',
    foreground: ['.blog-card-meta', 'color'],
    background: '#ffffff',
  },
  {
    name: 'guide key facts title (A5)',
    file: 'insights/blog.css',
    foreground: ['.article-body .key-facts-title', 'color'],
    background: ['.article-body .key-facts', 'background'],
  },
  {
    name: 'guide key facts text (A5)',
    file: 'insights/blog.css',
    foreground: ['.article-body .key-facts li', 'color'],
    background: ['.article-body .key-facts', 'background'],
  },
  {
    name: 'dark guide key facts title (A5)',
    file: 'insights/blog.css',
    foreground: ['html.jt-theme-dark .article-body .key-facts-title', 'color'],
    background: ['html.jt-theme-dark .article-body .key-facts', 'background'],
  },
  {
    name: 'dark guide key facts text (A5)',
    file: 'insights/blog.css',
    foreground: ['html.jt-theme-dark .article-body .key-facts li', 'color'],
    background: ['html.jt-theme-dark .article-body .key-facts', 'background'],
  },
  {
    name: 'insights article metadata',
    file: 'insights/blog.css',
    foreground: ['.article-meta-top', 'color'],
    background: '#ffffff',
  },
  {
    name: 'insights card category',
    file: 'insights/blog.css',
    foreground: ['.blog-card-meta .cat', 'color'],
    background: '#ffffff',
  },
  {
    name: 'insights read-more link',
    file: 'insights/blog.css',
    foreground: ['.blog-card .read-more', 'color'],
    background: '#ffffff',
  },
  {
    name: 'insights WhatsApp CTA',
    file: 'insights/blog.css',
    foreground: ['.insights-whatsapp-cta', 'color'],
    background: ['.insights-whatsapp-cta', 'background'],
  },
  {
    name: 'insights article CTA button',
    file: 'insights/blog.css',
    foreground: ['.article-cta a', 'color'],
    background: ['.article-cta a', 'background'],
  },
  {
    name: 'insights article CTA button, dark',
    file: 'insights/blog.css',
    foreground: ['html.jt-theme-dark .article-cta a', 'color'],
    background: ['.article-cta a', 'background'],
  },
  // The CTA box is a navy gradient; #0b1e3f is its lighter end.
  {
    name: 'insights article CTA secondary link',
    file: 'insights/blog.css',
    foreground: ['.article-cta a.article-cta-secondary', 'color'],
    background: '#0b1e3f',
  },
  {
    name: 'insights article CTA secondary link hover',
    file: 'insights/blog.css',
    foreground: ['.article-cta a.article-cta-secondary', 'color'],
    background: ['.article-cta a.article-cta-secondary:hover', 'background', '#0b1e3f'],
  },
  {
    name: 'insights footer',
    file: 'insights/blog.css',
    foreground: ['.blog-footer', 'color'],
    background: ['.blog-footer', 'background'],
  },
  {
    name: 'insights credentials',
    file: 'insights/blog.css',
    foreground: ['.blog-footer .creds', 'color'],
    background: ['.blog-footer', 'background'],
  },
  {
    name: 'new-launch upcoming badge',
    file: 'new-launches/new-launches.css',
    foreground: ['.nl-card-badge', 'color'],
    background: ['.nl-card-badge.new', 'background'],
  },
  // JOE-449: the insights guide panels and the project-page alternatives kept
  // light surfaces under the dark theme's light text. Pin each restated colour
  // against the dark surface it now sits on.
  {
    name: 'insights guide heading, dark',
    file: 'insights/blog.css',
    foreground: ['html.jt-theme-dark .blog-guide-head h2,html.jt-theme-dark .blog-districts-col h3', 'color'],
    background: ['html.jt-theme-dark .blog-guide', 'background'],
  },
  {
    name: 'insights guide text, dark',
    file: 'insights/blog.css',
    foreground: ['html.jt-theme-dark .blog-guide-head p,html.jt-theme-dark .blog-guide-steps li,html.jt-theme-dark .blog-guide-tools,html.jt-theme-dark .blog-districts-col li', 'color'],
    background: ['html.jt-theme-dark .blog-guide', 'background'],
  },
  {
    name: 'insights district region note, dark',
    file: 'insights/blog.css',
    foreground: ['html.jt-theme-dark .blog-districts-col h3 span', 'color'],
    background: ['html.jt-theme-dark .blog-guide', 'background'],
  },
  {
    name: 'insights guide links, dark',
    file: 'insights/blog.css',
    foreground: ['html.jt-theme-dark .blog-guide a', 'color'],
    background: ['html.jt-theme-dark .blog-guide', 'background'],
  },
  {
    name: 'project alternatives heading, dark',
    file: 'new-launches/new-launches.css',
    foreground: ['html.jt-theme-dark .project-related-head h2', 'color'],
    background: ['html.jt-theme-dark .project-related', 'background'],
  },
  {
    name: 'project curated comparisons intro, dark',
    file: 'new-launches/new-launches.css',
    foreground: ['html.jt-theme-dark .project-related[data-curated-comparisons] .project-related-head p', 'color'],
    background: ['html.jt-theme-dark .project-related', 'background'],
  },
  {
    name: 'project resale price line, dark',
    file: 'new-launches/new-launches.css',
    foreground: ['html.jt-theme-dark .project-related .project-related-prices', 'color'],
    background: ['html.jt-theme-dark .project-related', 'background'],
  },
  {
    name: 'project resale price links, dark',
    file: 'new-launches/new-launches.css',
    foreground: ['html.jt-theme-dark .project-related .project-related-prices a', 'color'],
    background: ['html.jt-theme-dark .project-related', 'background'],
  },
  ...['', 'html.jt-theme-dark .project-related '].flatMap(prefix => {
    const card = prefix + '.project-related-card';
    return [card, '.project-related-card-meta', '.project-related-card-cta'].map(selector => ({
      name: `project alternative ${selector}, ${prefix ? 'dark' : 'light'}`,
      file: 'new-launches/new-launches.css',
      foreground: [selector, 'color'],
      background: [card, 'background'],
    }));
  }),
  ...['', 'html.jt-theme-dark '].map(prefix => {
    const row = prefix + '.project-unitmix-table tr.is-sold-out :is(th,td)';
    return {
      name: `project sold-out unit type and values, ${prefix ? 'dark' : 'light'}`,
      file: 'new-launches/new-launches.css',
      foreground: [row, 'color'],
      background: [row, 'background'],
    };
  }),
  // JOE-451: the rest of each project page in dark mode. Literal colours
  // restated outside the token remap, each against the surface it sits on.
  ...[
    ['status pill', 'html.jt-theme-dark .project-status-pill', ['html.jt-theme-dark .project-status-pill', 'background', '#030a1a']],
    ['facility chips', 'html.jt-theme-dark .project-facilities-list li', ['html.jt-theme-dark .project-facilities-list li', 'background']],
    ['unit table headers', 'html.jt-theme-dark :is(.unit-table th,.project-unitmix-table thead th)', ['html.jt-theme-dark :is(.unit-table th,.project-unitmix-table thead th)', 'background']],
    ['unit table values', 'html.jt-theme-dark :is(.project-unitmix-table tbody th,.project-unitmix-table td[data-live])', '#102447'],
    ['card text that was #333', 'html.jt-theme-dark :is(.unit-table td,.project-take-body,.project-location-list li .name,.project-visual-lede,.project-connect-list li span)', '#102447'],
    ['small print on cards', 'html.jt-theme-dark :is(.project-live-stat small,.project-unitmix-disclaimer,.project-gallery-note,.project-map figcaption)', '#102447'],
    ['map credit link', 'html.jt-theme-dark .project-map figcaption a', '#102447'],
    ['breadcrumb', 'html.jt-theme-dark .nl-breadcrumb', '#030a1a'],
    ['breadcrumb links', 'html.jt-theme-dark .nl-breadcrumb a', '#030a1a'],
    ['footer links', 'html.jt-theme-dark .nl-footer a', '#07172f'],
    ['footer credentials', 'html.jt-theme-dark .nl-footer .creds', '#07172f'],
  ].map(([name, selector, background]) => ({
    name: `project page ${name}, dark`,
    file: 'new-launches/new-launches.css',
    foreground: [selector, 'color'],
    background,
  })),
  // JOE-461: emerald and gold failed AA in both themes. Emerald buttons now
  // carry the header CTA's dark label and brighten on hover; gold buttons take
  // a navy label; emerald text on light surfaces uses --emerald-text.
  ...[
    ['hero WhatsApp button', '.project-hero-cta.primary', ['.project-hero-cta.primary', 'background']],
    ['hero WhatsApp button hover', '.project-hero-cta.primary:hover', ['.project-hero-cta.primary:hover', 'background']],
    ['enquiry form button', '.pf button', ['.pf button', 'background']],
    ['enquiry form button hover', '.pf button', ['.pf button:hover', 'background']],
    ['contact band button', '.nl-register-band a', ['.nl-register-band a', 'background']],
    ['contact band button hover', '.nl-register-band a', ['.nl-register-band a:hover', 'background']],
    ['mobile enquire button', '.nl-mobile-cta .primary', ['.nl-mobile-cta .primary', 'background']],
    ['mobile brochure button', '.nl-mobile-cta .secondary', ['.nl-mobile-cta .secondary', 'background']],
    ['gold hero button hover', '.project-hero-cta.gold:hover', ['.project-hero-cta.gold:hover', 'background']],
    ['tour link button hover', '.project-tour-link-card a', ['.project-tour-link-card a:hover', 'background']],
    ['section eyebrow on white', '.project-eyebrow', '#ffffff'],
    ['section eyebrow on cream', '.project-eyebrow', '#faf6ec'],
    ['status pill', '.project-status-pill', ['.project-status-pill', 'background']],
    ['hero district tag over the photo overlay', '.project-hero .district-tag', '#43526b'],
  ].map(([name, selector, background]) => ({
    name: `project page ${name}`,
    file: 'new-launches/new-launches.css',
    foreground: [selector, 'color'],
    background,
  })),
  {
    name: 'site header WhatsApp button, dark',
    file: 'scripts/lib/site-header.mjs',
    foreground: ['html.jt-theme-dark .jt-sh-nav>a.jt-sh-cta,html.jt-theme-dark .jt-sh-nav>a.jt-sh-cta:hover', 'color'],
    background: ['.jt-sh-nav>a.jt-sh-cta', 'background'],
  },
];

// JOE-451: inside each dark project section the text tokens are remapped, so
// every rule written as color:var(--navy|--ink-*) turns light. Check each
// remapped token against all three dark surfaces it can land on.
test('project page dark text tokens meet WCAG AA on every dark surface', () => {
  const css = source('new-launches/new-launches.css');
  const scope = css.match(/html\.jt-theme-dark :is\(\.project-dev-strip[^)]*\)\{(--navy:[^}]*)\}/);
  assert.ok(scope, 'missing the dark token remap for project sections');
  const tokens = Object.fromEntries([...scope[1].matchAll(/--([a-z-]+):(#[0-9a-f]{3,6})/gi)].map((m) => [m[1], m[2]]));
  for (const token of ['navy', 'ink', 'ink-soft', 'ink-muted', 'emerald-aa']) {
    assert.ok(tokens[token], `--${token} is not remapped for dark mode`);
    for (const surface of ['#030a1a', '#07172f', '#102447']) {
      const ratio = contrastRatio(parseHex(tokens[token]), parseHex(surface));
      assert.ok(ratio >= MINIMUM_AA_RATIO, `--${token} ${tokens[token]} on ${surface}: ${ratio.toFixed(2)}:1`);
    }
  }
});

for (const file of ['bto-calculator/index.html', 'stamp-duty-calculator/index.html']) {
  cases.push({
    name: `${file} copy confirmation on navy results panel`,
    file,
    foreground: ['.calc-copy-status', 'color'],
    background: '#0b1e3f',
  });
  for (const state of ['', ':hover']) {
    cases.push({
      name: `${file} WhatsApp CTA${state}`,
      file,
      foreground: ['.calc-cta a.calc-cta-whatsapp', 'color'],
      background: [`.calc-cta a.calc-cta-whatsapp${state}`, 'background'],
    });
  }
}

// JOE-472: the HDB town and condo district pages, which Lighthouse audits as
// /hdb-prices/yishun/ and /condo-prices/d15/. The page is #fdfbf6; tables are white.
for (const file of ['hdb-prices/yishun/index.html', 'condo-prices/d15/index.html']) {
  for (const [name, selector, background] of [
    ['source line', '.src', '#fdfbf6'],
    ['table header', 'th', '#ffffff'],
    ['footer text', 'footer', '#fdfbf6'],
    ['eyebrow', '.eyebrow', ['.eyebrow', 'background', '#fdfbf6']],
    ['primary CTA label', '.cta a.primary', ['.cta a.primary', 'background']],
  ]) {
    cases.push({ name: `${file} ${name}`, file, foreground: [selector, 'color'], background });
  }
}
for (const [name, selector, background] of [
  ['breadcrumb', '.crumbs', '#fdfbf6'],
  ['breadcrumb link', '.crumbs a', '#fdfbf6'],
  ['WhatsApp link', '.est-wa', '#fdfbf6'],
  ['WhatsApp link on the navy CTA', '.cta .est-wa,.cta .est-lead-note a', '#0b1e3f'],
  ['lead form button', '.est-lead button', ['.est-lead button', 'background']],
  ['valuation confirmation', '.est-form-done', ['.est-form-done', 'background']],
  ['valuation retry link', '.est-form-err a', '#0b1e3f'],
]) {
  cases.push({ name: `HDB town page ${name}`, file: 'hdb-prices/yishun/index.html', foreground: [selector, 'color'], background });
}

// Review cycle 23 Nov 2026: the calculators' hero, call box, disclaimer and
// first FAQ sit outside the main element, so the shared dark theme misses
// them; these two now restate the stamp duty calculator's dark colours.
for (const file of ['bto-calculator/index.html', 'renovation-loan-calculator/index.html']) {
  for (const [name, selector, background] of [
    ['dark FAQ heading', 'html.jt-theme-dark .calc-faq h2,html.jt-theme-dark .calc-faq h3,html.jt-theme-dark .calc-faq summary', '#030a1a'],
    ['dark FAQ answer', 'html.jt-theme-dark .calc-faq p', '#102447'],
    ['dark disclaimer', 'html.jt-theme-dark .calc-disclaimer,html.jt-theme-dark .calc-disclaimer strong', '#030a1a'],
    ['dark disclaimer link', 'html.jt-theme-dark .calc-disclaimer a', '#030a1a'],
    ['dark call-box button label', 'html.jt-theme-dark .calc-cta a', '#ffffff'],
    ['dark related-guide link', 'html.jt-theme-dark .calc-links a', '#102447'],
  ]) {
    cases.push({ name: `${file} ${name}`, file, foreground: [selector, 'color'], background });
  }
}
for (const file of ['bto-calculator/index.html', 'renovation-loan-calculator/index.html']) {
  cases.push({
    name: `${file} dark hero eyebrow and links`,
    file,
    foreground: ['html.jt-theme-dark .calc-hero .eyebrow,html.jt-theme-dark .calc-hero p a', 'color'],
    background: '#030a1a',
  });
}
for (const state of ['', ':hover']) {
  cases.push({
    name: `renovation-loan-calculator WhatsApp CTA${state}`,
    file: 'renovation-loan-calculator/index.html',
    foreground: ['.calc-cta a.calc-cta-whatsapp', 'color'],
    background: [`.calc-cta a.calc-cta-whatsapp${state}`, 'background'],
  });
}
// The HDB loan calculator's result panel (decision-tools.css) kept its mint
// surface in dark mode while main turned its labels white (1.0:1).
{
  const file = 'assets/decision-tools.css';
  const surface = ['html.jt-theme-dark :is(.decision-summary,.repayment-result-actions,.decision-placeholder)', 'background'];
  for (const [name, selector] of [
    ['dark result labels and values', 'html.jt-theme-dark :is(.decision-summary,.repayment-result-actions) :is(h3,dt,dd)'],
    ['dark headline repayment', 'html.jt-theme-dark #repaymentOutput .decision-summary :is(dt,dd):first-of-type'],
    ['dark result notes', 'html.jt-theme-dark :is(.repayment-result-actions,.decision-placeholder) p,html.jt-theme-dark .decision-placeholder'],
    ['dark result note links', 'html.jt-theme-dark .repayment-result-actions p a'],
  ]) {
    cases.push({ name: `decision tools ${name}`, file, foreground: [selector, 'color'], background: surface });
  }
  cases.push({
    name: 'decision tools dark WhatsApp action',
    file,
    foreground: ['html.jt-theme-dark main a.repayment-action-primary,html.jt-theme-dark main a.repayment-action-primary:hover', 'color'],
    background: ['.repayment-action-primary', 'background'],
  });
  cases.push({
    name: 'decision tools dark booking action',
    file,
    foreground: ['html.jt-theme-dark main a.repayment-action-secondary', 'color'],
    background: ['html.jt-theme-dark main a.repayment-action-secondary', 'background'],
  });
}
for (const [name, selector, background] of [
  ['dark hero links', 'html.jt-theme-dark .calc-hero p a', '#030a1a'],
  ['dark footer links', 'html.jt-theme-dark .calc-footer a', '#07172f'],
  ['dark footer credentials', 'html.jt-theme-dark .calc-footer .creds', '#07172f'],
]) {
  cases.push({ name: `calculator/index.html ${name}`, file: 'calculator/index.html', foreground: [selector, 'color'], background });
}

test('price pages give links and small print AA colours in both themes and underline links in text', () => {
  for (const file of ['hdb-prices/yishun/index.html', 'condo-prices/d15/index.html']) {
    const html = source(file);
    assert.match(html, /\ba\{color:var\(--emerald-text\);text-decoration:none\}/, `${file}: links must use --emerald-text`);
    assert.match(html, /main p a:not\(\[class\]\),footer p a\{text-decoration:underline\}/, `${file}: links in text must be underlined`);
    const light = variables(file);
    const dark = Object.fromEntries([...html.match(/html\.jt-theme-dark\{(--emerald-text:[^}]*)\}/)[1].matchAll(/--([a-z-]+):(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
    for (const token of ['emerald-text', 'muted']) {
      for (const surface of ['#fdfbf6', '#ffffff']) {
        const ratio = contrastRatio(parseHex(light.get(token)), parseHex(surface));
        assert.ok(ratio >= MINIMUM_AA_RATIO, `${file}: --${token} on ${surface}: ${ratio.toFixed(2)}:1`);
      }
      for (const surface of ['#030a1a', '#102447']) {
        const ratio = contrastRatio(parseHex(dark[token]), parseHex(surface));
        assert.ok(ratio >= MINIMUM_AA_RATIO, `${file}: dark --${token} on ${surface}: ${ratio.toFixed(2)}:1`);
      }
    }
  }
});

for (const contrastCase of cases) {
  test(`${contrastCase.name} meets WCAG AA contrast`, () => {
    const foreground = cssColour(
      contrastCase.file,
      contrastCase.foreground[0],
      contrastCase.foreground[1],
      contrastCase.foreground[2],
    );
    const background = Array.isArray(contrastCase.background)
      ? cssColour(
          contrastCase.file,
          contrastCase.background[0],
          contrastCase.background[1],
          contrastCase.background[2],
        )
      : resolveColor(contrastCase.file, contrastCase.background);
    const ratio = contrastRatio(foreground, background);

    assert.ok(
      ratio >= MINIMUM_AA_RATIO,
      `${contrastCase.name}: expected at least ${MINIMUM_AA_RATIO}:1, got ${ratio.toFixed(2)}:1`,
    );
  });
}

test('project comparisons fit their text and show a visible action without hover', () => {
  const file = 'new-launches/new-launches.css';
  const css = source(file);
  assert.doesNotMatch(css, /\.project-related-card\s*\{[^}]*aspect-ratio/);
  assert.doesNotMatch(css, /\.project-related-card-body\s*\{[^}]*position:\s*absolute/);
  assert.doesNotMatch(css, /\.project-related-card-cta\s*\{[^}]*(?:opacity:\s*0|visibility:\s*hidden|display:\s*none)/);
  for (const theme of ['', 'html.jt-theme-dark ']) {
    const surface = cssColour(file, theme + '.project-related', 'background');
    const focus = (theme ? theme + '.project-related ' : '') + '.project-related-card:focus-visible';
    const ring = theme ? cssColour(file, focus, 'outline-color')
      : resolveColor(file, declaration(file, focus, 'outline').split(' ').at(-1));
    assert.ok(contrastRatio(ring, surface) >= 3, focus);
  }
});

test('property guides underline inline links and keep dark-mode controls and launch notes readable', () => {
  const file = 'assets/site-theme.css';
  const links = 'main :is(.link-list,.launches,.project-gallery-note) a';
  assert.equal(declaration(file, links, 'text-decoration'), 'underline');
  for (const [selector, background] of [
    ['.launches .m', '#030a1a'],
    [':is(.quarterly-jump,.lease-case) summary', '#030a1a'],
    [':is(.quarterly-jump,.lease-case) summary', '#102447'],
    ['.lease-compare', '#102a49'],
  ]) {
    const ink = cssColour(file, 'html.jt-theme-dark main ' + selector, 'color');
    assert.ok(contrastRatio(ink, resolveColor(file, background)) >= MINIMUM_AA_RATIO, selector);
  }
});

test('homepage steps have readable numbers, dates, links and keyboard focus in both themes', () => {
  const file = 'index.html';
  assert.equal(declaration(file, '.process-lede a', 'text-decoration'), 'underline');
  for (const theme of ['', 'body.dark-mode ']) {
    const panel = theme ? '#07183a' : '#fbfaf7';
    const card = theme ? '#142444' : '#ffffff';
    const step = theme + '.process-when';
    const focus = theme + '.process-lede a:focus-visible,' + theme + '.process-timeline:focus-visible';
    const ink = selector => cssColour(file, theme + selector, 'color');
    assert.ok(contrastRatio(ink('.process-when'), cssColour(file, step, 'background', card)) >= MINIMUM_AA_RATIO, step);
    assert.ok(contrastRatio(ink('.process-num'), resolveColor(file, card)) >= MINIMUM_AA_RATIO);
    assert.ok(contrastRatio(ink('.process-lede a'), resolveColor(file, panel)) >= MINIMUM_AA_RATIO);
    assert.ok(contrastRatio(cssColour(file, focus, 'outline-color'), resolveColor(file, panel)) >= 3, focus);
  }
});

test('homepage booking choices keep their labels and focus outlines readable in both themes', () => {
  const file = 'index.html';
  const primary = '.book-choice-primary';
  const gradient = declaration(file, primary, 'background');
  const stops = gradient.match(/var\(--[\w-]+\)/g);
  assert.equal(stops?.length, 2);
  const ink = cssColour(file, primary + ' h3,' + primary + ' p,' + primary + ' .book-choice-cta', 'color');
  for (const stop of stops) {
    assert.ok(contrastRatio(ink, resolveColor(file, stop)) >= MINIMUM_AA_RATIO, stop);
  }

  for (const theme of ['', 'body.dark-mode ']) {
    const secondary = theme ? theme + '.book-choice:not(.book-choice-primary)' : '.book-choice';
    const surface = declaration(file, theme + '.book-section', 'background');
    const card = cssColour(file, secondary, 'background', surface);
    const label = cssColour(file, theme ? secondary + ' .book-choice-cta' : '.book-choice-cta', 'color');
    assert.ok(contrastRatio(label, card) >= MINIMUM_AA_RATIO, secondary);
    const badge = theme + '.book-choice-badge';
    assert.ok(contrastRatio(cssColour(file, badge, 'color'), cssColour(file, badge, 'background')) >= MINIMUM_AA_RATIO, badge);
    const focus = cssColour(file, theme + '.book-choice:focus-visible', 'outline-color');
    assert.ok(contrastRatio(focus, resolveColor(file, surface)) >= 3, theme + 'booking focus');
  }
});

test('homepage valuation copy, field outlines and privacy link remain distinct in both themes', () => {
  const file = 'index.html';
  for (const theme of ['', 'body.dark-mode ']) {
    const surface = declaration(file, theme + '.val-popup-inner', 'background');
    const control = theme + '.val-popup-form input,' + theme + '.val-popup-form select';
    const field = cssColour(file, control, 'background', surface);
    const border = theme ? cssColour(file, control, 'border-color', surface)
      : resolveColor(file, declaration(file, control, 'border').split(' ').at(-1));
    assert.ok(contrastRatio(border, resolveColor(file, surface)) >= 3, control);
    for (const selector of ['.val-popup-sub', '.val-popup-note']) {
      const ink = cssColour(file, theme + selector, 'color', surface);
      assert.ok(contrastRatio(ink, resolveColor(file, surface)) >= MINIMUM_AA_RATIO, theme + selector);
    }
    const hint = cssColour(file, theme + '.val-popup-form input::placeholder', 'color', 'rgb(' + field.join(',') + ')');
    assert.ok(contrastRatio(hint, field) >= MINIMUM_AA_RATIO, theme + 'placeholder');
  }
  assert.equal(declaration(file, '.val-popup-note a', 'text-decoration'), 'underline');
});

test('the dark cookie banner keeps its own link colour inside the sold-prices form', () => {
  const file = 'neighbour-prices/index.html';
  const theme = 'assets/site-theme.css';
  const css = source(theme);
  const rule = css.split('\n').find(line => line.includes('.np-hint a') && line.includes('color:#047857'));
  assert.ok(rule && rule.includes('.np-how a') && rule.includes('.np-error a'));
  assert.doesNotMatch(rule, /main:has\(\.np-card\)\s+p\s*>/);
  const background = cssColour(file, '.jt-cb', 'background', '#fff');
  const privacy = cssColour(file, '.jt-cb a', 'color');
  assert.ok(contrastRatio(privacy, background) >= MINIMUM_AA_RATIO);
  assert.equal(declaration(file, '.jt-cb a', 'text-decoration'), 'underline');
  assert.equal(declaration(theme, '.np-card :is(.np-hint,.np-error) a', 'text-decoration'), 'underline');
  const lookupLink = resolveColor(theme, '#047857');
  for (const surface of ['.np-card', '.np-error']) {
    assert.ok(contrastRatio(lookupLink, cssColour(file, surface, 'background')) >= MINIMUM_AA_RATIO);
  }
});

// JOE-492: the 22 Dec 2026 browser audit found these on live pages. Static
// checks on the rules, since nothing else in the suite renders dark mode.
test('the seller lander form heading is not white on its white card', () => {
  for (const file of ['sell/ads-landing.css', 'rent-out/ads-landing.css', 'sell-hdb/singapore/ads-landing.css']) {
    assert.equal(declaration(file, '.lp-final .lp-form-card h2', 'color'), 'var(--navy)', file);
  }
});

test('shared dark-mode rules cover guide menus, related links, town cards and footers', () => {
  const css = source('assets/site-theme.css');
  const dark = css.slice(css.indexOf('/* Dark-mode readability (JOE-492)'));
  assert.ok(dark.length > 0);
  const rule = (part) => {
    const line = dark.split('\n').find((l) => l.startsWith('html.jt-theme-dark') && l.includes(part));
    assert.ok(line, `missing dark rule for ${part}`);
    return line;
  };
  const colour = (part) => rule(part).match(/[{;]color:(#[0-9a-f]{3,6})/)[1];
  const luminance = (hex) => {
    const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  assert.match(rule('.related-posts a,.nearby a){'), /background:#0b1e3f/);
  for (const [part, background] of [
    ['.nearby) a{', '#0b1e3f'], ['.town-card .t', '#102447'], ['.article-byline div', '#102447'],
    ['.creds a){', '#07172f'], ['.calc-count label', '#07172f'], ['.proof blockquote', '#030a1a'],
  ]) {
    assert.ok(ratio(colour(part), background) >= MINIMUM_AA_RATIO, `${part} on ${background}`);
  }
});

test('the dark copy button keeps its contrast on hover and after copying', () => {
  const file = 'assets/decision-tools.css';
  assert.equal(declaration(file, 'html.jt-theme-dark .decision-tool .repayment-copy:hover', 'background'), '#102447');
  assert.equal(declaration(file, 'html.jt-theme-dark .decision-tool .repayment-copy:hover', 'color'), '#6ee7c1');
  // The light rule carries !important, so the dark one must too.
  assert.equal(declaration(file, 'html.jt-theme-dark .repayment-copy-status', 'color'), '#6ee7c1!important');
});
