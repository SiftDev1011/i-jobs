import Link from 'next/link';
import { signOut } from '@/app/actions/auth';
import { currentUser, engine, EngineError, must } from '@/lib/engine';
import { dateLabel } from '@/lib/format';
import { PERMISSIONS } from '../../(work)/_parts/areas';
import { AcceptInvite } from './accept';
import s from './invite.module.css';

export const metadata = { title: 'Join the team' };

export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const me = await currentUser();
  let invite: Awaited<ReturnType<typeof load>> | null = null;
  let problem: string | null = null;
  try {
    invite = /^[A-Za-z0-9_-]{20,100}$/.test(token) ? await load(token) : null;
    if (!invite) problem = 'This invitation link doesn’t work. Ask the i-jobs master for a new one.';
  } catch (e) {
    if (!(e instanceof EngineError)) throw e;
    problem = e.message;
  }

  return (
    <main className={s.page}>
      <div className={s.card}>
        <img className={s.logo} src="/logo-header.png" alt="i-jobs" width={282} height={96} />
        {problem || !invite ? (
          <>
            <h1 className={s.title}>This invitation can’t be used</h1>
            <p className={s.warn}>{problem}</p>
            <Link className="btn btn-line" href="/app">Go to i-jobs</Link>
          </>
        ) : (
          <>
            <div>
              <p className={s.eyebrow}>Master Workplace</p>
              <h1 className={s.title}>{invite.invited_by ? `${invite.invited_by} invited you to the i-jobs team` : 'You’re invited to the i-jobs team'}</h1>
            </div>
            {invite.permissions.length > 0 ? (
              <div>
                <p style={{ fontWeight: 600, marginBottom: 8 }}>You’ll be able to open:</p>
                <ul className={s.list}>{invite.permissions.map((p) => { const x = PERMISSIONS.find((y) => y.key === p); return <li key={p}><span><b>{x?.label ?? p}</b> · {x?.hint}</span></li>; })}</ul>
              </div>
            ) : <p>The master will choose what you can open after you join.</p>}
            {invite.email_matches ? <AcceptInvite token={token} /> : (
              <>
                <p className={s.warn}>This invitation is for <b>{invite.email}</b>, but you’re signed in as <b>{me?.email ?? 'someone else'}</b>. Sign out, then sign in with {invite.email} and open the link again.</p>
                <form action={signOut}><button className="btn btn-line btn-block">Sign out</button></form>
              </>
            )}
            <p className={s.who}>The link works until {dateLabel(invite.expires_at, true)}. Signed in as {me?.email ?? me?.phone ?? 'you'}.</p>
          </>
        )}
      </div>
    </main>
  );
}

async function load(token: string) {
  const r = await (await engine()).GET('/master/invites/{token}', { params: { path: { token } } });
  if (r.response.status === 404 || r.response.status === 409) {
    const p = (r.error ?? {}) as { title?: string };
    throw new EngineError(r.response.status, { title: p.title ?? 'This invitation can’t be used' });
  }
  return must(r);
}
