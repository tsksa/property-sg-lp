/* joetay.com reCAPTCHA v3 helper + honeypot injector
 *
 * Loaded on every form page. Two responsibilities:
 *
 *   (a) Inject a `website_url` honeypot field into lead forms
 *       (off-screen, aria-hidden, tabindex=-1). Bots that fill every field
 *       trip this and the backend silently rejects.
 *
 *   (b) Once the real Site Key is plugged in below AND `RECAPTCHA_SECRET` is
 *       set on Netlify, every form submission to /api/submit-lead or
 *       /.netlify/functions/submit-lead automatically picks up a fresh
 *       reCAPTCHA v3 token (action=lead_submit) via a transparent fetch wrapper.
 *       Existing form handlers stay untouched.
 */
(function () {
  var SITE_KEY = '6LcIxO8sAAAAAKcaeJOtScQGH8zWW6ttbAt9hRxm';

  // These tools never submit leads. Other forms on the same page still need
  // the honeypot and reCAPTCHA. Adding a second text field to the launch
  // search would also stop Enter from taking buyers to their first match.
  function isLocalTool(form) {
    return form.id === 'commissionForm' || form.id === 'upgrade-form' || form.id === 'nlCatalogControls' ||
      form.matches('form.jte-form[method="get"]');
  }

  // ───── Honeypot injection ─────
  function injectHoneypot() {
    var forms = document.querySelectorAll('form');
    for (var i = 0; i < forms.length; i++) {
      var form = forms[i];
      if (isLocalTool(form) || form.querySelector('input[name="website_url"]')) continue;
      var wrap = document.createElement('div');
      wrap.setAttribute('aria-hidden', 'true');
      wrap.style.cssText = 'position:absolute;left:-9999px;top:-9999px;height:0;width:0;overflow:hidden';
      var lbl = document.createElement('label');
      lbl.htmlFor = 'website_url_' + i;
      lbl.textContent = 'Website (leave blank):';
      var input = document.createElement('input');
      input.type = 'text';
      input.id = 'website_url_' + i;
      input.name = 'website_url';
      input.tabIndex = -1;
      input.autocomplete = 'off';
      input.value = '';
      wrap.appendChild(lbl);
      wrap.appendChild(input);
      form.appendChild(wrap);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectHoneypot);
  } else {
    injectHoneypot();
  }

  function isPlaceholder() {
    return !SITE_KEY || SITE_KEY === 'PLACEHOLDER_SITE_KEY';
  }

  function isLeadEndpoint(url) {
    if (typeof url !== 'string') return false;
    return url.indexOf('/submit-lead') !== -1
      || url.indexOf('/.netlify/functions/submit-lead') !== -1
      || url.indexOf('/api/submit-lead') !== -1;
  }

  // ───── No-op stub while the placeholder key is in place ─────
  // Keeps the JS surface identical so form code doesn't have to branch.
  if (isPlaceholder()) {
    window.getRecaptchaToken = function () { return Promise.resolve(null); };
    return;
  }

  // ───── Real wiring ─────
  // The Google api.js bundle is ~375KB — by far the heaviest resource on the
  // site — and is only needed at form-submit time. Load it on the first
  // interaction with a lead form (focus/tap) instead of at page load; that still
  // leaves seconds of headroom before a human can finish typing, and the
  // backend fails open (review-flag, not drop) if the token isn't ready.
  var recaptchaRequested = false;
  function loadRecaptchaApi() {
    if (recaptchaRequested) return;
    recaptchaRequested = true;
    var script = document.createElement('script');
    script.src = 'https://www.google.com/recaptcha/api.js?render=' + encodeURIComponent(SITE_KEY);
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }
  function warmOnInteraction(e) {
    var form = e.target && e.target.closest && e.target.closest('form');
    if (form && !isLocalTool(form)) loadRecaptchaApi();
  }
  document.addEventListener('focusin', warmOnInteraction, { passive: true, capture: true });
  document.addEventListener('touchstart', warmOnInteraction, { passive: true, capture: true });

  function waitForGrecaptcha() {
    return new Promise(function (resolve) {
      if (window.grecaptcha && window.grecaptcha.ready) return resolve();
      var waited = 0;
      var iv = setInterval(function () {
        waited += 100;
        if (window.grecaptcha && window.grecaptcha.ready) {
          clearInterval(iv); resolve();
        } else if (waited >= 4000) {
          clearInterval(iv); resolve(); // give up gracefully — token will be null
        }
      }, 100);
    });
  }

  window.getRecaptchaToken = function (action) {
    var labelled = action || 'lead_submit';
    loadRecaptchaApi(); // last-resort load if no prior form interaction fired
    return waitForGrecaptcha().then(function () {
      if (!window.grecaptcha) return null;
      return new Promise(function (resolve) {
        try {
          window.grecaptcha.ready(function () {
            window.grecaptcha
              .execute(SITE_KEY, { action: labelled })
              .then(resolve)
              .catch(function (err) {
                console.warn('recaptcha execute failed:', err);
                resolve(null);
              });
          });
        } catch (err) {
          console.warn('recaptcha unexpected error:', err);
          resolve(null);
        }
      });
    });
  };

  // ───── Transparent fetch interceptor ─────
  // Wraps the global `fetch` so that any POST to /submit-lead picks up a fresh
  // reCAPTCHA token in its JSON body. Non-lead requests pass through unchanged.
  var originalFetch = window.fetch ? window.fetch.bind(window) : null;
  if (!originalFetch) return; // very old browser — bail out, server-side will drop submission

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();

    if (method !== 'POST' || !isLeadEndpoint(url)) {
      return originalFetch(input, init);
    }

    // Only attempt to inject if the body is a JSON string (the existing forms
    // all use `body: JSON.stringify(data)`). Leave any other body shape alone.
    var body = init && init.body;
    if (typeof body !== 'string') return originalFetch(input, init);

    var parsed;
    try { parsed = JSON.parse(body); } catch (e) { return originalFetch(input, init); }
    if (!parsed || typeof parsed !== 'object') return originalFetch(input, init);

    // All the site's form handlers pass here, including legacy ad landers.
    // A missing tracker or unavailable storage must never block an enquiry.
    if (parsed.lead_type !== 'newsletter_signup' && typeof window.jtGetEnquiryContext === 'function') {
      try {
        var target = new URL(url, location.href);
        if (target.origin === location.origin &&
            ['/api/submit-lead', '/.netlify/functions/submit-lead'].includes(target.pathname)) {
          Object.assign(parsed, window.jtGetEnquiryContext());
        }
      } catch (_) { /* optional attribution */ }
    }

    var action = parsed.lead_type ? String(parsed.lead_type).replace(/[^a-zA-Z0-9_]/g, '_') : 'lead_submit';

    return window.getRecaptchaToken(action).then(function (token) {
      if (token) {
        parsed.recaptcha_token = token;
        parsed.recaptcha_action = action;
      }
      var nextInit = {};
      if (init) for (var k in init) if (Object.prototype.hasOwnProperty.call(init, k)) nextInit[k] = init[k];
      nextInit.body = JSON.stringify(parsed);
      return originalFetch(input, nextInit);
    }).catch(function (err) {
      console.warn('recaptcha token interception failed, sending without token:', err);
      return originalFetch(input, init);
    });
  };
})();
