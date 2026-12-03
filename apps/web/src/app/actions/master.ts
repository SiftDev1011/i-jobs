'use server';

import { redirect } from 'next/navigation';
import { act, text, type Result } from '@/lib/act';
import { engine, must, type Schemas } from '@/lib/engine';

type Permission = Schemas['StaffPermission'];
const PERMS: Permission[] = ['communities', 'moderation', 'payouts', 'support', 'privacy', 'sources', 'codes', 'analytics'];
const permsOf = (f: FormData) => f.getAll('permission').map(String).filter((p): p is Permission => (PERMS as string[]).includes(p));

// ------------------------------------------------------------------ team (master only)

export async function inviteStaff(_: unknown, f: FormData): Promise<Result<{ email: string }>> {
  const email = text(f, 'email').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Enter their email address.', field: 'email' };
  return act(async () => {
    must(await (await engine()).POST('/master/staff/invites', { body: { email, permissions: permsOf(f) } }));
    return { email };
  }, '/master/team');
}

export async function setStaffPermissions(userId: string, _: unknown, f: FormData): Promise<Result> {
  return act(async () => {
    must(await (await engine()).PUT('/master/staff/{userId}', { params: { path: { userId } }, body: { permissions: permsOf(f) } }));
    return undefined;
  }, '/master/team');
}

export async function removeStaff(userId: string): Promise<Result> {
  return act(async () => {
    must(await (await engine()).DELETE('/master/staff/{userId}', { params: { path: { userId } } }));
    return undefined;
  }, '/master/team');
}

export async function revokeInvite(inviteId: string): Promise<Result> {
  return act(async () => {
    must(await (await engine()).DELETE('/master/staff/invites/{inviteId}', { params: { path: { inviteId } } }));
    return undefined;
  }, '/master/team');
}

/** From the invitation link: joins the team, then opens the Master Workplace. */
export async function acceptInvite(token: string): Promise<Result> {
  const r = await act(async () => {
    must(await (await engine()).POST('/master/invites/{token}/accept', { params: { path: { token } } }));
    return undefined;
  });
  if (r.ok) redirect('/master');
  return r;
}

// ------------------------------------------------------------------ settings (master only)

export async function setRegistrationCodesRequired(on: boolean): Promise<Result> {
  return act(async () => {
    must(await (await engine()).PUT('/master/settings/{key}', { params: { path: { key: 'registration_codes_required' } }, body: { value: on } }));
    return undefined;
  }, ['/master/settings', '/master/codes']);
}

// ------------------------------------------------------------------ registration codes

/** End of the chosen day in Lagos, so a code made "until 31 Dec" works all of 31 December. */
function endOfLagosDay(date: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return new Date(`${date}T23:59:59+01:00`).toISOString();
}

export async function createCodes(_: unknown, f: FormData): Promise<Result<{ codes: string[] }>> {
  const mode = text(f, 'mode') === 'one' ? 'one' : 'batch';
  const code = text(f, 'code').toUpperCase();
  const count = Number(text(f, 'count') || '1');
  const maxUses = Number(text(f, 'max_uses') || '1');
  const expires = text(f, 'expires');
  const communityId = text(f, 'community_id');
  if (mode === 'one' && !/^[A-Z0-9-]{4,40}$/.test(code)) return { ok: false, error: 'Use 4 to 40 letters, numbers and dashes.', field: 'code' };
  if (mode === 'batch' && (!Number.isInteger(count) || count < 1 || count > 500)) return { ok: false, error: 'Make between 1 and 500 codes at a time.', field: 'count' };
  if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 100000) return { ok: false, error: 'Uses must be a whole number from 1 to 100,000.', field: 'max_uses' };
  const expiresAt = expires ? endOfLagosDay(expires) : null;
  if (expires && !expiresAt) return { ok: false, error: 'Choose a date.', field: 'expires' };
  return act(async () => {
    const res = must(await (await engine()).POST('/master/codes', {
      body: {
        ...(mode === 'one' ? { code } : { count, ...(text(f, 'prefix') ? { prefix: text(f, 'prefix').replace(/[^A-Za-z0-9]/g, '').slice(0, 12) } : {}) }),
        ...(text(f, 'label') ? { label: text(f, 'label').slice(0, 120) } : {}),
        ...(communityId ? { community_id: communityId } : {}),
        max_uses: maxUses,
        ...(expiresAt ? { expires_at: expiresAt } : {}),
      },
    }));
    return { codes: res.items.map((c) => c.code) };
  }, '/master/codes');
}

export async function setCodeDisabled(codeId: string, disabled: boolean): Promise<Result> {
  return act(async () => {
    const api = await engine();
    must(disabled
      ? await api.POST('/master/codes/{codeId}/disable', { params: { path: { codeId } } })
      : await api.POST('/master/codes/{codeId}/enable', { params: { path: { codeId } } }));
    return undefined;
  }, '/master/codes');
}
