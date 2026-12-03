import { redirect } from 'next/navigation';

/** Staff tools moved to the Master Workplace (/master). Old links still land in the right place. */
export default async function OldStaffTools({ params }: { params: Promise<{ rest?: string[] }> }) {
  const rest = (await params).rest ?? [];
  redirect(rest.length ? `/master/${rest.map(encodeURIComponent).join('/')}` : '/master');
}
