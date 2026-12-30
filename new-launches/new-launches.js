(function(){
  'use strict';

  // Use the same token rules for the static generator's filterProjects and
  // the browser. Never let D1 match D10 or EC match a word like "sector".
  function searchTokens(query){
    return String(query || '').toLowerCase()
      .replace(/[^\p{L}0-9]+/gu, ' ')
      .replace(/\b(?:d|district)\s*0?([1-9]\d?)\b/g, 'd$1')
      .replace(/\b(?:executive|exec)\s+condo(?:minium)?s?\b/g, 'ec')
      .replace(/\bcondominiums?\b/g, 'condo')
      .replace(/\b([12])h(?=\b|20\d\d\b)/g, 'h$1')
      .replace(/\b([1-4])q(?=\b|20\d\d\b)/g, 'q$1')
      .replace(/\b(q[1-4]|h[12]) *(20\d\d)\b/g, '$2$1')
      .replace(/\b(20\d\d) +(q[1-4]|h[12])\b/g, '$1$2')
      .replace(/\b(?:(20\d\d) +)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?: +(20\d\d))?\b/g, function(raw,before,month,after){
        // A standalone "March" must not turn into a prefix match on "Marina".
        if((!before && !after) || (before && after)) return raw;
        return (before || after) + month.slice(0,3);
      })
      .trim().split(/\s+/).filter(Boolean);
  }

  function matchesWord(words, term){
    if(/^(?:d?\d+|ecs?|condos?)$/.test(term)) return words.includes(term);
    return words.some(function(word){ return word.startsWith(term); });
  }

  // A number alone or with filters such as "17 EC" means a district.
  // When the query names a project, developer or street, keep its numbers
  // literal. A full name word like "Land" beats a prefix of "landed".
  function matchesSearch(fields, terms){
    var names = fields.names.split(' ');
    var filters = fields.filters.split(' ');
    var hasName = terms.some(function(term){
      if(/^d\d+$/.test(term)) return true;
      if(/^\d+$/.test(term) || filters.includes(term)) return false;
      return names.includes(term) || !matchesWord(filters, term);
    });
    return terms.every(function(term){
      if(!hasName && /^(?:0?[1-9]|1\d|2[0-8])$/.test(term)) return filters.includes('d' + Number(term));
      return matchesWord(names, term) || matchesWord(filters, term);
    });
  }

  function searchDestination(terms, balance, timeline){
    if(balance && (terms.includes('balance') || terms.includes('availability'))){
      var label = balance.startsWith('availability-') ? 'Check release details' : 'See the sales breakdown';
      return { section:balance, label:label };
    }
    if(timeline && terms.some(function(term){ return /^(dates?|preview|booking)$/.test(term); })){
      return { section:timeline, label:'See the launch timeline' };
    }
    return { section:'', label:'View project details' };
  }

  if(typeof document === 'undefined'){
    if(typeof module !== 'undefined') module.exports = { searchTokens, matchesSearch, searchDestination };
    return;
  }

  // Progress bar + sticky nav + back-to-top scroll behaviour
  var progress = document.querySelector('.nl-progress');
  var topbar = document.querySelector('.nl-topbar');
  var toTop = document.querySelector('.nl-to-top');

  function onScroll(){
    var h = document.documentElement;
    var scrolled = h.scrollTop;
    var height = h.scrollHeight - h.clientHeight;
    var pct = height > 0 ? (scrolled / height) * 100 : 0;
    if(progress) progress.style.width = pct + '%';
    if(topbar){
      if(scrolled > 60) topbar.classList.add('scrolled');
      else topbar.classList.remove('scrolled');
    }
    if(toTop){
      if(scrolled > 480) toTop.classList.add('visible');
      else toTop.classList.remove('visible');
    }
  }

  window.addEventListener('scroll', onScroll, {passive:true});
  onScroll();

  if(toTop){
    toTop.addEventListener('click', function(){
      window.scrollTo({top:0, behavior:'smooth'});
    });
  }

  // WebKit can place the next field under the fixed contact bar on Tab.
  var contactBar = document.querySelector('.nl-mobile-cta');
  var projectForm = document.querySelector('form#projectForm');
  if(contactBar && projectForm){
    projectForm.addEventListener('focusin', function(event){
      var field = event.target;
      requestAnimationFrame(function(){
        if(document.activeElement !== field || !contactBar.offsetHeight) return;
        var box = field.getBoundingClientRect();
        var top = contactBar.getBoundingClientRect().top;
        if(box.height && box.height < top && box.bottom > top && box.top < window.innerHeight){
          window.scrollBy({top:Math.ceil(box.bottom - top + 8), behavior:'instant'});
        }
      });
    });
  }

  // Scroll reveal
  if('IntersectionObserver' in window){
    // Keep the rightmost sales figures readable, including on a direct link.
    var comparison = document.querySelector('.nl-sales');
    if(comparison){
      var salesObserver = new IntersectionObserver(function(entries){
        document.body.classList.toggle('nl-sales-clear', !entries[entries.length - 1].isIntersecting);
      });
      salesObserver.observe(comparison);
    }
    // Keep the floating back-to-top button off links in both sections on phones.
    function keepLinksClear(selector, flag){
      var section = document.querySelector(selector);
      if(!section || !toTop) return;
      var observer = new IntersectionObserver(function(entries){
        document.body.classList.toggle(flag, entries[entries.length - 1].isIntersecting);
      });
      observer.observe(section);
    }
    keepLinksClear('.project-related', 'nl-related-visible');
    keepLinksClear('.project-gallery-wrap', 'nl-gallery-visible');
    // On smaller screens the floating buttons can cover the form controls.
    var enquiryCard = document.querySelector('.project-form-card');
    if(enquiryCard && (toTop || document.querySelector('.nl-wa-float'))){
      var enquiryObserver = new IntersectionObserver(function(entries){
        document.body.classList.toggle('nl-enquiry-visible', entries[entries.length - 1].isIntersecting);
      });
      enquiryObserver.observe(enquiryCard);
    }

    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(entry){
        if(entry.isIntersecting){
          entry.target.classList.add('in');
          io.unobserve(entry.target);
        }
      });
    }, {threshold:0.12, rootMargin:'0px 0px -40px 0px'});

    document.querySelectorAll('.reveal, .reveal-stagger').forEach(function(el){
      io.observe(el);
    });
  } else {
    document.querySelectorAll('.reveal, .reveal-stagger').forEach(function(el){
      el.classList.add('in');
    });
  }

  // Search, filters and sorting for the generated catalog. The full catalog is
  // present in the HTML first, so it remains crawlable and useful without JS.
  var catalogForm = document.getElementById('nlCatalogControls');
  var catalog = document.getElementById('catalog');
  var cards = catalog ? Array.prototype.slice.call(catalog.querySelectorAll('[data-catalog-item]')) : [];
  var filterStatus = document.getElementById('nlFilterStatus');
  if(catalogForm && cards.length){
    var search = document.getElementById('nlCatalogSearch');
    var statusFilter = document.getElementById('nlStatusFilter');
    var regionFilter = document.getElementById('nlRegionFilter');
    var typeFilter = document.getElementById('nlTypeFilter');
    var tenureFilter = document.getElementById('nlTenureFilter');
    var sortControl = document.getElementById('nlSort');
    var resultCount = document.getElementById('nlResultCount');
    var resultUnit = document.getElementById('nlResultUnit');
    var emptyState = document.getElementById('nlEmptyState');
    var emptyReset = document.getElementById('nlEmptyReset');
    var activeFilters = document.getElementById('nlActiveFilters');
    var previousSort = 'default';

    function compareText(a, b){
      return a.getAttribute('data-name').localeCompare(b.getAttribute('data-name'));
    }

    function compareCards(a, b){
      var mode = sortControl.value;
      if(mode === 'name') return compareText(a, b);
      if(mode === 'newest'){
        var aDate = a.getAttribute('data-launch-order') || a.getAttribute('data-launch-date');
        var bDate = b.getAttribute('data-launch-order') || b.getAttribute('data-launch-date');
        if(aDate && bDate) return bDate.localeCompare(aDate) || compareText(a, b);
        if(aDate) return -1;
        if(bDate) return 1;
        return compareText(a, b);
      }
      if(mode === 'price'){
        var aPrice = a.getAttribute('data-price');
        var bPrice = b.getAttribute('data-price');
        if(aPrice && bPrice) return Number(aPrice) - Number(bPrice) || defaultOrder(a, b);
        if(aPrice) return -1;
        if(bPrice) return 1;
      }
      return defaultOrder(a, b);
    }

    function defaultOrder(a, b){
      return Number(a.getAttribute('data-default-order')) - Number(b.getAttribute('data-default-order'));
    }

    // A named question can open the relevant section. A plain project
    // search, including after Reset or browser Back, opens the full page.
    function setCardDestination(card, terms){
      var next = searchDestination(terms, card.getAttribute('data-balance'), card.getAttribute('data-timeline'));
      var link = card.querySelector('a.nl-card');
      if(!link || link.hash.slice(1) === next.section) return;
      link.setAttribute('href', link.getAttribute('href').split('#')[0] + (next.section ? '#' + next.section : ''));
      var label = link.querySelector('.nl-card-link');
      if(label) label.firstChild.textContent = next.label + ' ';
    }

    function applyCatalogControls(announce){
      var terms = searchTokens(search.value);
      var shown = 0;
      if(previousSort !== sortControl.value){
        cards.sort(compareCards).forEach(function(card){ catalog.appendChild(card); });
        previousSort = sortControl.value;
      }
      cards.forEach(function(card){
        var visible =
          matchesSearch({
            names: card.getAttribute('data-search'),
            filters: card.getAttribute('data-search-filters') || '',
          }, terms) &&
          (!statusFilter.value || card.getAttribute('data-status') === statusFilter.value) &&
          (!regionFilter.value || card.getAttribute('data-region') === regionFilter.value) &&
          (!typeFilter.value || card.getAttribute('data-property-type') === typeFilter.value) &&
          (!tenureFilter.value || card.getAttribute('data-tenure') === tenureFilter.value);
        card.hidden = !visible;
        if(visible){
          setCardDestination(card, terms);
          shown++;
        }
      });
      resultCount.textContent = shown;
      if(resultUnit) resultUnit.textContent = shown === 1 ? 'project' : 'projects';
      if(activeFilters){
        var selectedCount = [statusFilter, regionFilter, typeFilter, tenureFilter].filter(function(control){ return !!control.value; }).length;
        activeFilters.textContent = selectedCount ? '(' + selectedCount + ')' : '';
        if(sortControl.value !== 'default') activeFilters.textContent += ' · sorted';
      }
      emptyState.hidden = shown !== 0;
      catalog.hidden = shown === 0;
      if(announce && filterStatus){
        filterStatus.textContent = shown === 0
          ? 'No projects match the current search and filters.'
          : 'Showing ' + shown + ' project' + (shown === 1 ? '' : 's') + '.';
      }
    }

    search.addEventListener('input', function(){ applyCatalogControls(true); });
    catalogForm.addEventListener('change', function(event){
      if(event.target !== search) applyCatalogControls(true);
    });
    catalogForm.addEventListener('submit', function(event){
      event.preventDefault();
      applyCatalogControls(true);
      var target = catalog.hidden ? emptyState : catalog.querySelector('li:not([hidden]) a');
      if(target){
        target.focus({ preventScroll:true });
        // Firefox may scroll the search input back into view as the Enter
        // key finishes. Position the result once the browser has settled.
        window.requestAnimationFrame(function(){
          if(document.activeElement === target) target.scrollIntoView({ block:'start' });
        });
      }
    });
    catalogForm.addEventListener('reset', function(){
      window.setTimeout(function(){
        applyCatalogControls(true);
        search.focus();
      }, 0);
    });
    if(emptyReset){
      emptyReset.addEventListener('click', function(){
        catalogForm.reset();
      });
    }
    // Restored inputs can differ from their original HTML on back navigation.
    window.addEventListener('pageshow', function(){ applyCatalogControls(false); });
    applyCatalogControls(false);
    catalogForm.hidden = false;
    var fallback = document.getElementById('nlSearchFallback');
    if(fallback) fallback.hidden = true;
  }

  // Keep ordinary section links native for deep links, Back, keyboard focus
  // and the reduced-motion rule in CSS. Only form requests need interception.
  document.querySelectorAll('a[href="#projectForm"]').forEach(function(a){
    a.addEventListener('click', function(e){
      // Explicit requests are handled by the delegated listener below.
      if(!a.hasAttribute('data-lead') && document.getElementById('projectForm')){
        interceptLead(e, isVvipAnchor(a) ? 'vvip' : 'interest');
      }
    });
  });

  // Print factsheet
  window.printFactSheet = function(){ window.print(); };

  // ═══════════════════════════════════════════════════════════════════════
  // Lead capture routing: all VVIP / E-Brochure / Register-Interest CTAs
  // must land in a form. On detail pages that already have an inline
  // #projectForm, we scroll to it and surface the intent. On pages without
  // one (e.g. the index), we inject a modal form.
  // ═══════════════════════════════════════════════════════════════════════

  var INTENT_COPY = {
    vvip: {
      eyebrow: 'VVIP Preview',
      title: 'Register for VVIP preview pricing.',
      sub: 'Fill in the details below. I\'ll reply via WhatsApp within 10 minutes with current unit availability, indicative pricing, and the full developer e-brochure.',
      btn: 'Register my interest',
      formNote: 'VVIP preview — early-bird pricing before public launch',
      success: "I'll WhatsApp you within 10 minutes with VVIP preview pricing and unit availability."
    },
    ebrochure: {
      eyebrow: 'E-Brochure',
      title: 'Get the full developer e-brochure.',
      sub: 'Leave your contact details and I\'ll send the full e-brochure (floor plans, site plan, facility deck, and latest price list) via WhatsApp within 10 minutes.',
      btn: 'Send me the e-brochure',
      formNote: 'Full e-brochure — floor plans, price list, site plan',
      success: "I'll WhatsApp you the full e-brochure and latest price list within 10 minutes."
    },
    interest: {
      eyebrow: 'Register interest',
      title: 'Let me know you\'re interested.',
      sub: 'Leave your contact details and I\'ll get back via WhatsApp within 10 minutes with pricing, unit availability, and my honest read on whether this project fits your goals.',
      btn: 'Register my interest',
      formNote: 'General interest — pricing, units, honest take',
      success: "I'll WhatsApp you within 10 minutes with pricing, availability, and my honest take."
    }
  };

  // Detect the current project from the inline form script's PROJECT_NAME
  // fallback, otherwise leave blank for index-style pages.
  function getPageProject(){
    if(window.NL_PROJECT) return window.NL_PROJECT;
    // Fallback: infer from breadcrumb last span
    var crumb = document.querySelector('.nl-breadcrumb span:last-child');
    if(crumb && crumb.textContent && crumb.textContent.trim() !== 'New Launches'){
      return crumb.textContent.trim();
    }
    return '';
  }

  // Build the lead-capture modal once per page load.
  var modal, modalForm, modalEyebrow, modalTitle, modalSub, modalSubmit, modalProject, modalIntent, modalNote, modalSuccessTpl;
  // Time-on-form anti-spam: captured when the modal opens, sent on submit.
  // The Netlify Function drops submissions where this is < 3000ms.
  var modalOpenedAt = 0;
  // The document-level keydown handler is attached once at first buildModal()
  // and re-used across any subsequent rebuilds (e.g. tearing down after a
  // success state). The handler references `modal` via closure on the
  // module-scoped binding, so it always sees the current modal instance.
  var modalKeydownAttached = false;
  function buildModal(){
    if(modal) return;
    modal = document.createElement('div');
    modal.className = 'nl-modal';
    modal.setAttribute('role','dialog');
    modal.setAttribute('aria-modal','true');
    modal.setAttribute('aria-labelledby','nlModalTitle');
    modal.hidden = true;
    modal.innerHTML = ''
      + '<div class="nl-modal-overlay" data-close></div>'
      + '<div class="nl-modal-card">'
      +   '<button type="button" class="nl-modal-close" aria-label="Close" data-close><span aria-hidden="true">&times;</span></button>'
      +   '<div class="nl-modal-eyebrow" id="nlModalEyebrow"></div>'
      +   '<h3 id="nlModalTitle"></h3>'
      +   '<p class="nl-modal-sub" id="nlModalSub"></p>'
      +   '<form class="pf" id="nlModalForm" novalidate>'
      +     '<div class="pf-row">'
      +       '<input type="text" name="name" placeholder="Your name" autocomplete="name" required aria-label="Your name">'
      +       '<input type="tel" name="phone" placeholder="e.g. 9123 4567" autocomplete="tel" required pattern="^(\\+65[\\s\\-]?)?[689]\\d{3}[\\s\\-]?\\d{4}$" title="Singapore mobile (8 digits, starts with 6, 8, or 9)" aria-label="Phone number">'
      +     '</div>'
      +     '<div class="pf-row">'
      +       '<input type="email" name="email" placeholder="Email address" autocomplete="email" required aria-label="Email address">'
      +     '</div>'
      +     '<div class="pf-row" id="nlModalProjectRow" hidden>'
      +       '<select name="project_select" required aria-label="Which project?">'
      +         '<option value="" disabled selected>Which project?</option>'
      +         '<option>Newport Residences</option>'
      +         '<option>Tengah Garden Residences</option>'
      +         '<option>Vela Bay</option>'
      +         '<option>Faber Residence</option>'
      +         '<option>Zyon Grand</option>'
      +         '<option>River Modern</option>'
      +         '<option>Narra Residences</option>'
      +         '<option>The Serra Residences</option>'
      +         '<option>Dunearn House</option>'
      +         '<option>Former Thomson View</option>'
      +         '<option>Vela Bay / Bayshore</option>'
      +         '<option>Still exploring — any recommendation</option>'
      +       '</select>'
      +     '</div>'
      +     '<div class="pf-row">'
      +       '<select name="interest" required aria-label="Bedroom preference">'
      +         '<option value="" disabled selected>Bedroom preference</option>'
      +         '<option>1 BR</option>'
      +         '<option>2 BR</option>'
      +         '<option>3 BR</option>'
      +         '<option>4 BR +</option>'
      +         '<option>Just exploring</option>'
      +       '</select>'
      +     '</div>'
      +     '<input type="hidden" name="project" id="nlModalProject">'
      +     '<input type="hidden" name="request_type" id="nlModalIntent">'
      +     '<div class="pf-hp"><label>Leave blank<input type="text" name="company_website" tabindex="-1" autocomplete="off"></label></div>'
      +     '<button type="submit" id="nlModalSubmit">Register my interest</button>'
      +     '<p class="pf-micro" id="nlModalNote">Free · No obligation · Reply within 10 minutes</p>'
      +   '</form>'
      + '</div>';
    document.body.appendChild(modal);
    modalForm = modal.querySelector('#nlModalForm');
    modalEyebrow = modal.querySelector('#nlModalEyebrow');
    modalTitle = modal.querySelector('#nlModalTitle');
    modalSub = modal.querySelector('#nlModalSub');
    modalSubmit = modal.querySelector('#nlModalSubmit');
    modalProject = modal.querySelector('#nlModalProject');
    modalIntent = modal.querySelector('#nlModalIntent');
    modalNote = modal.querySelector('#nlModalNote');

    modal.addEventListener('click', function(e){
      // Use closest so clicks on the inner aria-hidden span inside the close
      // button still resolve to the button's data-close attribute.
      if(e.target.closest('[data-close]')) closeModal();
    });
    if(!modalKeydownAttached){
      document.addEventListener('keydown', function(e){
        if(!modal || modal.hidden) return;
        if(e.key === 'Escape') { closeModal(); return; }
        // Focus trap: cycle Tab/Shift+Tab within the modal so screen-reader
        // and keyboard users can't tab into the page behind the dialog.
        if(e.key !== 'Tab') return;
        var focusable = modal.querySelectorAll(
          'button:not([disabled]),[href],input:not([type=hidden]):not([disabled]),' +
          'select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
        );
        if(!focusable.length) return;
        var first = focusable[0], last = focusable[focusable.length-1];
        if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
        else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
      });
      modalKeydownAttached = true;
    }
    modalForm.addEventListener('submit', function(e){
      e.preventDefault();
      submitModal();
    });
  }

  function openModal(intent, project){
    // If a previous submission replaced .nl-modal-card with the success
    // state, the cached modalForm reference points at a detached node.
    // Tear down and rebuild so the next open starts on a fresh form.
    if(modal && (!modalForm || !modal.contains(modalForm))){
      modal.remove();
      modal = modalForm = modalEyebrow = modalTitle = modalSub = null;
      modalSubmit = modalProject = modalIntent = modalNote = null;
    }
    buildModal();
    var copy = INTENT_COPY[intent] || INTENT_COPY.interest;
    modalEyebrow.textContent = copy.eyebrow;
    modalTitle.textContent = project ? (copy.title.replace(/\.$/, '') + ' — ' + project + '.') : copy.title;
    modalSub.textContent = copy.sub;
    modalSubmit.textContent = copy.btn;
    modalNote.textContent = copy.formNote;
    modalProject.value = project || '';
    modalIntent.value = intent;
    // Show project-select only when we don't already know the project
    modal.querySelector('#nlModalProjectRow').hidden = !!project;
    modalForm.project_select.disabled = !!project;
    // Remember what to focus on close (typically the trigger button).
    modal._returnFocusEl = document.activeElement;
    modalOpenedAt = Date.now();
    modal.hidden = false;
    document.body.classList.add('nl-modal-open');
    // Focus first input
    setTimeout(function(){ var f = modal.querySelector('input[name="name"]'); if(f) f.focus(); }, 50);
  }

  function closeModal(){
    if(!modal) return;
    modal.hidden = true;
    document.body.classList.remove('nl-modal-open');
    // Restore focus to whatever opened the modal so keyboard users don't
    // get dumped to the top of the page.
    try {
      if(modal._returnFocusEl && typeof modal._returnFocusEl.focus === 'function') {
        modal._returnFocusEl.focus();
      }
    } catch(_) { /* element may have unmounted; ignore */ }
    modal._returnFocusEl = null;
  }

  function submitModal(){
    if(modalForm.company_website.value) return;
    if(typeof window.jtValidateLeadForm === 'function' && !window.jtValidateLeadForm(modalForm, [
      {name:'name',message:'Please enter your name.'},
      {name:'phone',message:'Enter an 8-digit Singapore phone number starting with 6, 8, or 9.'},
      {name:'email',message:'Enter a valid email address.'},
      {name:'project_select',message:'Select a project.'},
      {name:'interest',message:'Select your bedroom preference.'}
    ])) return;
    if(typeof window.jtValidateLeadForm !== 'function' && !modalForm.reportValidity()) return;
    // Must be >= submit-lead.js's time-on-form floor (currently 3000ms) — see
    // tests/homepage-lead-timing.test.mjs. Without this, a fast/autofilled submit is
    // shown success while the server silently drops it as spam.
    if(modalOpenedAt && typeof window.jtWaitForSpamFloor === 'function' && !window.jtWaitForSpamFloor(modalForm,modalOpenedAt,3000,submitModal)) return;
    if(modalOpenedAt && typeof window.jtWaitForSpamFloor !== 'function' && Date.now() - modalOpenedAt < 3000){
      setTimeout(submitModal,3000-(Date.now()-modalOpenedAt));
      return;
    }
    var original = modalSubmit.textContent;
    modalSubmit.disabled = true;
    modalSubmit.textContent = 'Submitting...';

    // UTM capture
    var params = new URLSearchParams(location.search);
    var UTM_KEYS = ['utm_source','utm_medium','utm_campaign','utm_term','utm_content'];
    var utm = {};
    UTM_KEYS.forEach(function(k){ utm[k] = params.get(k) || ''; });

    var projectVal = modalProject.value || (modalForm.project_select ? modalForm.project_select.value : '') || '';
    var data = {
      lead_type: 'new_launch_registration',
      request_type: modalIntent.value,
      project: projectVal,
      full_name: modalForm.name.value.trim(),
      mobile_number: modalForm.phone.value.trim(),
      email: modalForm.email.value.trim(),
      interest: modalForm.interest.value,
      source_site: 'joetay.com',
      landing_page: location.pathname,
      submitted_at: new Date().toISOString(),
      time_on_form_ms: modalOpenedAt ? Date.now() - modalOpenedAt : null
    };
    Object.keys(utm).forEach(function(k){ data[k] = utm[k]; });

    // Without a token submit-lead flags the lead review-required and notifies Joe over
    // the free-form WhatsApp path, which fails outside a 24-hour session window.
    var tokenPromise = window.getRecaptchaToken
      ? window.getRecaptchaToken('new_launch_registration')
      : Promise.resolve('');

    tokenPromise.then(function(token){
      data.recaptcha_token = token;
      return fetch('/.netlify/functions/submit-lead', {
        method: 'POST',
        headers: {'Accept':'application/json','Content-Type':'application/json'},
        body: JSON.stringify(data)
      });
    }).then(function(res){
      return res.json().catch(function(){ return {ok: res.ok}; });
    }).then(function(result){
      if(!result.ok) throw new Error('submit failed');
      var copy = INTENT_COPY[modalIntent.value] || INTENT_COPY.interest;
      modal.querySelector('.nl-modal-card').innerHTML = ''
        + '<button type="button" class="nl-modal-close" aria-label="Close" data-close><span aria-hidden="true">&times;</span></button>'
        + '<div class="pf-success" role="status" aria-live="polite">'
        +   '<div class="pf-success-icon" aria-hidden="true">✓</div>'
        +   '<h4>You\'re registered.</h4>'
        +   '<p>' + copy.success + '</p>'
        + '</div>';
      // Move focus to the close button so keyboard users have something
      // to act on (the submit button they were focused on is gone).
      // role=status above triggers screen-reader announcement of the
      // heading + body without stealing focus.
      var newClose = modal.querySelector('.nl-modal-close');
      if(newClose) newClose.focus();
      if(typeof gtag === 'function') gtag('event','generate_lead',{
        method: 'website_modal',
        lead_type: 'new_launch_registration',
        request_type: modalIntent.value,
        source_site: 'joetay.com',
        landing_page: location.pathname,
        project: projectVal
      });
      if(typeof fbq === 'function') fbq('track','Lead',{
        content_category: 'new_launch',
        content_name: projectVal || 'general'
      });
    }).catch(function(){
      modalSubmit.disabled = false;
      modalSubmit.textContent = original;
      if(typeof window.jtShowFormRecovery === 'function') window.jtShowFormRecovery(modalForm, {
        submit: modalSubmit,
        leadType: 'new_launch_registration',
        ctaLocation: 'new_launch_modal_recovery',
        whatsappText: 'Hi Joe, I tried to enquire about ' + (projectVal || 'a new launch') + ' on joetay.com but the form did not go through. Can you help?'
      });
    });
  }

  // Route all VVIP / E-Brochure / Interest CTAs through a form.
  // Keep the form label, submitted request type and keyboard destination
  // together. General enquiries also reset a previous brochure selection.
  function showProjectForm(form, intent){
    var first = form.querySelector('input[name="name"]:enabled');
    var target = first || form.querySelector('.pf-success h3, .pf-direct:not([hidden]) a[href]');
    if(!target) return false;
    var submit = form.querySelector('button[type="submit"]');
    if(first && submit && !submit.disabled){
      form.dataset.requestType = intent;
      var hidden = form.querySelector('input[name="request_type"]');
      if(!hidden){
        hidden = document.createElement('input');
        hidden.type = 'hidden';
        hidden.name = 'request_type';
        form.appendChild(hidden);
      }
      hidden.value = intent;

      var tag = form.querySelector('.pf-intent');
      if(tag) tag.remove();
      if(submit.dataset.enquiryText) submit.textContent = submit.dataset.enquiryText;
      if(intent !== 'interest'){
        tag = document.createElement('div');
        tag.className = 'pf-intent';
        var label = document.createElement('span');
        label.setAttribute('role', 'status');
        tag.appendChild(label);
        var change = document.createElement('button');
        change.type = 'button';
        change.textContent = 'Remove';
        change.setAttribute('aria-label', 'Remove ' + INTENT_COPY[intent].eyebrow + ' request');
        change.addEventListener('click', function(){
          if(!submit.disabled) showProjectForm(form, 'interest');
        });
        tag.appendChild(change);
        form.insertBefore(tag, form.firstChild);
        label.textContent = INTENT_COPY[intent].eyebrow + ' request';
        if(intent === 'ebrochure'){
          submit.dataset.enquiryText = submit.textContent;
          submit.textContent = 'Request e-brochure →';
        }
      }
    }
    // A timer can steal focus back after the visitor has already moved on.
    var card = form.closest('.project-form-card') || form;
    var header = document.querySelector('.jt-sh');
    var inset = header ? header.offsetHeight : 0;
    var top = card.getBoundingClientRect().top - inset - 12;
    // Show the heading when it fits, but keep the name field and submit
    // button within reach on a short phone, above the fixed enquiry bar.
    var bar = document.querySelector('.nl-mobile-cta');
    var bottom = window.innerHeight - (bar ? bar.offsetHeight : 0) - 12;
    if(first && submit) top = Math.max(top, submit.getBoundingClientRect().bottom - bottom);
    var anchor = form.querySelector('.pf-intent') || target;
    top = Math.min(top, anchor.getBoundingClientRect().top - inset - 12);
    top = Math.max(top, target.getBoundingClientRect().bottom - Math.min(bottom, inset + 280));
    window.scrollTo({top:top + window.pageYOffset, behavior:'instant'});
    target.focus({preventScroll:true});
    return true;
  }

  function interceptLead(e, intent){
    if(!Object.prototype.hasOwnProperty.call(INTENT_COPY, intent)) return;
    var form = document.getElementById('projectForm');
    if(form){
      if(showProjectForm(form, intent)) e.preventDefault();
      return;
    }
    e.preventDefault();
    openModal(intent, getPageProject());
  }

  // A brochure opens the form only once it can accept an enquiry. Keep the
  // original prefilled WhatsApp link when the form script fails or after
  // confirmation. Tracking should see the destination the buyer actually uses.
  function enableBrochureForm(link, form){
    if(!form.querySelector('input[name="name"]:enabled') || !('MutationObserver' in window)) return;
    var direct = link.getAttribute('href');
    link.setAttribute('href', window.location.pathname + '#projectForm');
    link.removeAttribute('target');
    link.setAttribute('data-lead', 'ebrochure');
    link.setAttribute('data-cta-location', 'brochure_request');
    link.setAttribute('data-lead-type', 'new_launch_registration');
    var observer = new MutationObserver(function(){
      if(!form.querySelector('.pf-success')) return;
      observer.disconnect();
      link.setAttribute('href', direct);
      link.setAttribute('target', '_blank');
      link.removeAttribute('data-lead');
      link.removeAttribute('data-cta-location');
      link.removeAttribute('data-lead-type');
    });
    observer.observe(form, {childList:true});
  }

  // Explicit data-lead bindings
  document.addEventListener('click', function(e){
    var el = e.target.closest('[data-lead]');
    if(!el) return;
    var intent = el.getAttribute('data-lead');
    interceptLead(e, intent);
  });

  // Preview and registration anchors on older pages without an inline form.
  function isVvipAnchor(a){
    var href = (a.getAttribute('href') || '').toLowerCase();
    var text = (a.textContent || '').toLowerCase();
    if(href !== '#projectform' && href !== '#register') return false;
    return text.indexOf('vvip') !== -1 || text.indexOf('vip preview') !== -1 || text.indexOf('register') !== -1;
  }
  document.querySelectorAll('a[href]').forEach(function(a){
    if(a.hasAttribute('data-lead')) return;
    if(a.getAttribute('data-cta') === 'brochure-request'){
      var form = document.getElementById('projectForm');
      if(!form){
        a.addEventListener('click', function(e){ interceptLead(e, 'ebrochure'); });
      } else {
        document.addEventListener('DOMContentLoaded', function(){ enableBrochureForm(a, form); });
      }
    } else if(isVvipAnchor(a)){
      // Only route VVIP intent through modal when there's no inline form.
      // If an inline form exists, default smooth-scroll behaviour is fine.
      if(!document.getElementById('projectForm')){
        a.addEventListener('click', function(e){ interceptLead(e, 'vvip'); });
      }
    }
  });
})();
