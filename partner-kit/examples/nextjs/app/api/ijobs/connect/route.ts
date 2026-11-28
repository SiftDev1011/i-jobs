// The "Turn on job matching" button posts here. Linking happens only when the person asks:
// someone who already has an i-jobs account is emailed a consent link each time.
import { NextResponse } from 'next/server';
import { getSignedInUser } from '@/lib/auth'; // ← your own auth
import { ijobs } from '@/lib/ijobs';

export async function POST(req: Request) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.redirect(new URL('/sign-in', req.url), 303);
  if (!user.emailVerified) return NextResponse.redirect(new URL('/jobs?verify=1', req.url), 303);
  const r = await ijobs.linkUser({
    external_user_id: user.id,
    email: user.email,
    email_verified: true,
    full_name: user.name,
    date_of_birth: user.dateOfBirth, // School1: needed so 13–17s get parent approval
    completed_trainings: user.finishedCourseIds,
  });
  // They already use i-jobs: they approve on i-jobs. Otherwise record what the button said they agree to.
  if (!r.linked && r.consent_url) return NextResponse.redirect(r.consent_url, 303);
  const me = ijobs.forUser(user.id);
  await Promise.all((['terms', 'privacy', 'matching'] as const).map((p) => me.recordConsent(p, true)));
  return NextResponse.redirect(new URL('/jobs', req.url), 303);
}
