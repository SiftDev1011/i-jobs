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
