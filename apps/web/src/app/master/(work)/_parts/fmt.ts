/** Number and date words for the Master Workplace (server and browser). */
/** Chart colours: i-jobs indigo, then teal and orange from the logo (checked for colour-blind separation). */
export const SERIES = ['#4546C6', '#00A888', '#F47230'] as const;

export type Format = 'count' | 'naira' | 'tokens';
export type Series = { name: string; data: number[]; color?: string };

const nf = (o: Intl.NumberFormatOptions = {}) => new Intl.NumberFormat('en-NG', o);
/** Values arrive in kobo for money. */
export function fmt(v: number, format: Format, compact = false): string {
  if (format === 'naira') {
    const n = v / 100;
    return `₦${nf(compact && Math.abs(n) >= 10_000 ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 0 }).format(n)}`;
  }
  if (format === 'tokens' || compact) return nf(Math.abs(v) >= 10_000 ? { notation: 'compact', maximumFractionDigits: 1 } : {}).format(v);
  return nf().format(v);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "2026-12-01" → "1 Dec". */
export const shortDate = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
export const longDate = (d: string, unit: 'day' | 'week') => {
  const day = new Date(`${d}T12:00:00Z`).getUTCDay();
  return unit === 'week' ? `Week of ${shortDate(d)}` : `${DAYS[day]} ${shortDate(d)} ${d.slice(0, 4)}`;
};

