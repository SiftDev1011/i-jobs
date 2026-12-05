'use server';

import { redirect } from 'next/navigation';
import { act, checked, list, text, toKobo, type Result } from '@/lib/act';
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

// ------------------------------------------------------------------ free access (staff with `communities`)

const FREE = '/master/free-access/*';
const note = (f: FormData) => text(f, 'note').slice(0, 1000);

/** After a decision, staff land on the request's own page, which says what happened. */
const landOn = (requestId: string, what: string) => redirect(`/master/free-access/${requestId}?done=${what}`);

export async function approveFreeAccess(requestId: string, _: unknown, f: FormData): Promise<Result<{ granted: number }>> {
  const r = await act(async () => {
    const out = must(await (await engine()).POST('/master/free-access/{requestId}/approve', { params: { path: { requestId } }, body: { note: note(f) || null } }));
    return { granted: out.granted_now };
  }, FREE);
  if (r.ok) landOn(requestId, `approved-${r.data?.granted ?? 0}`);
  return r;
}

export async function rejectFreeAccess(requestId: string, _: unknown, f: FormData): Promise<Result> {
  if (note(f).length < 3) return { ok: false, error: 'Say why, so the owner knows. It’s sent to them.', field: 'note' };
  const r = await act(async () => {
    must(await (await engine()).POST('/master/free-access/{requestId}/reject', { params: { path: { requestId } }, body: { note: note(f) } }));
    return undefined;
  }, FREE);
  if (r.ok) landOn(requestId, 'rejected');
  return r;
}

export async function revokeFreeAccess(requestId: string, _: unknown, f: FormData): Promise<Result<{ revoked: number }>> {
  if (note(f).length < 3) return { ok: false, error: 'Say why, so the owner knows. It’s sent to them.', field: 'note' };
  const r = await act(async () => {
    const out = must(await (await engine()).POST('/master/free-access/{requestId}/revoke', { params: { path: { requestId } }, body: { note: note(f) } }));
    return { revoked: out.revoked_now };
  }, FREE);
  if (r.ok) landOn(requestId, `revoked-${r.data?.revoked ?? 0}`);
  return r;
}

export async function revokeFreeAccessGrant(grantId: string, _: unknown, f: FormData): Promise<Result> {
  if (note(f).length < 3) return { ok: false, error: 'Say why, in a few words.', field: 'note' };
  return act(async () => {
    must(await (await engine()).POST('/master/free-access/grants/{grantId}/revoke', { params: { path: { grantId } }, body: { note: note(f) } }));
    return undefined;
  }, FREE);
}

// ------------------------------------------------------------------ jobs i-jobs posts (staff with `moderation`)

const JOB_TYPES = ['full_time', 'part_time', 'contract', 'freelance', 'internship', 'graduate', 'temporary'] as const;
const PAY_PERIODS = ['hour', 'day', 'week', 'month', 'year', 'project'] as const;
const CATEGORIES = ['engineering', 'data', 'design', 'product', 'marketing', 'sales', 'customer-support', 'writing', 'operations', 'finance', 'hr', 'education', 'health', 'legal', 'ngo', 'internships', 'other'] as const;
const JOBS = '/master/jobs/*';

/** Posts a new job (jobId null) or saves changes to one. A flagged post comes back with field `confirm_flags`. */
export async function saveStaffJob(jobId: string | null, _: unknown, f: FormData): Promise<Result> {
  const scope = text(f, 'location_scope') === 'restricted' ? 'restricted' : 'worldwide';
  const countries = list(text(f, 'allowed_countries').toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
  const type = text(f, 'employment_type');
  const category = text(f, 'category');
  const per = text(f, 'pay_period');
  const currency = text(f, 'pay_currency').toUpperCase();
  const lo = toKobo(text(f, 'pay_min'));
  const hi = toKobo(text(f, 'pay_max'));
  const how = text(f, 'apply_how') === 'email' ? 'email' : 'link';
  let url = text(f, 'apply_url');
  if (url && !/^https:\/\//i.test(url)) url = `https://${url.replace(/^http:\/\//i, '')}`;
  const email = text(f, 'apply_email').toLowerCase();
  const deadline = text(f, 'deadline');

  if (text(f, 'title').length < 3) return { ok: false, error: 'Give the job a title.', field: 'title' };
  if (text(f, 'company_name').length < 2) return { ok: false, error: 'Say which company is hiring.', field: 'company_name' };
  if (text(f, 'description').length < 100) return { ok: false, error: 'Describe the job in at least 100 characters.', field: 'description' };
  if (scope === 'restricted' && !countries.length) return { ok: false, error: 'List the countries, like NG, GH, KE.', field: 'allowed_countries' };
  if (how === 'link' && !url) return { ok: false, error: 'Add the link people apply through.', field: 'apply_url' };
  if (how === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Add the email that takes applications.', field: 'apply_email' };
  if ((lo || hi) && !/^[A-Z]{3}$/.test(currency)) return { ok: false, error: 'Choose the pay currency.', field: 'pay_currency' };

  const body = {
    title: text(f, 'title'), company_name: text(f, 'company_name'), description: text(f, 'description'), location_scope: scope,
    allowed_countries: scope === 'restricted' ? countries : [],
    employment_type: (JOB_TYPES as readonly string[]).includes(type) ? (type as (typeof JOB_TYPES)[number]) : null,
    category: (CATEGORIES as readonly string[]).includes(category) ? (category as (typeof CATEGORIES)[number]) : null,
    pay: lo || hi ? { min_minor: lo, max_minor: hi, currency, period: (PAY_PERIODS as readonly string[]).includes(per) ? (per as (typeof PAY_PERIODS)[number]) : null } : null,
    apply_url: how === 'link' ? url : null,
    apply_email: how === 'email' ? email : null,
    // End of the chosen day in Lagos.
    deadline_at: deadline ? `${deadline}T23:59:00+01:00` : null,
    skills: list(text(f, 'skills')).slice(0, 15),
    confirm_flags: checked(f, 'confirm_flags'),
  } as const;

  let id = jobId ?? '';
  const r = await act(async () => {
    const api = await engine();
    if (jobId) must(await api.PUT('/master/jobs/{jobId}', { params: { path: { jobId } }, body }));
    else id = must(await api.POST('/master/jobs', { body })).id;
    return undefined;
  }, JOBS);
  if (!r.ok) return r.error.startsWith('The scam check flagged') ? { ...r, field: 'confirm_flags' } : r;
  redirect(`/master/jobs/${id}?done=${jobId ? 'saved' : 'posted'}`);
}

export async function renewStaffJob(jobId: string): Promise<Result> {
  return act(async () => {
    must(await (await engine()).POST('/master/jobs/{jobId}/renew', { params: { path: { jobId } } }));
    return undefined;
  }, JOBS);
}

export async function takeDownStaffJob(jobId: string, _: unknown, f: FormData): Promise<Result> {
  const reason = text(f, 'reason');
  const reasons = ['closed', 'duplicate', 'scam', 'other'] as const;
  if (!(reasons as readonly string[]).includes(reason)) return { ok: false, error: 'Choose why.', field: 'reason' };
  return act(async () => {
    must(await (await engine()).POST('/admin/jobs/{jobId}/takedown', { params: { path: { jobId } }, body: { reason: reason as (typeof reasons)[number] } }));
    return undefined;
  }, JOBS);
}
