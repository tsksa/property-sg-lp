// One row per town plus an explicitly labelled Singapore summary. Raw prices
// and counts stay numeric so readers can sort them in spreadsheet software.
import { MIN_TYPE_SALES } from './estate-sections.mjs';
import { changeNumber } from './value-card.mjs';

export const HUB_CSV = 'hdb-resale-prices-by-town.csv';

export function townPricesCsv({ indexRows, singapore, window12, flatTypes, sourceUrl, licence }) {
  const columns = ['area', 'level', 'from_month', 'through_month', 'registered_sales',
    'median_price_sgd', 'median_psf_sgd', 'similar_flats_psf_change_pct'];
  const typeKeys = flatTypes.map(ft => ft.toLowerCase().replaceAll(' ', '_'));
  for (const key of typeKeys) columns.push(key + '_median_sgd', key + '_sales');
  columns.push('hdb_source', 'licence');

  function record(row, national) {
    const change = changeNumber(row.yoy);
    const values = [national ? 'Singapore' : row.town, national ? 'country' : 'town',
      window12[11], window12[0], row.n, Math.round(row.med), Math.round(row.psf), change];
    for (const type of flatTypes) {
      const sample = row.types[type];
      const count = row.typeCounts[type];
      if (!Number.isInteger(count) || count < 0 || count > row.n ||
          (sample && sample.n !== count) || (count >= MIN_TYPE_SALES && !sample)) {
        throw new Error(`Inconsistent ${type} sales for ${national ? 'Singapore' : row.town}`);
      }
      values.push(count >= MIN_TYPE_SALES ? Math.round(sample.med) : '', count);
    }
    return [...values, sourceUrl, licence].map(csvField).join(',');
  }

  if (window12.length !== 12 || indexRows.reduce((n, row) => n + row.n, 0) !== singapore.n) {
    throw new Error('HDB table has an incomplete period or inconsistent sales totals');
  }
  for (const type of flatTypes) {
    if (indexRows.reduce((sum, row) => sum + row.typeCounts[type], 0) !== singapore.typeCounts[type]) {
      throw new Error(`Town counts do not add up to Singapore sales for ${type}`);
    }
  }
  return [columns.join(','), ...indexRows.map(row => record(row, false)), record(singapore, true), ''].join('\n');
}

export function csvField(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string' || (/^[\s=+@-]/.test(value) && !/^-\d+\.\d$/.test(value))) {
    throw new Error('Invalid field in the HDB town comparison');
  }
  return /[,"\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}
