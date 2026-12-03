/**
 * Makes someone the i-jobs master: they can open the Master Workplace (/master), see everything,
 * and invite and manage staff.
 *
 *   node dist/scripts/make-master.js you@example.com
 *
 * The person signs in to i-jobs once with that email first (so their account exists).
 */
import { Client } from 'pg';

const ALL = ['communities', 'moderation', 'payouts', 'support', 'privacy', 'sources', 'codes', 'analytics'];

async function main() {
  const email = process.argv[2]?.trim();
  const url = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!email || !url) {
    console.error('Usage: DATABASE_URL=... node dist/scripts/make-master.js <email>');
    process.exit(1);
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  const user = await client.query('SELECT id, full_name FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL', [email]);
  if (!user.rowCount) {
    await client.end();
    console.error(`No account with ${email}. Sign in to i-jobs with it once, then run this again.`);
    process.exit(1);
  }
  const id = user.rows[0].id;
  await client.query(
    `INSERT INTO staff_members (user_id, role, is_master, permissions) VALUES ($1, 'admin', true, $2)
     ON CONFLICT (user_id) DO UPDATE SET is_master = true, permissions = $2, role = 'admin'`,
    [id, ALL],
  );
  await client.query(`INSERT INTO audit_log (actor_user_id, actor_kind, action, subject_type, subject_id, meta) VALUES ($1, 'staff', 'staff.made_master', 'user', $1, '{}')`, [id]);
  await client.end();
  console.log(`${user.rows[0].full_name ?? email} is now the i-jobs master. Open /master on the i-jobs website.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
