// Copy partner-kit/ijobs.ts to lib/ijobs-client.ts in your site, then keep this file next to it.
import 'server-only'; // build fails if a browser component imports this (npm i server-only)
import { createIjobs, IjobsError } from './ijobs-client';

export const ijobs = createIjobs({
  siteKey: process.env.IJOBS_SITE_KEY!, // from i-jobs; set in Vercel → Settings → Environment Variables
  apiUrl: process.env.IJOBS_API_URL, // optional; defaults to the live API
});

/** The signed-in user's i-jobs side, or null until they've turned job matching on. Never links anyone. */
export async function ijobsMember(userId: string) {
  const me = ijobs.forUser(userId);
  try {
    return { me, account: await me.account() };
  } catch (e) {
    if (e instanceof IjobsError && e.code === 'site_user_not_linked') return null;
    throw e;
  }
}
