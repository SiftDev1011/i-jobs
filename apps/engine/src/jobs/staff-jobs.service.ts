import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { decodeCursor, page } from '../common/cursor';
import { hmacHex, randomToken } from '../common/crypto';
import { Problem } from '../common/problem';
import { assertPublicHttpsUrl } from '../common/safe-url';
import { Db } from '../db/db.service';
import type { EmploymentType, PayPeriod } from '../db/schema';
import { categorise, Category, dedupeKey, seniority } from '../ingest/normalise';
import { SCAM_REVIEW, screen } from '../ingest/scam';
import { firstWords, oneLine, truncate } from '../ingest/text';

/** The job source for jobs i-jobs staff post themselves (db/seeds/0001_reference_data.sql). */
export const STAFF_SOURCE = 'ijobs_post';
export const STAFF_JOB_DAYS = 30;

export interface StaffJobInput {
  title: string;
  company_name: string;
  description: string;
  location_scope: 'worldwide' | 'restricted';
  allowed_countries?: string[];
  employment_type?: EmploymentType | null;
  category?: Category | null;
  pay?: { min_minor?: number | null; max_minor?: number | null; currency?: string | null; period?: PayPeriod | null } | null;
  apply_url?: string | null;
  apply_email?: string | null;
  deadline_at?: string | null;
  skills?: string[];
  /** Post even though the scam check flagged it (staff have checked it themselves). */
  confirm_flags?: boolean;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const firstName = (full: string | null | undefined) => (full ?? '').trim().split(/\s+/)[0] || null;

/**
 * Jobs i-jobs staff post in the Master Workplace. They go live at once, as checked jobs (trust
 * `verified_employer`, so autopilot can apply to email ones), in job search, community feeds and
 * matching, like any other job. The scam check still runs: a flagged post needs confirm_flags.
 */
@Injectable()
export class StaffJobsService {
  constructor(private readonly db: Db) {}

  async list(q: { status?: 'live' | 'ended'; cursor?: string; limit: number }) {
    const rows = await this.db.asEngine(async (trx) => {
      let query = trx.selectFrom('jobs as j').leftJoin('users as u', 'u.id', 'j.posted_by_user_id')
        .select([
          'j.id', 'j.title', 'j.company_name', 'j.status', 'j.location_scope', 'j.allowed_countries', 'j.employment_type', 'j.category',
          'j.apply_method', 'j.created_at', 'j.expires_at', 'j.closed_reason', 'u.full_name as posted_by',
          sql<string>`j.created_at::text`.as('created_key'),
          sql<number>`(SELECT count(*) FROM applications a WHERE a.job_id = j.id AND a.status NOT IN ('cancelled', 'failed'))`.as('applications'),
          sql<number>`(SELECT count(*) FROM matches m WHERE m.job_id = j.id)`.as('matched'),
        ])
        .where('j.primary_source_key', '=', STAFF_SOURCE);
      if (q.status === 'live') query = query.where('j.status', '=', 'live');
      if (q.status === 'ended') query = query.where('j.status', '<>', 'live');
      const after = decodeCursor(q.cursor);
      if (after) query = query.where(sql<boolean>`(j.created_at, j.id) < (${after.at}::timestamptz, ${after.id}::uuid)`);
      return query.orderBy('j.created_at', 'desc').orderBy('j.id', 'desc').limit(q.limit + 1).execute();
    });
    const p = page(rows, q.limit, (r) => ({ at: r.created_key, id: r.id }));
    return {
      items: p.items.map((r) => ({
        id: r.id, title: r.title, company_name: r.company_name, status: r.status, closed_reason: r.closed_reason,
        location_scope: r.location_scope, allowed_countries: r.allowed_countries ?? [], employment_type: r.employment_type, category: r.category,
        apply_method: r.apply_method, posted_by: firstName(r.posted_by), created_at: iso(r.created_at)!, expires_at: iso(r.expires_at),
        applications: Number(r.applications), matched: Number(r.matched),
      })),
      next_cursor: p.next_cursor,
    };
  }

  /** Everything the edit form needs. */
  async get(jobId: string) {
    const j = await this.own(jobId);
    return this.editable(j);
  }

  async create(staffId: string, input: StaffJobInput) {
    const v = this.check(input);
    const dupe = await this.db.asEngine((trx) => trx.selectFrom('jobs').select(['id', 'title']).where('dedupe_key', '=', v.dedupe).where('status', 'in', ['live', 'pending_review']).executeTakeFirst());
    if (dupe) throw Problem.conflict('duplicate_job', `This job is already on i-jobs (“${dupe.title}”)`);
    const id = await this.db.asEngine(async (trx) => {
      const raw = await trx.insertInto('raw_postings').values({
        source_key: STAFF_SOURCE, external_id: `staff-${randomToken(12)}`, payload: JSON.stringify(input),
        content_hash: hmacHex('staff', `${v.title}\n${v.description}`), status: 'extracted', posted_by_user_id: staffId,
      }).returning('id').executeTakeFirstOrThrow();
      const job = await trx.insertInto('jobs').values({
        ...v.columns, primary_source_key: STAFF_SOURCE, trust: 'verified_employer', status: 'live',
        posted_by_user_id: staffId, expires_at: v.expires, autopilot_cap: 25,
      }).returning('id').executeTakeFirstOrThrow();
      await trx.insertInto('job_sources').values({ job_id: job.id, raw_posting_id: raw.id, source_key: STAFF_SOURCE, apply_url: v.columns.apply_url, is_primary: true }).execute();
      await trx.updateTable('raw_postings').set({ job_id: job.id }).where('id', '=', raw.id).execute();
      await this.audit(trx, staffId, 'job.posted', job.id, { title: v.title, flagged: v.flags });
      return job.id;
    });
    return this.get(id);
  }

  async edit(staffId: string, jobId: string, input: StaffJobInput) {
    const j = await this.own(jobId);
    if (j.status === 'removed' || j.status === 'scam') throw Problem.conflict('job_removed', 'This job was taken down. Post it again instead.');
    const v = this.check(input);
    await this.db.asEngine(async (trx) => {
      // A different job now? Then it gets matched again from scratch.
      const changed = j.title !== v.columns.title || j.description !== v.columns.description;
      await trx.updateTable('jobs').set({
        ...v.columns,
        expires_at: v.deadline && v.deadline < new Date(j.expires_at as unknown as string) ? v.deadline : (j.expires_at as Date),
        ...(changed ? { embedding: null, embedded_at: null, matched_at: null } : {}),
        updated_at: sql`now()`,
      } as never).where('id', '=', jobId).execute();
      await trx.updateTable('job_sources').set({ apply_url: v.columns.apply_url }).where('job_id', '=', jobId).where('is_primary', '=', true).execute();
      await this.audit(trx, staffId, 'job.edited', jobId, { title: v.title, flagged: v.flags });
    });
    return this.get(jobId);
  }

  /** Another 30 days from today (or to the deadline, if sooner). Brings back an expired job. */
  async renew(staffId: string, jobId: string) {
    const j = await this.own(jobId);
    if (j.status === 'removed' || j.status === 'scam') throw Problem.conflict('job_removed', 'This job was taken down. Post it again instead.');
    const deadline = j.deadline_at ? new Date(j.deadline_at as unknown as string) : null;
    if (deadline && deadline.getTime() <= Date.now()) throw Problem.conflict('deadline_passed', 'Its deadline has passed. Edit the deadline first.');
    const until = new Date(Math.min(Date.now() + STAFF_JOB_DAYS * 86400_000, deadline?.getTime() ?? Infinity));
    await this.db.asEngine(async (trx) => {
      await trx.updateTable('jobs').set({ status: 'live', expires_at: until, closed_reason: null, updated_at: sql`now()` }).where('id', '=', jobId).execute();
      await this.audit(trx, staffId, 'job.renewed', jobId, { until: until.toISOString() });
    });
    return this.get(jobId);
  }

  // ------------------------------------------------------------------ inside

  private check(input: StaffJobInput) {
    const title = oneLine(input.title, 200);
    const company = oneLine(input.company_name, 120);
    const description = truncate(input.description.trim(), 20_000);
    const countries = [...new Set((input.allowed_countries ?? []).map((c) => c.toUpperCase()))];
    if (input.location_scope === 'restricted' && !countries.length) throw Problem.unprocessable('countries_required', 'List the countries this job is open to');
    const applyUrl = input.apply_url?.trim() || null;
    const applyEmail = input.apply_email?.trim().toLowerCase() || null;
    if (!applyUrl && !applyEmail) throw Problem.unprocessable('apply_route_required', 'Give a link to apply, or an email address that takes applications');
    if (applyUrl && applyEmail) throw Problem.unprocessable('one_apply_route', 'Give a link or an email, not both');
    if (applyUrl) assertPublicHttpsUrl(applyUrl, 'apply_url');
    const deadline = input.deadline_at ? new Date(input.deadline_at) : null;
    if (deadline && deadline.getTime() < Date.now()) throw Problem.unprocessable('deadline_passed', 'The deadline is in the past');
    const pay = input.pay ?? {};
    if (pay.min_minor != null && pay.max_minor != null && pay.min_minor > pay.max_minor) throw Problem.unprocessable('pay_range', 'The lowest pay must not be above the highest');
    if ((pay.min_minor != null || pay.max_minor != null) && !pay.currency) throw Problem.unprocessable('pay_currency', 'Say which currency the pay is in');

    // The same scam rules as every other job. Staff see the reasons (owners and employers never do).
    const risk = screen({ title, company, description, applyEmail, applyUrl, payMaxMinor: pay.max_minor ?? null, payCurrency: pay.currency ?? null, payPeriod: pay.period ?? null });
    if (risk.score >= SCAM_REVIEW && !input.confirm_flags) {
      throw new Problem(422, 'scam_flags', `The scam check flagged this post: ${risk.reasons.join('; ')}. Check it, then post again and confirm.`);
    }
    const employment = input.employment_type ?? null;
    return {
      title, description, deadline, flags: risk.score >= SCAM_REVIEW ? risk.reasons : [],
      dedupe: dedupeKey(company, title, true, input.location_scope === 'restricted' ? countries : []),
      expires: new Date(Math.min(Date.now() + STAFF_JOB_DAYS * 86400_000, deadline?.getTime() ?? Infinity)),
      columns: {
        title, company_name: company, description, summary: firstWords(description),
        location_scope: input.location_scope, allowed_countries: input.location_scope === 'restricted' ? countries : [], is_remote: true,
        employment_type: employment, seniority: seniority(title),
        category: input.category ?? categorise({ title, employment, description }),
        salary_min_minor: pay.min_minor ?? null, salary_max_minor: pay.max_minor ?? null, salary_currency: pay.currency?.toUpperCase() ?? null, salary_period: pay.period ?? null,
        skills: [...new Set((input.skills ?? []).map((s) => s.toLowerCase().trim()).filter(Boolean))].slice(0, 15),
        apply_method: applyEmail ? ('email' as const) : ('external_link' as const), apply_email: applyEmail, apply_url: applyUrl,
        deadline_at: deadline, dedupe_key: dedupeKey(company, title, true, input.location_scope === 'restricted' ? countries : []),
      },
    };
  }

  private async own(jobId: string) {
    const j = await this.db.asEngine((trx) => trx.selectFrom('jobs').selectAll().where('id', '=', jobId).where('primary_source_key', '=', STAFF_SOURCE).executeTakeFirst());
    if (!j) throw Problem.notFound('job_not_found', 'There is no i-jobs post here');
    return j;
  }

  private editable(j: Awaited<ReturnType<StaffJobsService['own']>>) {
    return {
      id: j.id, title: j.title, company_name: j.company_name, description: j.description,
      location_scope: (j.location_scope === 'restricted' ? 'restricted' : 'worldwide') as 'worldwide' | 'restricted',
      allowed_countries: j.allowed_countries ?? [], employment_type: j.employment_type, category: j.category,
      pay: { min_minor: j.salary_min_minor != null ? Number(j.salary_min_minor) : null, max_minor: j.salary_max_minor != null ? Number(j.salary_max_minor) : null, currency: j.salary_currency, period: j.salary_period },
      apply_url: j.apply_url, apply_email: j.apply_email, deadline_at: iso(j.deadline_at), skills: j.skills ?? [],
      status: j.status, closed_reason: j.closed_reason, created_at: iso(j.created_at)!, expires_at: iso(j.expires_at),
    };
  }

  private audit(trx: Parameters<Parameters<Db['asEngine']>[0]>[0], staffId: string, action: string, jobId: string, meta: object) {
    return trx.insertInto('audit_log').values({ actor_user_id: staffId, actor_kind: 'staff', action, subject_type: 'job', subject_id: jobId, meta: JSON.stringify(meta) }).execute();
  }
}
