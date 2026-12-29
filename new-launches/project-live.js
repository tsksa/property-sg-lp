// Fills a project page's unit-mix table with live prices and availability.
//
// The table is rendered statically (unit types, sizes, unit counts) so it reads
// fine to search engines and with JavaScript off. This only adds the figures
// that change daily, fetched from /.netlify/functions/era-prices, and only when
// that function says they passed its plausibility checks. Any failure leaves
// the static table and the "ask Joe for today's price list" line untouched —
// the page never shows a stale or partial price.
(function () {
  var section = document.querySelector('[data-project-live]');
  if (!section || !window.fetch) return;
  var slug = section.getAttribute('data-slug');
  if (!slug) return;

  var nf = new Intl.NumberFormat('en-SG');
  function money(value) {
    if (!(value > 0)) return '—';
    if (value >= 1000000) return '$' + (value / 1000000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '') + 'm';
    return '$' + nf.format(Math.round(value / 1000)) + 'k';
  }
  function psf(min, max) {
    if (!(min > 0)) return '—';
    return max > min ? '$' + nf.format(min) + '–' + nf.format(max) : '$' + nf.format(min);
  }
  function when(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Singapore' });
  }
  function append(parent, tag, text) {
    var el = document.createElement(tag);
    if (text != null) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function addStat(summary, key, value, label) {
    var stat = append(summary, 'div');
    stat.className = 'project-live-stat';
    append(stat, 'span', value).setAttribute('data-live-total', key);
    append(stat, 'small', label);
  }

  fetch('/.netlify/functions/era-prices?slug=' + encodeURIComponent(slug), { headers: { Accept: 'application/json' } })
    .then(function (response) { return response.ok ? response.json() : null; })
    .then(function (data) {
      if (!data || data.live !== true || data.slug !== slug || !data.totals || !Array.isArray(data.mix) || !data.mix.length) return;
      var updated = data.fetchedAt && when(data.fetchedAt);
      if (!updated || !data.source || !data.source.url) return;
      // Some agency totals include shops or differ from the residential plan.
      // In that case neither the percentage nor "units left" is comparable.
      var homes = Number(section.getAttribute('data-home-count'));
      if (!(homes > 0) || data.totals.units !== homes) return;
      if (!Number.isInteger(data.totals.available) || data.totals.available < 0 || data.totals.available > homes ||
          !Number.isFinite(data.totals.soldPercent) || data.totals.soldPercent < 0 || data.totals.soldPercent > 100) return;
      if (data.mix.some(function (row) {
        return !row || !row.type || (row.available != null &&
          (!Number.isInteger(row.available) || row.available < 0 || row.available > data.totals.available));
      })) return;

      // Keep the plain HTML useful to readers that extract tables without CSS.
      // An older cached page may already have the three hidden columns.
      var table = section.querySelector('.project-unitmix-table');
      var header = table && table.querySelector('thead tr');
      var footer = table && table.querySelector('tfoot tr');
      var summary = section.querySelector('[data-live-summary]');
      if (!header || !summary) return;
      var rows = new Map(data.mix.map(function (row) { return [row.type, row]; }));
      var addColumns = !header.querySelector('[data-live]');
      if (addColumns) {
        ['From', 'PSF', 'Available'].forEach(function (label) {
          var th = append(header, 'th', label);
          th.scope = 'col';
          th.setAttribute('data-live', '');
        });
        if (footer) append(footer, 'td').colSpan = 3;
      }
      section.querySelectorAll('tr[data-unit-type]').forEach(function (tr) {
        if (addColumns) {
          ['price', 'psf', 'available'].forEach(function (key) {
            append(tr, 'td').setAttribute('data-live', key);
          });
        }
        var row = rows.get(tr.getAttribute('data-unit-type')) || {};
        var soldOut = row.available === 0;
        var confirmedAvailable = row.available > 0;
        tr.querySelector('[data-live="price"]').textContent = soldOut ? 'Sold out' : confirmedAvailable && row.minPrice > 0 ? money(row.minPrice) : 'Confirm';
        tr.querySelector('[data-live="psf"]').textContent = confirmedAvailable && row.minPrice > 0 ? psf(row.minPsf, row.maxPsf) : '—';
        tr.querySelector('[data-live="available"]').textContent = row.available == null ? 'Unconfirmed' : nf.format(row.available);
        if (soldOut) tr.classList.add('is-sold-out');
      });

      var hint = table.createCaption();
      hint.className = 'project-live-hint';
      hint.textContent = 'Scroll across for prices and availability.';
      summary.textContent = '';
      addStat(summary, 'soldPercent', data.totals.soldPercent + '%', 'sold');
      addStat(summary, 'available', nf.format(data.totals.available) + ' of ' + nf.format(data.totals.units), 'units left');
      var hasAvailablePrice = data.totals.available > 0 && data.priceRange && data.priceRange.min > 0;
      addStat(summary, 'from', hasAvailablePrice ? money(data.priceRange.min) : data.totals.available === 0 ? 'Sold out' : 'Confirm price', 'available units from');
      addStat(summary, 'psf', hasAvailablePrice && data.psfRange ? psf(data.psfRange.min, data.psfRange.max) : '—', 'available units psf');
      var bar = append(summary, 'div');
      bar.className = 'project-live-bar';
      bar.setAttribute('aria-hidden', 'true');
      var fill = append(bar, 'span');
      fill.setAttribute('data-live-bar', '');
      fill.style.width = data.totals.soldPercent + '%';
      summary.hidden = false;

      var status = section.querySelector('[data-live-status]');
      if (status) {
        status.textContent = '';
        status.appendChild(document.createTextNode('Live prices and availability as listed on '));
        var link = document.createElement('a');
        link.href = data.source.url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = "ERA's project listing";
        status.appendChild(link);
        status.appendChild(document.createTextNode(', updated ' + updated + '. '));
        if (!hasAvailablePrice) {
          status.appendChild(document.createTextNode(data.totals.available === 0
            ? 'No units are listed as available. '
            : 'A starting price for confirmed available units is not listed; ask Joe to verify. '));
        }
        var ask = document.createElement('a');
        ask.href = 'https://wa.me/6581881488?text=' + encodeURIComponent('Hi Joe, please send me the latest price list and available stacks for this project: ' + document.title);
        ask.target = '_blank';
        ask.rel = 'noopener';
        ask.setAttribute('data-cta-location', 'launch_unit_mix');
        ask.setAttribute('data-lead-type', 'project_enquiry');
        ask.textContent = 'Ask Joe for specific stacks and floors';
        status.appendChild(ask);
        status.appendChild(document.createTextNode('.'));
      }
      section.classList.add('is-live');
    })
    .catch(function () { /* static table and fallback copy stay as rendered */ });
})();
