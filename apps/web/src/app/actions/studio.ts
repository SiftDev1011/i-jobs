'use server';

import { act, checked, list, text, type Result } from '@/lib/act';
import { engine, must, type Schemas } from '@/lib/engine';

/** Every Owner Studio page, and the community spaces that show the result. */
const PATHS = ['/studio/*', '/community/*'];
const path = (id: string) => ({ params: { path: { communityId: id } } });

// ------------------------------------------------------------------ look and feel

export async function saveBrand(id: string, _: unknown, f: FormData): Promise<Result> {
  const accent = text(f, 'accent_color').toLowerCase();
  if (accent && !/^#[0-9a-f]{6}$/.test(accent)) return { ok: false, error: 'Use a colour like #0E7C66.', field: 'accent_color' };
  return act(async () => {
    const api = await engine();
    must(await api.PATCH('/owner/communities/{communityId}/brand', {
      ...path(id),
      body: { tagline: text(f, 'tagline') || null, accent_color: accent || null, welcome_message: text(f, 'welcome_message') || null },
    }));
    if (f.has('description')) must(await api.PATCH('/owner/communities/{communityId}', { ...path(id), body: { description: text(f, 'description') } }));
    return undefined;
  }, PATHS);
}

export async function imageUploadLink(id: string, file: { kind: 'logo' | 'cover'; type: string; size: number }): Promise<Result<{ upload_id: string; upload_url: string }>> {
  const types = ['image/png', 'image/jpeg', 'image/webp'] as const;
  const type = types.find((t) => t === file.type);
  if (!type) return { ok: false, error: 'Use a PNG, JPEG or WebP picture.' };
  return act(async () => {
    const r = must(await (await engine()).POST('/owner/communities/{communityId}/media/uploads', { ...path(id), body: { kind: file.kind, content_type: type, size_bytes: file.size } }));
    return { upload_id: r.upload_id, upload_url: r.upload_url };
  });
}

export async function applyUploadedImage(id: string, uploadId: string): Promise<Result<{ url: string }>> {
  return act(async () => {
    const r = must(await (await engine()).POST('/owner/communities/{communityId}/media', { ...path(id), body: { upload_id: uploadId } }));
    return { url: r.url };
  }, PATHS);
}

export async function removeImage(id: string, kind: 'logo' | 'cover'): Promise<Result> {
  return act(async () => {
    must(await (await engine()).PATCH('/owner/communities/{communityId}/brand', { ...path(id), body: kind === 'logo' ? { remove_logo: true } : { remove_cover: true } }));
    return undefined;
  }, PATHS);
}

// ------------------------------------------------------------------ the job feed

type Focus = Schemas['FeedFocus'];

export async function saveFocus(id: string, _: unknown, f: FormData): Promise<Result> {
  const words = (k: string) => list(text(f, k)).map((w) => w.slice(0, 40)).filter((w) => w.length >= 2);
  const codes = [...f.getAll('country').map(String), ...list(text(f, 'other_countries'))].map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
  const body: Focus = {
    categories: f.getAll('category').map(String) as Focus['categories'],
    employment_types: f.getAll('employment_type').map(String) as Focus['employment_types'],
    keywords: words('keywords').slice(0, 15),
    exclude_keywords: words('exclude_keywords').slice(0, 15),
    countries: [...new Set(codes)].slice(0, 10),
  };
  return act(async () => {
    must(await (await engine()).PUT('/owner/communities/{communityId}/feed', { ...path(id), body }));
    return undefined;
  }, PATHS);
}

export async function pinJob(id: string, jobId: string, _: unknown, f: FormData): Promise<Result> {
  return act(async () => {
    must(await (await engine()).POST('/owner/communities/{communityId}/picks', { ...path(id), body: { job_id: jobId, kind: 'pinned', note: text(f, 'note').slice(0, 280) || null } }));
    return undefined;
  }, PATHS);
}

export async function hideJob(id: string, jobId: string): Promise<Result> {
  return act(async () => {
    must(await (await engine()).POST('/owner/communities/{communityId}/picks', { ...path(id), body: { job_id: jobId, kind: 'hidden' } }));
    return undefined;
  }, PATHS);
}

export async function unpickJob(id: string, jobId: string): Promise<Result> {
  return act(async () => {
    must(await (await engine()).DELETE('/owner/communities/{communityId}/picks/{jobId}', { params: { path: { communityId: id, jobId } } }));
    return undefined;
  }, PATHS);
}

// ------------------------------------------------------------------ updates

export async function postUpdate(id: string, _: unknown, f: FormData): Promise<Result> {
  const title = text(f, 'title');
  const body = text(f, 'body');
  if (title.length < 3) return { ok: false, error: 'Give it a title (3 characters or more).', field: 'title' };
  if (!body) return { ok: false, error: 'Write what you want to tell members.', field: 'body' };
  return act(async () => {
    must(await (await engine()).POST('/owner/communities/{communityId}/announcements', { ...path(id), body: { title: title.slice(0, 120), body: body.slice(0, 4000), pinned: checked(f, 'pinned') } }));
    return undefined;
  }, PATHS);
}

export async function editUpdate(id: string, updateId: string, _: unknown, f: FormData): Promise<Result> {
  const title = text(f, 'title');
  const body = text(f, 'body');
  if (title.length < 3) return { ok: false, error: 'Give it a title (3 characters or more).', field: 'title' };
  if (!body) return { ok: false, error: 'The update can’t be empty.', field: 'body' };
  return act(async () => {
    must(await (await engine()).PATCH('/owner/communities/{communityId}/announcements/{announcementId}', { params: { path: { communityId: id, announcementId: updateId } }, body: { title: title.slice(0, 120), body: body.slice(0, 4000) } }));
    return undefined;
  }, PATHS);
}

export async function pinUpdate(id: string, updateId: string, pinned: boolean): Promise<Result> {
  return act(async () => {
    must(await (await engine()).PATCH('/owner/communities/{communityId}/announcements/{announcementId}', { params: { path: { communityId: id, announcementId: updateId } }, body: { pinned } }));
    return undefined;
  }, PATHS);
}

export async function deleteUpdate(id: string, updateId: string): Promise<Result> {
  return act(async () => {
    must(await (await engine()).DELETE('/owner/communities/{communityId}/announcements/{announcementId}', { params: { path: { communityId: id, announcementId: updateId } } }));
    return undefined;
  }, PATHS);
}

// ------------------------------------------------------------------ free access (i-jobs staff decide)

export async function requestFreeAccess(id: string, _: unknown, f: FormData): Promise<Result> {
  const days = Number(text(f, 'days'));
  const max = Number(text(f, 'max_people'));
  const reason = text(f, 'reason');
  const date = text(f, 'new_joiners_until');
  const includeWaiting = checked(f, 'include_waiting');
  if (!Number.isInteger(days) || days < 1 || days > 90) return { ok: false, error: 'Choose between 1 and 90 free days.', field: 'days' };
  if (!Number.isInteger(max) || max < 1 || max > 5000) return { ok: false, error: 'Say how many people at most, from 1 to 5,000.', field: 'max_people' };
  if (!includeWaiting && !date) return { ok: false, error: 'Choose members waiting to pay, people who join until a date, or both.', field: 'include_waiting' };
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Pick a date for new joiners.', field: 'new_joiners_until' };
  if (reason.length < 3) return { ok: false, error: 'Tell i-jobs why, in a sentence.', field: 'reason' };
  return act(async () => {
    must(await (await engine()).POST('/owner/communities/{communityId}/free-access', {
      ...path(id),
      // New joiners are covered to the end of the chosen day, Lagos time.
      body: { days, max_people: max, include_waiting: includeWaiting, new_joiners_until: date ? `${date}T23:59:00+01:00` : null, reason: reason.slice(0, 1000) },
    }));
    return undefined;
  }, PATHS);
}

export async function cancelFreeAccess(id: string, requestId: string): Promise<Result> {
  return act(async () => {
    must(await (await engine()).DELETE('/owner/communities/{communityId}/free-access/{requestId}', { params: { path: { communityId: id, requestId } } }));
    return undefined;
  }, PATHS);
}
