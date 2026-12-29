// Convert a Singapore dollar amount exactly, including cents and common shorthand.
export function priceCents(value) {
  const match = value.trim().match(/^(?:S?\$|SGD)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([km]?)$/i);
  if (!match) return null;
  const [, whole, fraction = '', suffix] = match;
  const places = { '': 2, k: 5, m: 8 }[suffix.toLowerCase()];
  if (fraction.length > places) return null;
  const cents = Number(whole.replaceAll(',', '') + fraction.padEnd(places, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

// Calculator amounts can be zero. A blank or invalid entry must stay distinct.
export function dollarCents(value) {
  const raw = value.trim().replace(/^\.(?=\d)/, '0.');
  return /^(?:S?\$|SGD)?\s*0+(?:\.0{1,2})?$/i.test(raw) ? 0 : priceCents(raw);
}
