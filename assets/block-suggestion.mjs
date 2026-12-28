// Loaded only when live lookup is unavailable. In the sales tools a choice
// always goes through the manual HDB search. This module never fetches sales
// or submits a form.
import { blockAddress } from './block-estimate-core.mjs';

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function source(label, href) {
  const link = element('a', label);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

/**
 * @param {boolean} [askOnly]  for a lead form, which records the address only on a
 *   "yes": the card leaves the visitor's focus and scroll position alone.
 */
export function offerBlock(form, input, suggestion, select, askOnly = false) {
  // Condos and landed homes come from land records and never reach the HDB sales tools.
  const isPrivate = 'number' in suggestion;
  if (isPrivate && !askOnly) throw Error('address');
  const [block, street, saved] = isPrivate
    ? [suggestion.number, suggestion.road, suggestion.archived]
    : [suggestion.block, suggestion.street, suggestion.accessed];
  if (typeof block !== 'string' || typeof street !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(saved)) throw Error('address');
  const address = isPrivate ? { block, road: street } : blockAddress(block, street);
  if (address.error) throw Error('address');
  const date = new Intl.DateTimeFormat('en-SG', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(saved));

  if (!document.querySelector('link[data-block-suggestion]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = '/assets/block-suggestion.css';
    css.setAttribute('data-block-suggestion', '');
    document.head.append(css);
  }
  const card = document.createElement('div');
  card.className = 'jt-block-check';
  const road = address.road.toLowerCase().replace(/(^| )\w/g, s => s.toUpperCase());
  const title = element('h3', isPrivate ? address.block + ' ' + road : 'Block ' + address.block + ', ' + road);
  const message = element('p', isPrivate
    ? 'Is this your address? We couldn’t check it live, so this comes from Singapore Land Authority records saved on ' + date + '.'
    : askOnly
    ? 'Is this your block? We couldn’t check it live, so this comes from HDB records saved on ' + date + '.'
    : 'Is this your block? We couldn’t verify it live.');
  message.id = input.id + '-suggestion-note';
  title.tabIndex = -1;
  title.setAttribute('aria-describedby', message.id);
  const actions = document.createElement('div');
  const postal = input.value;
  const choices = askOnly ? [[isPrivate ? 'Yes, this is my address' : 'Yes, this is my block', true], ['No', false]] : [['Yes, see sales', true], ['Edit block or street', false]];
  for (const [label, search] of choices) {
    const button = element('button', label);
    button.type = 'button';
    button.addEventListener('click', () => {
      if (!card.isConnected) return;
      card.remove();
      if (input.value === postal) select(address, search);
      else input.focus();
    });
    actions.append(button);
  }
  const credit = element('small', isPrivate ? '' : 'Sources accessed ' + date + ' · ');
  if (isPrivate) credit.append(
    source('Singapore Land Authority via OpenAddresses', 'https://github.com/openaddresses/openaddresses/blob/master/sources/sg/countrywide.json'),
    ' (June 2026 archive) · ',
    source('OneMap licence', 'https://www.onemap.gov.sg/legal/opendatalicence.html'),
  );
  else credit.append(
    source('HDB Existing Building', 'https://data.gov.sg/datasets/d_16b157c52ed637edd6ba1232e026258d/view'), ', ',
    source('HDB Property Information', 'https://data.gov.sg/datasets/d_17f5382f26140b1fdae0ba2ef6239d2f/view'), ' and ',
    source('Singapore Land Authority via OpenAddresses', 'https://github.com/openaddresses/openaddresses/blob/master/sources/sg/countrywide.json'),
    ' (June 2026 archive). ',
    source('Singapore Open Data Licence', 'https://data.gov.sg/open-data-licence'), ' · ',
    source('OneMap licence', 'https://www.onemap.gov.sg/legal/opendatalicence.html'),
  );
  if (askOnly) {
    const sources = document.createElement('details');
    sources.append(element('summary', 'Sources'), credit);
    card.append(title, message, actions, sources);
    form.append(card);
    return card;
  }
  card.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      card.remove();
      input.focus();
    }
  });
  card.append(title, message, actions, credit);
  form.append(card);
  if (!form.closest('[hidden]')) {
    title.focus({ preventScroll: true });
    // The loading message above the card disappears when the form unlocks.
    // Leave room for the sticky header even if this card's CSS is still loading.
    requestAnimationFrame(() => {
      if (document.activeElement !== title) return;
      const header = document.querySelector('[data-jt-site-header]');
      const top = Math.max(88, (header?.offsetHeight || 0) + 16);
      window.scrollBy({ top: card.getBoundingClientRect().top - top, behavior: 'instant' });
    });
  }
  return card;
}
