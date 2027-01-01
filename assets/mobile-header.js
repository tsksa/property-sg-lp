(() => {
  const HEADER_SELECTOR = 'header[data-jt-site-header]';
  const MOBILE_QUERY = window.matchMedia('(max-width: 1024px)');
  const MENU_LINKS = [
    ['/valuation.html', 'Valuation'],
    ['/neighbour-prices/', 'Sold Prices'],
    ['/new-launches/', 'New Launches'],
    ['/calculator/', 'Calculator'],
    ['/stamp-duty-calculator/', 'Stamp Duty'],
    ['/about-joe/', 'About Joe'],
    ['/insights/', 'Insights'],
  ];

  function buildMenu(id) {
    const menu = document.createElement('nav');
    menu.id = id;
    menu.className = 'jt-mh-panel';
    menu.setAttribute('aria-label', 'Mobile');
    menu.hidden = true;
    for (const [href, label] of MENU_LINKS) {
      const link = document.createElement('a');
      link.href = href;
      link.textContent = label;
      menu.append(link);
    }
    return menu;
  }

  function buildToggle(id) {
    const toggle = document.createElement('button');
    toggle.className = 'jt-mh-toggle';
    toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Open menu');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', id);
    toggle.innerHTML = '<span></span><span></span><span></span>';
    return toggle;
  }

  function enhanceHeader(header, index) {
    if (header.dataset.jtMobileHeaderReady === 'true') return;
    const primary = header.querySelector('nav[aria-label="Primary"]');
    const inner = primary?.parentElement;
    const logo = inner?.querySelector('a[href="/"]');
    if (!primary || !inner || !logo) return;

    const links = [...primary.querySelectorAll('a[href]')];
    const cta = links.find((link) => /cta/.test(link.className)) || links.at(-1);
    if (!cta) return;

    header.dataset.jtMobileHeaderReady = 'true';
    header.classList.add('jt-mh-header');
    inner.classList.add('jt-mh-header-inner');
    primary.classList.add('jt-mh-source-nav');
    cta.classList.add('jt-mh-context-cta');
    logo.classList.add('jt-mh-logo');
    logo.innerHTML = '<span class="jt-mh-logo-name">Joe Tay</span><span class="jt-mh-logo-brand">PropertySG</span>';

    const menuId = `jtMobileMenu${index + 1}`;
    const toggle = buildToggle(menuId);
    const menu = buildMenu(menuId);
    inner.insertBefore(toggle, primary);
    document.body.append(menu);

    const focusable = () => [toggle, ...menu.querySelectorAll('a[href]'), cta].filter((item) => item.offsetParent !== null);
    const setMenuTop = () => menu.style.setProperty('--jt-mh-top', `${Math.max(0, header.getBoundingClientRect().bottom)}px`);
    const setOpen = (requestedOpen, restoreFocus = false) => {
      const open = Boolean(requestedOpen && MOBILE_QUERY.matches);
      menu.hidden = !open;
      menu.classList.toggle('jt-mh-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      document.body.classList.toggle('jt-mobile-nav-open', open);
      if (open) {
        setMenuTop();
        menu.querySelector('a[href]')?.focus();
      } else if (restoreFocus) {
        toggle.focus();
      }
    };

    toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true', true));
    menu.addEventListener('click', (event) => {
      if (event.target.closest('a[href]')) setOpen(false);
    });
    cta.addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', (event) => {
      if (toggle.getAttribute('aria-expanded') !== 'true') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false, true);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      const first = items[0];
      const last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    MOBILE_QUERY.addEventListener('change', (event) => {
      if (!event.matches) setOpen(false);
    });
    window.addEventListener('resize', () => {
      if (toggle.getAttribute('aria-expanded') === 'true') setMenuTop();
    }, { passive: true });
  }

  document.querySelectorAll(HEADER_SELECTOR).forEach(enhanceHeader);

  // Chromium can restore the scroll position with the linked table closed.
  // Remember the reader's choice in this history entry, including a manual close.
  function rememberTownRanks() {
    const { pathname, hash } = window.location;
    if (!pathname.startsWith('/hdb-prices/')) return;
    const panel = document.querySelector('details.town-comparison, details.recent-prices');
    if (!panel) return;
    let open;
    try {
      open = window.history.state?.townRanksOpen;
    } catch { /* Keep fragment navigation available in restricted browsers. */ }
    if (typeof open === 'boolean') panel.open = open;
    else if (hash && panel.contains(document.getElementById(hash.slice(1)))) panel.open = true;

    panel.addEventListener('toggle', () => {
      try {
        const history = window.history;
        history.replaceState({ ...history.state, townRanksOpen: panel.open }, '');
      } catch { /* History changes may be restricted. */ }
    });
  }
  rememberTownRanks();

  // Font changes can move a linked heading out of view after
  // the browser positions it. Leave history, reader input and pages with
  // their own initial link handling alone.
  function settleSharedLink() {
    const fragment = window.location.hash;
    if (!fragment || !document.fonts || window.navigator?.userActivation?.hasBeenActive) return;
    if (window.performance?.getEntriesByType?.('navigation')[0]?.type !== 'navigate') return;
    if (document.querySelector('script[data-jt-answer-link], script[data-jt-loan-link], script[data-home-section-link]')) return;
    const header = document.querySelector(HEADER_SELECTOR);
    // The owner question sections use a static header.
    if (!header && !['#seller-questions', '#rental-questions'].includes(fragment)) return;
    const guard = new AbortController();
    const stop = () => guard.abort();
    for (const event of ['pointerdown', 'touchstart', 'wheel', 'keydown', 'pagehide', 'hashchange']) {
      window.addEventListener(event, stop, { once: true, passive: true, signal: guard.signal });
    }
    window.addEventListener('load', async () => {
      await document.fonts.ready;
      requestAnimationFrame(() => {
        if (guard.signal.aborted) return;
        stop();
        if (window.location.hash !== fragment) return;
        // Town pages handle their own [data-est] sections in estate-lead.js.
        const target = document.querySelector(
          'h2:target, h3:target, .ptbl tr:target, .price-rank:target, .article-body .callout:target, #for-sale:not([data-est]):target, ' +
          'main a[id^="town-"]:target, #by-street a[id^="street-"]:target, #lowest-prices:target, ' +
          '.rank-period:target, .rank-period span:target, .quarterly-figures a:target, ' +
          '#medians:target, #check-price:target, #mrt-sources:target, #lrt-sources:target, ' +
          'section#by-street:target, section#by-block:target, #by-block summary:target, ' +
          '#valuation-deadlines:target, #valuation-checklist:target, #client-stories:target, .lp-section:target, ' +
          '#dutyInputs:target, #dutyResults:target, #dutyInputs #price:target, #dutyInputs #marketValue:target, ' +
          '#btoInputs:target, #btoResults:target, #bookingCash:target, #renoFields:target, #foreign-buyer:target, ' +
          '#town-ranges:target, .town-range:target, #hdb-financing:target, #hdb-towns:target, #condo-districts:target, ' +
          '#mrt-prices:target, #lrt-prices:target, #mrt-budget:target, ' +
          '#bto-assumptions:target, form#projectForm:target'
        );
        if (!target || !target.getClientRects().length) return;
        const { top, height } = target.getBoundingClientRect();
        const labelTop = target.labels?.[0]?.getBoundingClientRect().top ?? top;
        const bar = document.querySelector('.jt-bb:not([hidden])');
        const bottom = window.innerHeight - (bar?.offsetHeight || 0);
        const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
        // Keep room for the lease and ranking controls below a shared period.
        const rankingShifted = top > headerBottom + 64 && target.closest('.rank-period');
        if (Math.min(top, labelTop) < headerBottom - 1 || top + Math.min(height, 44) >= bottom || rankingShifted) {
          target.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
      });
    }, { once: true, signal: guard.signal });
  }
  settleSharedLink();

  // A delayed cookie notice or a phone rotation can cover an already
  // focused control. Never move focus or interpret a scroll as a choice.
  function keepFocusClearOfNotice() {
    if (!window.ResizeObserver) return;
    const notice = document.querySelector('#jtConsentBanner, #cookieBanner');
    const copy = notice?.querySelector('p');
    if (!copy) return;

    function revealFocus() {
      const current = document.activeElement;
      if (!current || !notice.matches('body > .show') || notice.contains(current)) return;
      if (!current.matches(':focus-visible, input, select, textarea')) return;
      if (document.body.classList.contains('jt-mobile-nav-open')) return;
      const field = current.getBoundingClientRect();
      const box = notice.getBoundingClientRect();
      if (field.top >= box.bottom || field.bottom <= box.top || field.left >= box.right || field.right <= box.left) return;
      if (field.height && field.height < box.top) {
        window.scrollBy({ top: Math.ceil(field.bottom - box.top + 8), behavior: 'instant' });
      }
    }

    const observer = new window.ResizeObserver(() => {
      if (copy.scrollHeight > copy.clientHeight + 1) copy.tabIndex = 0;
      else copy.removeAttribute('tabindex');
      const height = notice.offsetHeight;
      if (height) document.documentElement.style.setProperty('--jt-notice-height', height + 'px');
      else document.documentElement.style.removeProperty('--jt-notice-height');
      revealFocus();
    });
    observer.observe(notice);
    observer.observe(copy);
    document.addEventListener('focusin', () => {
      if (notice.classList.contains('show')) requestAnimationFrame(revealFocus);
    });
  }
  keepFocusClearOfNotice();

  // Project links can point past the first 20 rows. Leave native fragment
  // navigation alone when the browser has already revealed the disclosure.
  if (document.querySelector('details.more .ptbl')) {
    const revealProject = () => {
      const hash = window.location.hash;
      if (!hash.startsWith('#p-')) return;
      const row = document.getElementById(hash.slice(1));
      const more = row?.closest('.ptbl')?.closest('details.more');
      if (!more || more.open) return;
      more.open = true;
      row.scrollIntoView({ block: 'start' });
    };
    revealProject();
    window.addEventListener('hashchange', revealProject);
  }

  // Bottom WhatsApp / Call bar on phones (audit U2). The header pill is at the
  // top of the screen, the hardest place to reach one-handed, and there was no
  // call option without opening the menu. Shown after the first scroll, hidden
  // while a form field has focus (the keyboard would push it over the field)
  // and while the menu is open. Pages that already carry their own bottom bar
  // (homepage, new-launch pages, ad landers) are left alone.
  const CONTACT_BAR_PATHS = [
    '/hdb-prices/',
    '/condo-prices/',
    '/neighbour-prices/',
    '/insights/',
    '/faq/',
    '/sell/guide/',
    '/glossary/',
    '/calculator/',
    '/stamp-duty-calculator/',
    '/bto-calculator/',
    '/renovation-loan-calculator/',
    '/about-joe/',
  ];
  const CONTACT_BAR_TEL = 'tel:+6581881488';
  const TEXT_FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]),textarea,select';

  function initContactBar() {
    const path = window.location.pathname;
    if (!CONTACT_BAR_PATHS.some((prefix) => path === prefix.slice(0, -1) || path.startsWith(prefix))) return;
    if (document.querySelector('.mobile-bar,.nl-mobile-cta,.lp-wa-float')) return;
    const headerCta = document.querySelector(`${HEADER_SELECTOR} a.jt-sh-cta`);
    if (!headerCta) return;

    const phoneQuery = window.matchMedia('(max-width: 768px)');
    const bar = document.createElement('div');
    bar.className = 'jt-bb';
    bar.setAttribute('role', 'navigation');
    bar.setAttribute('aria-label', 'Quick contact');
    bar.hidden = true;

    const whatsapp = document.createElement('a');
    whatsapp.className = 'jt-bb-wa';
    whatsapp.href = headerCta.href;
    whatsapp.textContent = 'WhatsApp Joe';
    whatsapp.setAttribute('data-cta-location', 'mobile_bottom_bar');

    const call = document.createElement('a');
    call.className = 'jt-bb-call';
    call.href = CONTACT_BAR_TEL;
    call.textContent = 'Call Joe';
    call.setAttribute('data-cta-location', 'mobile_bottom_bar');

    bar.append(whatsapp, call);
    document.body.append(bar);

    // Some calculators also need to keep the amounts above their actions clear.
    // Several actions can be visible together, or swap when a buyer changes tools.
    const actions = document.querySelectorAll('.calc-cta, .repayment-action-grid, .calc-copy, .cov-ask, [data-jt-result-actions]');
    if (actions.length && 'IntersectionObserver' in window) {
      const inView = new Set();
      const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) inView.add(entry.target);
          else inView.delete(entry.target);
        });
        document.body.classList.toggle('jt-result-actions-visible', inView.size > 0);
      });
      actions.forEach(action => observer.observe(action));
    }

    let scrolled = false;
    let fieldFocused = false;
    let fieldTap = null;
    const update = () => {
      const on = phoneQuery.matches && scrolled && !fieldFocused && !fieldTap;
      bar.hidden = !on;
      document.body.classList.toggle('jt-bb-on', on);
    };
    const onScroll = () => {
      if (window.scrollY < 80) return;
      scrolled = true;
      window.removeEventListener('scroll', onScroll);
      update();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    // A tap on a label can blur a field before or after pointerup. Hold
    // the bar back until the browser has chosen the target for the click.
    const finishTap = () => {
      if (!fieldTap) return;
      window.clearTimeout(fieldTap.timer);
      fieldTap = null;
      window.requestAnimationFrame(update);
    };
    window.addEventListener('pointerdown', (event) => {
      if (!phoneQuery.matches || !event.isPrimary || event.button !== 0) return;
      if (!fieldFocused && !fieldTap) return;
      if (fieldTap) window.clearTimeout(fieldTap.timer);
      fieldTap = {id: event.pointerId, timer: null};
    }, true);
    window.addEventListener('pointerup', (event) => {
      if (!fieldTap || fieldTap.id !== event.pointerId) return;
      // A release on a disabled control may never dispatch a click.
      fieldTap.timer = window.setTimeout(finishTap, 500);
    }, true);
    window.addEventListener('click', finishTap, true);
    window.addEventListener('pointercancel', (event) => {
      if (fieldTap && fieldTap.id === event.pointerId) finishTap();
    }, true);
    window.addEventListener('dragend', finishTap, true);
    window.addEventListener('blur', finishTap);
    document.addEventListener('focusin', (event) => {
      fieldFocused = Boolean(event.target.matches && event.target.matches(TEXT_FIELD));
      update();
    });
    document.addEventListener('focusout', () => {
      fieldFocused = false;
      update();
    });
    phoneQuery.addEventListener('change', update);
    onScroll();
  }

  initContactBar();
})();
