// Lead capture for the /hdb-prices/<town>/ estate pages.
//
// These pages are the site's highest-intent organic entry points — someone
// reading their own town's resale median is usually a seller sizing up a move —
// but they carried no form and no WhatsApp link, so that intent had nowhere to
// go. One shared handler rather than 26 inline copies.
//
// Loaded alongside /js/recaptcha-helper.js, which injects the honeypot and
// supplies window.getRecaptchaToken.
(function () {
  'use strict';

  // The seller block's sold-price lookup is assets/block-estimate.js, three
  // module requests. Loading them with the page cost about 0.3s of LCP on a
  // throttled phone, so fetch them when the block is nearly in view or is first
  // touched. Keep its CSS in the page head so the button never moves on focus.
  // The valuation guide uses the same lazy lookup, without the town lead form.
  var lookup = document.querySelector('.est-sell [data-jt-estimate], #guide-estimate[data-jt-estimate]');
  if (lookup) {
    var lookupModule;
    var loadLookup = function () {
      if (!lookupModule) {
        lookupModule = import('/assets/block-estimate.js').catch(function () { lookupModule = null; });
      }
      return lookupModule;
    };
    // A paste + tap can beat the module download. Queue just one submission,
    // then use the normal widget handler or the existing GET fallback.
    var lookupForm = lookup.querySelector('.jte-form');
    var pendingSearch = false;
    lookupForm.addEventListener('submit', function (event) {
      if (lookup.dataset.jteReady === 'true') return;
      event.preventDefault();
      if (pendingSearch) return;
      pendingSearch = true;
      var status = lookupForm.querySelector('.jte-status');
      var button = lookupForm.querySelector('button[type="submit"]');
      button.disabled = true;
      status.textContent = 'Loading the sales search…';
      var finish = function () {
        if (!pendingSearch) return;
        pendingSearch = false;
        clearTimeout(timer);
        button.disabled = false;
        status.textContent = '';
        if (lookup.dataset.jteReady === 'true') lookupForm.requestSubmit();
        else {
          // The input may have changed during a slow download. submit()
          // bypasses validation, so recheck forms with native constraints.
          if (lookupForm.noValidate || lookupForm.reportValidity()) lookupForm.submit();
        }
      };
      var timer = setTimeout(finish, 5000);
      loadLookup().then(finish);
    });
    lookup.addEventListener('focusin', loadLookup);
    lookup.addEventListener('pointerdown', loadLookup);
    if ('IntersectionObserver' in window) {
      // The block and street fields expand the lookup. On a jump straight
      // to the table, loading them above it can push the rankings back down.
      var margin = document.getElementById('town-ranks') ? '0px 0px 400px' : '400px 0px';
      var lookupSeen = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { lookupSeen.disconnect(); loadLookup(); }
      }, { rootMargin: margin });
      lookupSeen.observe(lookup);
    } else {
      loadLookup();
    }
  }

  // The Seller's Checklist offer (assets/checklist-offer.js) goes at the foot
  // of the seller block. The slot is created here, not in the page HTML: the
  // town pages have a size budget and the offer needs script anyway.
  var sellerBlock = document.querySelector('.est-sell');
  if (sellerBlock) {
    var checklistSlot = document.createElement('div');
    checklistSlot.setAttribute('data-jt-checklist', '');
    sellerBlock.appendChild(checklistSlot);
    var checklistScript = document.createElement('script');
    checklistScript.src = '/assets/checklist-offer.js';
    document.head.appendChild(checklistScript);
  }

  var form = document.getElementById('estateLeadForm');
  if (!form) return;

  // On a direct visit the browser can follow #rent or a flat type before
  // the seller checklist and fonts above it finish changing the page height.
  // As on the FAQ page, yield to user input and leave history restores alone.
  function settleTownLink() {
    var guard = window.jtTownLink;
    if (!guard || guard.signal.aborted) return;
    var navigation = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (!document.fonts || !navigation || navigation.type !== 'navigate') return guard.abort();
    var fragment = window.location.hash;
    window.addEventListener('load', async function () {
      await document.fonts.ready;
      requestAnimationFrame(function () {
        if (guard.signal.aborted) return;
        guard.abort();
        if (window.location.hash !== fragment) return;
        // The rankings and the MRT and budget comparisons sit below
        // the checklist too. A shared link can point directly into a section.
        var target = document.querySelector(
          'section[data-est]:target, #estateLeadForm:target, #town-ranks:target, #recent-ranks:target, ' +
          'section[data-est] > h3[id$="-mrt"]:target, section[data-est] > [data-ts-ceiling]:target'
        );
        if (!target) return;
        var top = target.getBoundingClientRect().top;
        var offset = parseFloat(getComputedStyle(target).scrollMarginTop);
        if (top < offset - 16 || top > offset + 64) {
          target.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
      });
    }, { once: true, signal: guard.signal });
  }
  settleTownLink();

  // The seller block's sold-price lookup (assets/block-estimate.js) fires
  // jte:valuation from its "Get Joe's valuation" button; on town pages that
  // means this form.
  document.addEventListener('jte:valuation', function () {
    // The form can be many screens away. Keep focus with the tap and
    // avoid a delayed focus stealing the next keystroke or field choice.
    var name = form.querySelector('input[name="name"]');
    if (name) name.focus({ preventScroll: true });
    (name || form).scrollIntoView({ behavior: 'instant', block: 'center' });
  });

  // Label existing WhatsApp links for the shared contact_click listener.
  // Opening a draft is distinct from submitting the valuation form.
  function tagContact(selector, location, type) {
    var link = document.querySelector(selector);
    if (!link || link.hasAttribute('data-cta-location')) return;
    link.setAttribute('data-cta-location', location);
    link.setAttribute('data-lead-type', type);
  }
  tagContact('.est-sell-wa[data-cta="whatsapp-estate-seller"]', 'estate_seller', 'valuation');
  tagContact('#for-sale [data-cta="whatsapp-estate"]', 'estate_buyer_price', 'hdb_buyer');
  tagContact('.cta [data-cta="whatsapp-estate"]', 'estate_valuation', 'valuation');

  var loadedAt = Date.now();
  var town = form.getAttribute('data-town') || '';
  // The shared consent-aware helper is deferred after this script.
  document.addEventListener('DOMContentLoaded', function () {
    if (window.jtObserveLeadForm) window.jtObserveLeadForm(form, { leadType: 'valuation' });
  });
  function trackStage(stage) {
    if (window.jtTrackLeadFormStage) window.jtTrackLeadFormStage(form, stage, { lead_type: 'valuation' });
  }

  function showError(message) {
    var box = form.querySelector('.est-form-err');
    if (!box) {
      box = document.createElement('p');
      box.className = 'est-form-err';
      box.setAttribute('role', 'alert');
      form.appendChild(box);
    }
    // Always leave a reachable way through: a failed POST must not be a dead end.
    box.innerHTML = '';
    box.appendChild(document.createTextNode(message + ' '));
    var link = document.createElement('a');
    link.href = 'https://wa.me/6581881488';
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('data-cta-location', 'estate_form_recovery');
    link.setAttribute('data-lead-type', 'valuation');
    link.textContent = 'WhatsApp Joe';
    box.appendChild(link);
    if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();

    var submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return; // double-submit guard
    // recaptcha-helper.js injects "website_url"; other pages carry an inline
    // "company_website". submit-lead.js checks both, so check both here too —
    // testing only one silently disables the client-side gate.
    var trapped = ['website_url', 'company_website'].some(function (n) {
      var el = form.querySelector('[name="' + n + '"]');
      return el && el.value;
    });
    if (trapped) return;

    // Must be >= submit-lead.js's time-on-form floor (currently 3000ms). The server
    // returns a silent HTTP 200 for anything under it — indistinguishable from a real
    // success — so with no client-side gate at all, a real visitor whose autofill
    // fills name+phone in well under a second gets shown "Got it" while the lead is
    // dropped. tests/estate-lead-form.test.mjs pins this against the server floor.
    form.elements.name.value = form.elements.name.value.trim();
    form.elements.phone.value = form.elements.phone.value.trim();
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    if (window.jtWaitForSpamFloor) {
      if (!window.jtWaitForSpamFloor(form, loadedAt, 3000, function () {
        form.requestSubmit();
      })) return;
    } else if (Date.now() - loadedAt < 3000) {
      // If the deferred helper is unavailable, a quick autofill still gets
      // one attempt. Re-read the fields and the honeypot when the wait ends.
      var label = submit.textContent;
      submit.disabled = true;
      submit.textContent = 'Please wait…';
      setTimeout(function () {
        submit.disabled = false;
        submit.textContent = label;
        form.requestSubmit();
      }, 3000 - (Date.now() - loadedAt));
      return;
    }

    var previousError = form.querySelector('.est-form-err');
    if (previousError) previousError.remove();
    trackStage('submit_attempt');
    var originalLabel = submit.textContent;
    submit.disabled = true;
    submit.textContent = 'Sending…';

    var payload = {
      lead_type: 'valuation',
      full_name: form.elements.name.value.trim(),
      mobile_number: form.elements.phone.value.trim(),
      property_type: 'HDB',
      town: town,
      message: town ? 'Valuation request from the ' + town + ' HDB price page' : '',
      source_site: 'joetay.com',
      landing_page: window.location.pathname,
      submitted_at: new Date().toISOString(),
      time_on_form_ms: Date.now() - loadedAt,
    };
    if (window.jtGetLeadAttribution) Object.assign(payload, window.jtGetLeadAttribution());

    var tokenPromise = window.getRecaptchaToken
      ? window.getRecaptchaToken('estate_valuation')
      : Promise.resolve('');

    tokenPromise
      .then(function (token) {
        payload.recaptcha_token = token;
        return fetch('/.netlify/functions/submit-lead', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      })
      .then(function (res) {
        if (!res.ok) throw new Error('submit failed');
        return res.json();
      })
      .then(function (result) {
        if (result.ok !== true) throw new Error(result.error || 'submit failed');
        var done = document.createElement('div');
        done.className = 'est-form-done';
        done.setAttribute('role', 'status');
        done.textContent = town
          ? 'Got it — I’ll come back to you with a considered ' + town + ' valuation within 24 hours.'
          : 'Got it — I’ll come back to you within 24 hours.';
        form.replaceWith(done);
        done.setAttribute('tabindex', '-1');
        done.focus();
        trackStage('success');
        if (window.jtTrackConversion) window.jtTrackConversion('generate_lead', {
          method: 'website_form', lead_type: 'valuation', property_type: 'HDB', town: town
        });
      })
      .catch(function () {
        submit.disabled = false;
        submit.textContent = originalLabel;
        trackStage('recovery');
        showError('Could not send that just now.');
      });
  });

  // If this script does not load the only options are a call or WhatsApp.
  var fields = form.querySelector('fieldset');
  if (fields) {
    fields.disabled = false;
    fields.hidden = false;
  }
})();
