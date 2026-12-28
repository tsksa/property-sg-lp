// JoeTay.com conversion tracking helpers
// Tracks lead form submissions, call taps, WhatsApp clicks, Calendly clicks, Calendly bookings,
// and clicks on on-site CTA links (cta_click).
// Google Ads direct conversion IDs/labels can be filled in after creating conversions in Google Ads.
(function(){
  var attributionKey = 'jt_lead_attribution_v1';
  var attributionLifetime = 30 * 60 * 1000;
  var campaignKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  // Match exact assistant hosts. A Google or Bing search alone cannot tell
  // us whether a visitor saw an AI answer or a conventional result.
  var assistantHosts = [
    'chatgpt.com', 'www.chatgpt.com', 'chat.openai.com', 'gemini.google.com',
    'perplexity.ai', 'www.perplexity.ai', 'copilot.microsoft.com', 'claude.ai',
    'chat.deepseek.com', 'grok.com', 'www.grok.com'
  ];

  function consentChoice(){
    if(typeof window.jtGetAnalyticsConsent === 'function') return window.jtGetAnalyticsConsent();
    try{return localStorage.getItem('pdpa_consent');}catch(e){return null;}
  }

  function declined(){
    return window._pdpaDeclined === true || window['ga-disable-GT-KVFDZD5V'] === true ||
      window['ga-disable-G-1YQE8JN66P'] === true || consentChoice() === 'declined';
  }

  function analyticsAllowed(){
    return consentChoice() === 'accepted' && !declined();
  }

  function clearAttribution(){
    try{sessionStorage.removeItem(attributionKey);}catch(e){}
  }

  function safeCampaign(source){
    var result = {};
    campaignKeys.forEach(function(key){
      var value = source && source[key];
      // Campaign labels only: never persist arbitrary URLs, email addresses,
      // free-text form values, or an entire query string.
      if(typeof value === 'string' && /^[a-zA-Z0-9_.-]{1,120}$/.test(value)) result[key] = value;
    });
    return result;
  }

  function safePath(value){
    return typeof value === 'string' && /^\/[a-zA-Z0-9/_.-]*$/.test(value) && value.length <= 300 ? value : '/';
  }

  var params = new URLSearchParams(location.search);
  var currentCampaign = {};
  campaignKeys.forEach(function(key){currentCampaign[key] = params.get(key);});
  currentCampaign = safeCampaign(currentCampaign);

  function savedAttribution(includeSource){
    try{
      var saved = JSON.parse(sessionStorage.getItem(attributionKey));
      if(saved && Number.isFinite(saved.expiresAt) && saved.expiresAt > Date.now() &&
        saved.expiresAt <= Date.now() + attributionLifetime){
        var entry = Object.assign({landing_page:safePath(saved.landing_page)}, safeCampaign(saved));
        if(includeSource) entry.source = saved.source;
        return entry;
      }
    }catch(e){}
    clearAttribution();
    return null;
  }

  // Store a coarse source only after consent. A search referrer does not
  // prove organic traffic. Do not retain ad IDs, domains or referring URLs.
  // An external path can identify a conversation or contain a search query.
  function analyticsReferrer(){
    if(!document.referrer) return '';
    try{
      var url = new URL(document.referrer);
      if(url.protocol !== 'https:' && url.protocol !== 'http:') return '';
      return url.origin + (url.origin === window.location.origin ? url.pathname : '/');
    }catch(e){return '';}
  }

  function arrivalSource(){
    var medium = (currentCampaign.utm_medium || '').toLowerCase();
    if(params.get('gclid') || params.get('wbraid') || params.get('gbraid') || params.get('msclkid')) return 'ads';
    if(/^(cpc|ppc|paid|paid_search|paid_social|display|cpm|paidsocial)$/.test(medium)) return 'ads';
    if(medium === 'email') return 'email';
    if(medium === 'organic') return 'search';
    if(/^(social|social_media|organic_social)$/.test(medium)) return 'social';
    if((currentCampaign.utm_source || '').toLowerCase() === 'chatgpt.com' &&
      (!params.has('utm_medium') || medium === 'referral') &&
      !['utm_campaign','utm_term','utm_content'].some(function(key){return params.has(key);})) return 'ai_assistant';
    if(Object.keys(currentCampaign).length) return 'campaign';
    if(!document.referrer) return '';
    try{
      var referrer = new URL(document.referrer);
      var host = referrer.hostname;
      if(host === location.hostname || /^(www\.)?joetay\.com$/.test(host)) return '';
      if(host === 'mail.google.com') return 'email';
      if(referrer.protocol === 'https:' && assistantHosts.includes(host)) return 'ai_assistant';
      if(/^(www\.)?(google\.com(\.sg)?|bing\.com|duckduckgo\.com|search\.yahoo\.com)$/.test(host)) return 'search';
      if(/(^|\.)(facebook\.com|instagram\.com|linkedin\.com|tiktok\.com|t\.co)$/.test(host)) return 'social';
      return host ? 'referral' : '';
    }catch(e){return '';}
  }

  function captureAttribution(accepted){
    if(!accepted || declined()) return;
    // External arrivals and tagged visits start a new attribution window.
    // Untagged internal navigation preserves the original entry path.
    var source = arrivalSource();
    if(!source && savedAttribution()) return;
    try{
      sessionStorage.setItem(attributionKey, JSON.stringify(Object.assign({
        source:source, landing_page:safePath(location.pathname), expiresAt:Date.now() + attributionLifetime
      }, currentCampaign)));
    }catch(e){}
  }

  if(declined()) window['ga-disable-G-1YQE8JN66P'] = true;
  if(consentChoice() === 'accepted') captureAttribution(true);
  else clearAttribution();

  window.jtGetLeadAttribution = function(){
    if(declined()) {clearAttribution(); return {};}
    if(consentChoice() === 'accepted'){
      var saved = savedAttribution();
      if(saved) return saved;
    }
    // No persistence before acceptance; current-page tags remain available.
    return Object.assign({landing_page:safePath(location.pathname)}, currentCampaign);
  };

  // Used only for the first-party form handoff, never added to analytics.
  window.jtGetEnquiryContext = function(){
    if(!analyticsAllowed()) return {};
    var entry = savedAttribution(true);
    if(!entry) return {};
    var path = entry.landing_page;
    var page = {
      '/industrial/tradehub-21/':'tradehub', '/industrial/vertex/':'vertex',
      '/insights/selling-hdb-after-mop-singapore.html':'mop',
      '/calculator/':'mortgage'
    }[path] || pageType(path);
    return {entry_source:['ads','search','ai_assistant','email','social','referral','campaign'].includes(entry.source) ? entry.source : 'unknown', entry_group:page};
  };

  document.addEventListener('click', function(e){
    if(!e.target.closest) return;
    if(e.target.closest('#cookieDecline, #jtConsentDecline')){
      window['ga-disable-G-1YQE8JN66P'] = true;
      clearAttribution();
    }else if(e.target.closest('#cookieAccept, #jtConsentAccept')){
      captureAttribution(true);
    }
  }, true);

  // Defensive gtag wrap: drop any conversion event whose send_to still contains
  // a PLACEHOLDER_ token. The inline onclick handlers across the site use
  // labels like AW-XXX/PLACEHOLDER_WHATSAPP that Google Ads silently rejects;
  // suppressing them avoids noisy invalid requests and confusing debug logs.
  // The moment real conversion labels are pasted in, the wrap becomes a no-op.
  if (typeof window.gtag === 'function') {
    var _gtagOriginal = window.gtag;
    window.gtag = function(){
      if(arguments[0] === 'event' && !analyticsAllowed()) return;
      if (arguments[0] === 'event' && arguments[1] === 'conversion') {
        var params = arguments[2];
        if (params && typeof params.send_to === 'string' && params.send_to.indexOf('PLACEHOLDER_') !== -1) {
          return;
        }
      }
      return _gtagOriginal.apply(this, arguments);
    };
  }

  window.JT_TRACKING = window.JT_TRACKING || {
    googleAdsConversionId: '', // e.g. AW-123456789
    leadConversionLabel: '',   // e.g. AbCdEfGhIjkLmNoPqRs
    contactConversionLabel: '' // optional label for call/WhatsApp/Calendly clicks
  };

  function clean(obj){
    var out = {};
    Object.keys(obj || {}).forEach(function(k){
      var v = obj[k];
      if(v !== undefined && v !== null && v !== '') out[k] = v;
    });
    return out;
  }

  var calculatorState = {};
  var activeCalculator = null;
  var calculatorNames = ['affordability', 'bto', 'stamp-duty', 'renovation-loan', 'repayment', 'resale_cash_readiness', 'hdb_cov'];
  // Per-page, consent-gated funnel. No amounts, form values or persistent IDs.
  window.jtTrackCalculator = function(calculator, action){
    if(!analyticsAllowed() || calculatorNames.indexOf(calculator) < 0 ||
      ['start', 'result'].indexOf(action) < 0) return;
    activeCalculator = calculator;
    var state = calculatorState[calculator] || (calculatorState[calculator] = {});
    if(!state.start){
      window.jtTrackConversion('calculator_started', {calculator:calculator, action:'start', entry_point:'tool_input', funnel_version:'2'});
      state.start = true;
    }
    if(action === 'result' && !state.result){
      window.jtTrackConversion('calculator_result_generated', {calculator:calculator, action:'result', entry_point:'tool_input', funnel_version:'2'});
      state.result = true;
    }
  };

  // AUDIT.md C6: a fixed label for the kind of page an event came from, so
  // clicks and leads can be compared by template (town page, guide, lander)
  // without grouping hundreds of paths by hand. Paths are matched in order.
  var pageTypes = [
    [/^\/zh(?:\/|$)/, 'chinese'],
    [/^\/industrial(?:\/|$)/, 'industrial'],
    [/^\/hdb-prices(?:\/|$)/, 'hdb_prices'],
    [/^\/condo-prices(?:\/|$)/, 'condo_prices'],
    [/^\/new-launches(?:\/|$)/, 'new_launches'],
    [/^\/insights(?:\/|$)/, 'guide'],
    [/^\/sell\/guide(?:\/|$)/, 'seller_guide_hub'],
    [/^\/(sell-hdb|sell|rent-out)(?:\/|$)/, 'lander'],
    [/^\/(buy|rent)(?:\/|$)/, 'service_page'],
    [/^\/valuation(\.html)?$/, 'valuation'],
    [/^\/(calculator|bto-calculator|renovation-loan-calculator|stamp-duty-calculator|neighbour-prices)(?:\/|$)/, 'tool'],
    [/^\/(faq|glossary)(?:\/|$)/, 'reference'],
    [/^\/about-joe(?:\/|$)/, 'about'],
    [/^\/(index\.html)?$/, 'home']
  ];
  function pageType(path){
    for(var i = 0; i < pageTypes.length; i++) if(pageTypes[i][0].test(path)) return pageTypes[i][1];
    return 'other';
  }

  window.jtTrackConversion = function(eventName, params){
    if(!analyticsAllowed()) {
      if(declined()) clearAttribution();
      return;
    }
    var payload = clean(Object.assign({
      source_site: 'joetay.com',
      page_path: location.pathname,
      page_type: pageType(location.pathname)
    }, params || {}, {
      page_location: location.href.split(/[?#]/)[0],
      page_referrer: analyticsReferrer()
    }));

    // A category links an enquiry to the page where the visit started.
    // Keep campaign values and raw landing URLs out of event parameters.
    if(eventName === 'generate_lead' || eventName === 'contact_click' || eventName === 'cta_click'){
      var entry = window.jtGetLeadAttribution();
      payload.entry_page_type = pageType(entry.landing_page || location.pathname);
    }
    if(typeof window.gtag === 'function'){
      window.gtag('event', eventName, payload);

      var cfg = window.JT_TRACKING || {};
      var isLead = eventName === 'generate_lead';
      var isContact = eventName === 'contact_click';
      var label = isLead ? cfg.leadConversionLabel : (isContact ? cfg.contactConversionLabel : '');

      // Direct Google Ads conversion support. Leave disabled until AW ID + label are known.
      if(cfg.googleAdsConversionId && label){
        window.gtag('event', 'conversion', clean(Object.assign({}, payload, {
          send_to: cfg.googleAdsConversionId + '/' + label
        })));
      }
    }

    if(typeof window.fbq === 'function'){
      if(eventName === 'generate_lead'){
        window.fbq('track', 'Lead', clean({
          content_category: payload.lead_type || payload.intent || 'lead',
          content_name: payload.property_type || payload.contact_method || payload.lead_type || 'website_lead'
        }));
      }
      if(eventName === 'contact_click'){
        window.fbq('trackCustom', 'ContactClick', clean({
          contact_method: payload.contact_method,
          link_url: payload.link_url
        }));
      }
    }
  };

  var leadFormEvents = {
    start: 'lead_form_start',
    validation_error: 'lead_form_validation_error',
    submit_attempt: 'lead_form_submit_attempt',
    recovery: 'lead_form_recovery',
    success: 'lead_form_submit_success'
  };

  function safeFunnelLabel(value, fallback){
    return typeof value === 'string' && /^[a-z0-9_-]{1,80}$/i.test(value) ? value : fallback;
  }

  // Records fixed, low-cardinality funnel labels only. Never pass field values,
  // validation messages, contact details, or provider responses here.
  window.jtTrackLeadFormStage = function(form, stage, params){
    var eventName = leadFormEvents[stage];
    if(!form || !eventName) return;
    if(stage === 'start'){
      if(form._jtFunnelStarted) return;
      form._jtFunnelStarted = true;
    }
    params = params || {};
    var formId = safeFunnelLabel(params.form_id || form.id, 'lead_form');
    var leadType = safeFunnelLabel(params.lead_type || form.getAttribute('data-lead-type'), 'unclassified');
    var payload = {form_id:formId, lead_type:leadType};
    if(Number.isInteger(params.error_count) && params.error_count > 0 && params.error_count <= 20){
      payload.error_count = params.error_count;
    }
    if(params.failure_type){
      payload.failure_type = safeFunnelLabel(params.failure_type, 'unclassified');
    }
    window.jtTrackConversion(eventName, payload);
  };

  window.jtObserveLeadForm = function(form, options){
    if(!form || typeof form.addEventListener !== 'function' || form._jtFunnelObserved) return;
    options = options || {};
    form._jtFunnelObserved = true;
    form.setAttribute('data-lead-type', safeFunnelLabel(options.leadType, 'unclassified'));

    function trackStart(){
      window.jtTrackLeadFormStage(form, 'start');
    }
    form.addEventListener('input', trackStart, true);
    form.addEventListener('change', trackStart, true);

    // Native constraint validation may emit one invalid event per field before
    // submit fires. Collapse that burst into one useful error-count event.
    form.addEventListener('invalid', function(){
      trackStart();
      form._jtFunnelInvalidCount = (form._jtFunnelInvalidCount || 0) + 1;
      if(form._jtFunnelInvalidTimer) return;
      form._jtFunnelInvalidTimer = setTimeout(function(){
        var count = form._jtFunnelInvalidCount;
        form._jtFunnelInvalidCount = 0;
        form._jtFunnelInvalidTimer = null;
        window.jtTrackLeadFormStage(form, 'validation_error', {error_count:count});
      }, 0);
    }, true);
  };

  function isChinesePage(){
    var root = document.documentElement;
    var lang = String((root && root.getAttribute && root.getAttribute('lang')) || '').toLowerCase();
    return lang.indexOf('zh') === 0;
  }

  function usesInlineErrors(form){
    return form.hasAttribute && form.hasAttribute('data-inline-errors');
  }

  function focusFormFeedback(form, node){
    try{node.focus({preventScroll:true});}catch(e){node.focus();}
    if(usesInlineErrors(form) && node.scrollIntoView){
      node.scrollIntoView({block:'nearest', behavior:'instant'});
    }
  }

  window.jtShowFormRecovery = function(form, options){
    if(!form || typeof form.querySelector !== 'function') return null;
    options = options || {};

    var submit = options.submit || form.querySelector('button[type="submit"]');
    var banner = form.querySelector('[data-jt-form-recovery]');
    if(!banner){
      banner = document.createElement('div');
      banner.className = 'jt-form-recovery';
      banner.setAttribute('data-jt-form-recovery', '');
      banner.setAttribute('role', 'alert');
      banner.setAttribute('tabindex', '-1');
      if(submit && submit.parentNode) submit.parentNode.insertBefore(banner, submit.nextSibling);
      else form.appendChild(banner);
    }

    banner.textContent = '';
    banner.style.cssText = 'margin-top:12px;padding:11px 13px;border:1px solid rgba(185,28,28,.3);border-radius:8px;background:rgba(254,226,226,.72);color:#991b1b;font-size:.86rem;line-height:1.5;';
    var zh = isChinesePage();
    var message = zh ? '您的咨询暂时无法发送，已填写的资料仍保留在此页面。'
      : 'We could not send this enquiry just now. Your details are still here.';
    banner.appendChild(document.createTextNode((options.message || message) + ' '));

    var retry = document.createElement('span');
    retry.textContent = zh ? '请重试，或' : 'Try again, or ';
    banner.appendChild(retry);

    var link = document.createElement('a');
    var whatsappText = options.whatsappText || 'Hi Joe, I tried to send an enquiry on joetay.com but it did not go through. Can you help?';
    link.href = 'https://wa.me/6581881488?text=' + encodeURIComponent(whatsappText);
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = zh ? '通过 WhatsApp 直接联系 Joe' : 'WhatsApp Joe directly';
    link.style.cssText = 'color:#991b1b;font-weight:700;text-decoration:underline;';
    link.setAttribute('data-cta-location', options.ctaLocation || 'form_recovery');
    if(options.leadType) link.setAttribute('data-lead-type', options.leadType);
    banner.appendChild(link);
    banner.appendChild(document.createTextNode(zh ? '。' : '.'));

    focusFormFeedback(form, banner);
    return banner;
  };

  window.jtValidateLeadForm = function(form, fields){
    if(!form || !form.elements) return false;
    fields = fields || [];
    var inline = usesInlineErrors(form);
    var zh = isChinesePage();

    var submit = form.querySelector && form.querySelector('button[type="submit"]');
    var summary = form.querySelector && form.querySelector('[data-jt-validation-summary]');
    if(!summary){
      summary = document.createElement('div');
      summary.setAttribute('data-jt-validation-summary', '');
      summary.setAttribute('role', 'alert');
      summary.setAttribute('aria-live', 'assertive');
      summary.hidden = true;
      summary.style.cssText = 'margin-bottom:12px;padding:10px 12px;border:1px solid rgba(185,28,28,.3);border-radius:8px;background:rgba(254,226,226,.72);color:#991b1b;font-size:.86rem;line-height:1.45;';
      if(submit && submit.parentNode) submit.parentNode.insertBefore(summary, submit);
      else form.appendChild(summary);
    }

    var firstInvalid = null;
    var errorCount = 0;
    var messages = [];
    fields.forEach(function(spec){
      var field = form.elements[spec.name];
      if(!field || field.disabled) return;
      var baseId = (form.id || 'jt-lead-form') + '-' + spec.name.replace(/[^a-z0-9_-]/gi, '-');
      var errorId = baseId + '-error';
      var error = form.querySelector && form.querySelector('[data-jt-field-error="' + spec.name + '"]');
      if(!error){
        error = document.createElement('p');
        error.id = errorId;
        error.setAttribute('data-jt-field-error', spec.name);
        error.hidden = true;
        if(inline){
          error.style.cssText = 'margin:5px 0 0;color:#991b1b;font-size:.86rem;line-height:1.4;';
          field.addEventListener('input', function(){
            // Reading validity avoids dispatching a second invalid event while typing.
            if(error.hidden || !field.validity.valid) return;
            clearError();
            if(!form.querySelector('[aria-invalid="true"]')) summary.hidden = true;
          });
        } else {
          error.style.cssText = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;';
        }
        if(field.parentNode) field.parentNode.insertBefore(error, field.nextSibling);
      }

      function describe(invalid){
        var ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(function(id){ return id && id !== errorId; });
        if(invalid) ids.push(errorId);
        if(ids.length) field.setAttribute('aria-describedby', ids.join(' '));
        else field.removeAttribute('aria-describedby');
      }
      function clearError(){
        field.removeAttribute('aria-invalid');
        error.hidden = true;
        error.textContent = '';
        describe(false);
      }

      var valid = typeof field.checkValidity === 'function' ? field.checkValidity() : !!field.value;
      if(valid){
        clearError();
      } else {
        errorCount += 1;
        if(!firstInvalid) firstInvalid = field;
        field.setAttribute('aria-invalid', 'true');
        describe(true);
        error.textContent = spec.message || field.validationMessage || 'Please check this field.';
        messages.push(error.textContent);
        error.hidden = false;
      }
    });

    if(!errorCount){
      summary.hidden = true;
      summary.textContent = '';
      return true;
    }

    var summaryLead = errorCount === 1
      ? 'Please correct the highlighted field.'
      : 'Please correct the ' + errorCount + ' highlighted fields.';
    if(zh) summaryLead = '请更正标出的资料。';
    summary.textContent = inline
      ? (zh ? summaryLead : 'Please check the highlighted details above.')
      : summaryLead + ' ' + messages.join(' ');
    summary.hidden = false;
    focusFormFeedback(form, firstInvalid);
    return false;
  };

  // Browsers accept "tan@gmail" (no ".com") as a valid type="email" value,
  // but the lead endpoint rejects it. Mark that typo invalid on every email field so
  // checkValidity(), jtValidateLeadForm and native form validation all catch
  // it before sending. Keep in sync with isValidEmailFormat in the lead function.
  var EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function emailFormatMessage(){
    return isChinesePage()
      ? '请输入完整的电子邮件地址，例如 name@gmail.com。'
      : 'Please enter your full email address, e.g. name@gmail.com.';
  }

  function checkEmailFormat(field){
    if(!field || field.type !== 'email' || typeof field.setCustomValidity !== 'function') return;
    var value = String(field.value || '').trim();
    field.setCustomValidity(value && !EMAIL_FORMAT.test(value) ? emailFormatMessage() : '');
  }
  window.jtCheckEmailFormat = checkEmailFormat;

  ['input', 'change', 'focusout'].forEach(function(type){
    document.addEventListener(type, function(event){ checkEmailFormat(event.target); }, true);
  });
  document.addEventListener('submit', function(event){
    var fields = event.target && event.target.querySelectorAll ? event.target.querySelectorAll('input[type="email"]') : [];
    for(var i = 0; i < fields.length; i++) checkEmailFormat(fields[i]);
  }, true);

  window.jtWaitForSpamFloor = function(form, startedAt, floorMs, retry){
    floorMs = Number(floorMs) || 3000;
    var remaining = floorMs - (Date.now() - startedAt);
    if(remaining <= 0) return true;
    if(form._jtSpamFloorTimer) return false;

    var submit = form.querySelector && form.querySelector('button[type="submit"]');
    var status = form.querySelector && form.querySelector('[data-jt-form-wait]');
    if(!status){
      status = document.createElement('p');
      status.setAttribute('data-jt-form-wait', '');
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      status.style.cssText = 'margin:8px 0;color:#475569;font-size:.82rem;line-height:1.4;';
      if(submit && submit.parentNode) submit.parentNode.insertBefore(status, submit);
      else form.appendChild(status);
    }
    status.hidden = false;
    status.textContent = isChinesePage() ? '正在处理您的咨询…' : 'Securing your enquiry…';

    var original = submit ? submit.innerHTML : '';
    if(submit){
      submit.disabled = true;
      submit.textContent = isChinesePage() ? '请稍候…' : 'Please wait…';
    }
    form._jtSpamFloorTimer = setTimeout(function(){
      form._jtSpamFloorTimer = null;
      status.hidden = true;
      status.textContent = '';
      if(submit){
        submit.disabled = false;
        submit.innerHTML = original;
      }
      retry();
    }, remaining);
    return false;
  };

  function classifyLink(a){
    var href = a.getAttribute('href') || '';
    if(/^tel:/i.test(href)) return 'phone_call';
    if(/wa\.me|whatsapp/i.test(href)) return 'whatsapp';
    if(/calendly\.com/i.test(href)) return 'calendly';
    if(/^mailto:/i.test(href)) return 'email';
    return '';
  }

  function analyticsSafeLinkUrl(a, method){
    var href = a.href || '';
    // Prefilled WhatsApp and email messages can contain visitor-entered or
    // calculated details. Keep those query strings out of analytics.
    return method === 'whatsapp' || method === 'email'
      ? href.replace(/[?#].*$/, '')
      : href;
  }

  // On-site next-step CTAs (valuation, calculator, booking) never reach
  // contact_click, so record them separately with fixed labels. Root-relative
  // links only; the query string and hash are dropped from the path.
  function trackInternalCta(a){
    var ctaLocation = a.getAttribute('data-cta-location');
    var href = a.getAttribute('href') || '';
    if(!ctaLocation || !/^\/(?!\/)/.test(href)) return;
    window.jtTrackConversion('cta_click', {
      cta_location: safeFunnelLabel(ctaLocation, 'unclassified'),
      lead_type: safeFunnelLabel(a.getAttribute('data-lead-type'), 'unclassified'),
      link_path: safePath(href.replace(/[?#].*$/, '')),
      link_text: (a.textContent || a.getAttribute('aria-label') || '').trim().slice(0,120)
    });
  }

  document.addEventListener('click', function(e){
    var a = e.target.closest && e.target.closest('a[href]');
    if(!a) return;
    var calculator = a.getAttribute('data-calculator');
    var entryPoint = a.getAttribute('data-entry-point');
    if(calculator && entryPoint){
      window.jtTrackConversion('calculator_entry_click', {
        calculator: safeFunnelLabel(calculator, 'unclassified'),
        action: 'open',
        entry_point: safeFunnelLabel(entryPoint, 'unclassified')
      });
    }
    var method = classifyLink(a);
    if(!method){
      trackInternalCta(a);
      return;
    }
    var contactCalculator = a.getAttribute('data-contact-calculator');
    contactCalculator = contactCalculator === null ? activeCalculator :
      (calculatorNames.indexOf(contactCalculator) !== -1 ? contactCalculator : null);
    window.jtTrackConversion('contact_click', {
      calculator: contactCalculator || undefined,
      funnel_version: contactCalculator ? '2' : undefined,
      contact_method: method,
      link_url: analyticsSafeLinkUrl(a, method),
      link_text: (a.textContent || a.getAttribute('aria-label') || '').trim().slice(0,120),
      cta_location: a.getAttribute('data-cta-location') || '',
      lead_type: a.getAttribute('data-lead-type') || ''
    });
  }, true);

  window.addEventListener('message', function(e){
    // Only trust messages from the real Calendly origin — any other iframe
    // (Matterport, YouTube, embedded ads) or injected script could otherwise
    // post a fake calendly.event_scheduled and inflate the Lead conversion count.
    if(e.origin !== 'https://calendly.com') return;
    var data = e.data || {};
    if(data.event === 'calendly.event_scheduled'){
      window.jtTrackConversion('generate_lead', {
        method: 'calendly',
        lead_type: 'calendly_booking'
      });
    }
  });
})();
