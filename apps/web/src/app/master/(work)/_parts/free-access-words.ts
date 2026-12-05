import type { Schemas } from '@/lib/engine';
import { dateLabel } from '@/lib/format';

const n = (v: number) => v.toLocaleString('en-NG');

/** Who a request covers, in words. */
export function covers(r: Schemas['FreeAccessRequest']) {
  const parts = [
    r.include_waiting ? `members waiting to pay (${n(r.people.waiting_to_pay)} now)` : null,
    r.new_joiners_until ? `people who join until ${dateLabel(r.new_joiners_until)}` : null,
  ].filter(Boolean);
  return `${parts.join(' and ')}, up to ${n(r.max_people)} ${r.max_people === 1 ? 'person' : 'people'}`;
}
