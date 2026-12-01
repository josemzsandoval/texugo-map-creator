import i18n from '@/i18n';

/** One attribute value for display. */
export function formatValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number') {
    return v.toLocaleString(i18n.language, { maximumFractionDigits: Number.isInteger(v) ? 0 : 4 });
  }
  if (typeof v === 'boolean') return v ? i18n.t('Yes') : i18n.t('No');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
