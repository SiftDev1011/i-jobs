import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { Actor, Auth, CurrentActor, requirePermission, userIdOf } from '../auth/actor';
import { Uuid, ZodPipe } from '../common/zod';
import { CATEGORIES } from '../ingest/normalise';
import { StaffJobsService } from './staff-jobs.service';

const iso2 = z.string().regex(/^[A-Za-z]{2}$/, 'Use a 2-letter country code');
const JobBody = z.object({
  title: z.string().trim().min(3).max(200),
  company_name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(100, 'Describe the job in at least 100 characters').max(20_000),
  location_scope: z.enum(['worldwide', 'restricted']),
  allowed_countries: z.array(iso2).max(60).optional(),
  employment_type: z.enum(['full_time', 'part_time', 'contract', 'freelance', 'internship', 'graduate', 'temporary']).nullable().optional(),
  category: z.enum(CATEGORIES).nullable().optional(),
  pay: z.object({
    min_minor: z.number().int().min(0).nullable().optional(),
    max_minor: z.number().int().min(0).nullable().optional(),
    currency: z.string().regex(/^[A-Za-z]{3}$/).nullable().optional(),
    period: z.enum(['hour', 'day', 'week', 'month', 'year', 'project']).nullable().optional(),
  }).nullable().optional(),
  apply_url: z.url({ protocol: /^https$/ }).max(500).nullable().optional(),
  apply_email: z.email().max(254).nullable().optional(),
  deadline_at: z.iso.datetime({ offset: true }).nullable().optional(),
  skills: z.array(z.string().trim().min(1).max(50)).max(15).optional(),
  confirm_flags: z.boolean().optional(),
}).strict();
const ListQuery = z.object({ status: z.enum(['live', 'ended']).optional(), cursor: z.string().max(300).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) });

/**
 * Jobs i-jobs staff post themselves, in the Master Workplace. Needs the `moderation` permission.
 * Taking one down uses the same route as any job: POST /admin/jobs/{jobId}/takedown.
 */
@Auth('staff')
@Controller('master')
export class StaffJobsController {
  constructor(private readonly jobs: StaffJobsService) {}

  @Get('jobs')
  list(@CurrentActor() a: Actor, @Query(new ZodPipe(ListQuery)) q: z.infer<typeof ListQuery>) {
    requirePermission(a, 'moderation');
    return this.jobs.list(q);
  }

  @Post('jobs')
  create(@CurrentActor() a: Actor, @Body(new ZodPipe(JobBody)) b: z.infer<typeof JobBody>) {
    requirePermission(a, 'moderation');
    return this.jobs.create(userIdOf(a), b);
  }

  @Get('jobs/:jobId')
  get(@CurrentActor() a: Actor, @Param('jobId', new ZodPipe(Uuid)) id: string) {
    requirePermission(a, 'moderation');
    return this.jobs.get(id);
  }

  @Put('jobs/:jobId')
  edit(@CurrentActor() a: Actor, @Param('jobId', new ZodPipe(Uuid)) id: string, @Body(new ZodPipe(JobBody)) b: z.infer<typeof JobBody>) {
    requirePermission(a, 'moderation');
    return this.jobs.edit(userIdOf(a), id, b);
  }

  @Post('jobs/:jobId/renew')
  @HttpCode(200)
  renew(@CurrentActor() a: Actor, @Param('jobId', new ZodPipe(Uuid)) id: string) {
    requirePermission(a, 'moderation');
    return this.jobs.renew(userIdOf(a), id);
  }
}
