import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { Problem } from '../common/problem';
import { Db } from '../db/db.service';

/** The switches the master can change, each with its type and its value until changed. */
export const SETTINGS = {
  /** When on, joining a community needs a registration code (Selar codes are already codes, so they still work). */
  registration_codes_required: { schema: z.boolean(), default: false },
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type Settings = { [K in SettingKey]: z.infer<(typeof SETTINGS)[K]['schema']> };

export const isSettingKey = (k: string): k is SettingKey => Object.hasOwn(SETTINGS, k);

/** Platform-wide settings, kept in platform_settings. */
@Injectable()
export class SettingsService {
  constructor(private readonly db: Db) {}

  async all(): Promise<Settings> {
    const rows = await this.db.k.selectFrom('platform_settings').select(['key', 'value']).execute();
    const out = Object.fromEntries(Object.entries(SETTINGS).map(([k, d]) => [k, d.default])) as Record<string, unknown>;
    for (const r of rows) {
      if (!isSettingKey(r.key)) continue;
      const parsed = SETTINGS[r.key].schema.safeParse(r.value);
      if (parsed.success) out[r.key] = parsed.data;
    }
    return out as Settings;
  }

  async get<K extends SettingKey>(key: K): Promise<Settings[K]> {
    const row = await this.db.k.selectFrom('platform_settings').select('value').where('key', '=', key).executeTakeFirst();
    const parsed = SETTINGS[key].schema.safeParse(row?.value);
    return (parsed.success ? parsed.data : SETTINGS[key].default) as Settings[K];
  }

  async set(key: string, value: unknown, by: string): Promise<Settings> {
    if (!isSettingKey(key)) throw Problem.notFound('setting_not_found', 'There is no setting with this name');
    const parsed = SETTINGS[key].schema.safeParse(value);
    if (!parsed.success) throw Problem.badRequest('invalid_setting', 'This value doesn’t fit this setting', [{ field: 'value', message: parsed.error.issues[0]?.message ?? 'Invalid value' }]);
    const json = JSON.stringify(parsed.data);
    await this.db.asEngine(async (trx) => {
      await trx.insertInto('platform_settings').values({ key, value: json, updated_by: by })
        .onConflict((oc) => oc.column('key').doUpdateSet({ value: json, updated_by: by, updated_at: sql`now()` })).execute();
      await trx.insertInto('audit_log').values({ actor_user_id: by, actor_kind: 'staff', action: 'setting.changed', subject_type: 'setting', subject_id: null, meta: JSON.stringify({ key, value: parsed.data }) }).execute();
    });
    return this.all();
  }
}
