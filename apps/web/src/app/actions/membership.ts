'use server';

import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { engine, EngineError, must } from '@/lib/engine';

export type JoinState = { error?: string } | null;

/** Join a community with an invite code or link slug, or redeem a prepaid access code. */
export async function joinCommunity(_prev: JoinState, form: FormData): Promise<JoinState> {
  const code = String(form.get('code') ?? '').trim();
  const via = form.get('via') === 'invite_link' ? 'invite_link' : 'invite_code';
  const registration = String(form.get('registration_code') ?? '').trim().toUpperCase().slice(0, 40);
  let membershipId: string;
  try {
    const api = await engine();
    const m = must(await api.POST('/join', { body: { code, via, ...(registration ? { registration_code: registration } : {}) } }));
    membershipId = m.id;
  } catch (e) {
    if (e instanceof EngineError) {
      if (e.status === 401) redirect(`/sign-in?next=${encodeURIComponent(`/join/${code}`)}`);
      if (e.code === 'already_member') redirect('/app');
      if (e.code === 'code_used') return { error: 'This code has already been used. Ask your community owner for another.' };
      if (e.code.startsWith('registration_code')) return { error: e.message };
      if (e.status === 404) return { error: 'This invite is no longer active. Check it with your community owner.' };
      return { error: e.message };
    }
    return { error: 'We couldn’t reach i-jobs. Try again in a minute.' };
  }
  redirect(`/app?joined=${membershipId}`);
}

/** Pay a membership: Paga's checkout page takes over from here. */
export async function startCheckout(form: FormData): Promise<void> {
  const id = String(form.get('membership') ?? '');
  const api = await engine();
  const r = await api.POST('/memberships/{membershipId}/checkout', {
    params: { path: { membershipId: id }, header: { 'Idempotency-Key': randomUUID() } },
  });
  const code = (r.error as { code?: string } | undefined)?.code;
  // Payments switched off since the page loaded: back to the page, which now says so.
  if (code === 'payments_off') redirect(`/app/membership/${id}`);
  // Paga (or anything else) said no: back to the page with a message, never an error screen.
  if (r.error || !r.data?.checkout_url) redirect(`/app/membership/${id}?pay=${code === 'payment_provider_error' ? 'provider' : 'failed'}`);
  redirect(r.data.checkout_url);
}
