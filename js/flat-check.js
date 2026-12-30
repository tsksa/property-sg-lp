// The flat check form on /hdb-prices/<town>/<flat>/ and the sell-first guide.
//
// On a price page step 1 (block, street, floor) finds matching sales in the
// page's own table, and step 2 asks for contact details. The guide has one
// step. Loaded with /js/recaptcha-helper.js, which adds the honeypot and the
// reCAPTCHA token.
//
// Joe's WhatsApp alert for a valuation prints hdb_type, detected_address and
// selling_timeline, not the message, so everything he needs goes in those.
(function () {
  'use strict';
  var form = document.getElementById('flatCheckForm');
  if (!form) return;
  var loadedAt = Date.now();
  var town = form.getAttribute('data-town') || '';
  var first = form.querySelector('[data-step="1"]');
  var second = form.querySelector('[data-step="2"]');
  var results = form.querySelector('[data-matches]');
  var send = form.querySelector('[data-send]');
  var show = form.querySelector('[data-show]');
  var matchedFlat = null;
  var pendingSend = null;
  var contact = first && form.querySelector('[data-cta="whatsapp-flat-check"]');
  var seller, heading, legend, lastIntent;

  // The same link is available before and after matching sales. Only use
  // the public flat type and town in a draft, never the visitor's inputs.
  function updateContact() {
    if (!contact) return;
    var intent = value('intent');
    if (intent === lastIntent) return;
    lastIntent = intent;
    var buying = intent === 'Buying';
    var home = 'a ' + form.getAttribute('data-noun') + ' in ' + town;
    var message = '';
    if (buying) {
      message = 'Hi Joe, I’m looking at ' + home + '. Can you compare the asking price with recent sales?';
    } else if (intent === 'Just checking') {
      message = 'Hi Joe, can you help me check recent prices for ' + home + '?';
    }
    contact.href = message ? 'https://wa.me/6581881488?text=' + encodeURIComponent(message) : seller.href;
    contact.textContent = buying ? 'Check an asking price on WhatsApp' : seller.label;
    contact.setAttribute('data-lead-type', buying ? 'hdb_buyer' : 'valuation');
    if (heading) {
      if (message) heading.textContent = 'Compare prices for ' + home.replace('-room', '\u2011room');
      else heading.replaceChildren.apply(heading, seller.heading);
    }
    if (legend) legend.textContent = buying ? 'Which flat are you considering?' : seller.legend;
  }

  function value(name) {
    var field = form.elements[name];
    return field ? field.value.trim() : '';
  }
  function open(group, on) {
    group.disabled = !on;
    group.hidden = !on;
  }
  function chosen(name) {
    var field = form.elements[name];
    return field && field.value ? field.options[field.selectedIndex].text : '';
  }
  function add(parent, tag, text) {
    var el = document.createElement(tag);
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }

  function findSales() {
    var floor = Number(value('storey'));
    var rows = Array.prototype.slice.call(document.querySelectorAll('tr[data-b]')).filter(function (row) {
      return row.getAttribute('data-s') === value('street');
    });
    var own = rows.filter(function (row) {
      return row.getAttribute('data-b').toUpperCase() === value('block').toUpperCase();
    });
    // 13 is the open-ended "13 and above" choice, so every higher floor matches it.
    var near = function (row) {
      var sold = Number(row.getAttribute('data-f'));
      return floor === 13 && sold > 13 ? 0 : Math.abs(sold - floor);
    };
    var pick = (own.length ? own : rows).sort(function (a, b) {
      return near(a) - near(b) || b.cells[4].textContent.localeCompare(a.cells[4].textContent);
    });
    return { own: own.length, total: pick.length, rows: pick.slice(0, 5) };
  }

  function selection() {
    return ['block', 'street', 'storey', 'intent'].map(value).join('\n');
  }

  function clearOldMatches() {
    updateContact();
    if (matchedFlat === null || matchedFlat === selection()) return;
    matchedFlat = null;
    results.hidden = true;
    results.textContent = '';
    open(second, false);
    clearError();
    show.type = 'submit';
    show.textContent = 'Show matching sales';
    // Cancel a queued enquiry even if the visitor opens the next results immediately.
    if (pendingSend) {
      clearTimeout(pendingSend.timer);
      send.disabled = false;
      send.textContent = pendingSend.label;
      pendingSend = null;
    }
  }

  function showSales() {
    clearOldMatches();
    var noun = form.getAttribute('data-noun');
    var found = findSales();
    matchedFlat = selection();
    var street = value('street') === 'other' ? 'your street' : chosen('street');
    results.textContent = '';
    var lead = found.own
      ? found.own + (found.own === 1 ? ' sale' : ' sales') + ' in Blk ' + value('block').toUpperCase() + ' in the last 12 months. Closest floors first:'
      : found.total
        ? 'No ' + noun + ' sales in Blk ' + value('block').toUpperCase() + ' in the last 12 months. Closest floors on ' + street + ':'
        : 'No ' + noun + ' sales on ' + street + ' in the last 12 months. Joe can compare the nearest streets for you.';
    add(results, 'p', lead);
    if (found.rows.length) {
      var list = add(results, 'ul');
      list.className = 'fc-records';
      list.setAttribute('role', 'list');
      found.rows.forEach(function (row) {
        var area = row.cells[5] && row.cells[5].textContent;
        var month = row.cells[4].textContent;
        var item = add(list, 'li');
        add(item, 'strong', row.cells[3].textContent);
        item.append(' ');
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
          var label = new Date(month + '-01T00:00:00Z').toLocaleDateString('en-SG', {
            month: 'short', year: 'numeric', timeZone: 'UTC',
          }).replace(' ', '\u00a0');
          add(item, 'time', label).dateTime = month;
        } else add(item, 'span', month);
        item.append(' ');
        add(item, 'span', 'Blk ' + row.getAttribute('data-b') + ', floors ' + row.cells[1].textContent + (area && area !== '–' ? ', ' + area : '') + ', ' + row.cells[2].textContent + ' of lease left');
      });
    }
    // The sales table can add a street comparison before focus moves.
    // Keep the block check usable when the optional module is unavailable.
    if (found.total && value('street') !== 'other') results.dispatchEvent(new Event('jte:flat-matches'));
    var buying = value('intent') === 'Buying';
    if (buying) {
      var link = add(add(results, 'p'), 'a', 'See the steps for buyers');
      link.href = '#for-sale';
    }
    results.hidden = false;
    open(second, !buying);
    // Enter in step 2 must send the form, not search again.
    show.type = buying ? 'submit' : 'button';
    show.textContent = 'Update matching sales';
    results.focus({ preventScroll: true });
    results.scrollIntoView({ block: 'nearest' });
  }

  function stage(name) {
    if (window.jtTrackLeadFormStage) window.jtTrackLeadFormStage(form, name, { lead_type: 'valuation' });
  }
  function clearError() {
    var old = form.querySelector('.fc-err');
    if (old) old.remove();
  }
  function showError() {
    clearError();
    var box = add(form, 'p', 'Could not send that just now. ');
    box.className = 'fc-err';
    box.setAttribute('role', 'alert');
    // A failed send must never be a dead end.
    var link = add(box, 'a', 'WhatsApp Joe');
    link.href = 'https://wa.me/6581881488';
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('data-cta-location', 'flat_check_recovery');
    link.setAttribute('data-lead-type', 'valuation');
    box.scrollIntoView({ block: 'nearest' });
  }

  function details() {
    var address = value('address') || ('Blk ' + value('block').toUpperCase() + ' ' + (value('street') === 'other' ? '(other street) ' + town : chosen('street')) + ', floors ' + chosen('storey'));
    var plan = [
      value('selling_timeline'),
      value('condo_budget') && 'condo budget ' + value('condo_budget'),
      value('loan_left') && 'loan left ' + value('loan_left'),
    ].filter(Boolean).join('; ');
    return { address: address, plan: plan };
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (window.jtObserveLeadForm) window.jtObserveLeadForm(form, { leadType: 'valuation' });
  });
  if (show) {
    if (contact) {
      heading = document.getElementById('fc-h');
      legend = first.querySelector('legend');
      seller = {
        href: contact.href, label: contact.textContent,
        // Restore the original room label as well as the words when switching back.
        heading: heading && Array.prototype.slice.call(heading.childNodes),
        legend: legend && legend.textContent,
      };
      var actions = contact.parentElement;
      var phone = actions.querySelector('a[href^="tel:"]');
      if (phone) {
        // The buyer steps can receive focus before the contact links scroll into view.
        phone.textContent = phone.textContent.replace(/^call /, 'Call ');
        actions.replaceChildren(contact, phone);
        actions.setAttribute('data-jt-result-actions', '');
        results.setAttribute('data-jt-result-actions', '');
      }
      updateContact();
      // Browsers can restore the selection without an input or change event.
      window.addEventListener('pageshow', clearOldMatches);
      form.addEventListener('reset', function () { queueMicrotask(clearOldMatches); });
      contact.addEventListener('focus', updateContact);
      contact.addEventListener('click', updateContact);
    }
    first.addEventListener('input', clearOldMatches);
    first.addEventListener('change', clearOldMatches);
    show.addEventListener('click', function () {
      if (show.type === 'button' && valid(first)) showSales();
    });
    // Once step 2 is open, Enter in the block field would send the enquiry.
    first.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' || event.target.tagName !== 'INPUT') return;
      event.preventDefault();
      if (valid(first)) showSales();
    });
  }
  function valid(group) {
    return Array.prototype.every.call(group.querySelectorAll('input,select'), function (field) { return field.reportValidity(); });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    // Autofill can change a selection without firing an input event.
    if (show) clearOldMatches();
    if (second && (second.disabled || value('intent') === 'Buying')) {
      if (valid(first)) showSales();
      return;
    }
    if (send.disabled) return;
    var trap = form.querySelector('[name="website_url"]');
    if (trap && trap.value) return;
    ['name', 'phone'].forEach(function (name) { form.elements[name].value = value(name); });
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    var label = send.textContent;
    // submit-lead.js drops anything sent within 3 seconds of loading but still
    // answers 200, so a fast autofill has to wait here.
    var wait = 3000 - (Date.now() - loadedAt);
    if (wait > 0) {
      send.disabled = true;
      send.textContent = 'Please wait…';
      pendingSend = { label: label };
      pendingSend.timer = setTimeout(function () {
        pendingSend = null;
        send.disabled = false;
        send.textContent = label;
        form.requestSubmit(send);
      }, wait);
      return;
    }
    clearError();
    stage('submit_attempt');
    send.disabled = true;
    send.textContent = 'Sending…';
    var info = details();
    if (first) first.disabled = true;
    var type = value('hdb_type') || form.getAttribute('data-hdb-type') || '';
    var payload = {
      lead_type: 'valuation',
      full_name: value('name'),
      mobile_number: value('phone'),
      property_type: 'HDB',
      hdb_type: type,
      detected_address: info.address,
      selling_timeline: info.plan,
      intent: value('intent') || form.getAttribute('data-intent') || '',
      town: town,
      message: [type, info.address, info.plan].filter(Boolean).join(' | '),
      source_site: 'joetay.com',
      landing_page: window.location.pathname,
      submitted_at: new Date().toISOString(),
      time_on_form_ms: Date.now() - loadedAt,
    };
    if (window.jtGetLeadAttribution) Object.assign(payload, window.jtGetLeadAttribution());
    fetch('/.netlify/functions/submit-lead', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then(function (res) {
      if (!res.ok) throw new Error('submit failed');
      return res.json();
    }).then(function (result) {
      if (result.ok !== true) throw new Error('submit failed');
      stage('success');
      if (window.jtTrackConversion) {
        window.jtTrackConversion('generate_lead', { method: 'website_form', lead_type: 'valuation', property_type: 'HDB', town: town });
      }
      var done = document.createElement('div');
      done.className = 'fc-done';
      done.setAttribute('role', 'status');
      done.tabIndex = -1;
      done.textContent = 'Thank you. Joe has your details and will contact you on the number you gave.';
      form.replaceWith(done);
      done.focus();
    }).catch(function () {
      if (first) first.disabled = false;
      send.disabled = false;
      send.textContent = label;
      stage('recovery');
      showError();
    });
  });

  // Without this script the page offers WhatsApp and a phone number instead.
  open(first || form.querySelector('fieldset'), true);
})();
