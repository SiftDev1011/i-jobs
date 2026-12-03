import { masterAccess } from '../_parts/access';
import { Empty, Head } from '../_parts/head';

export const metadata = { title: 'Welcome' };

/** For a staff member the master hasn't given any permissions yet. */
export default async function Waiting() {
  const a = await masterAccess();
  return (
    <>
      <Head eyebrow="Welcome" title={`Hi ${a.name.split(/\s+/)[0]}`} />
      <Empty title="Nothing to open yet">The i-jobs master hasn’t given you any permissions yet. Once they do, your areas show in the menu.</Empty>
    </>
  );
}
