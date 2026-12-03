import { engine, must } from '@/lib/engine';
import m from '../../master.module.css';
import { needs } from '../_parts/access';
import { RegistrationSwitch } from '../_parts/code-parts';
import { Head } from '../_parts/head';

export const metadata = { title: 'Settings' };

export default async function Settings() {
  await needs('/master/settings');
  const s = must(await (await engine()).GET('/master/settings'));
  return (
    <>
      <Head eyebrow="Master" title="Settings" lead="Switches for the whole of i-jobs. Every change is kept in the activity log." />
      <RegistrationSwitch on={s.registration_codes_required} canChange />
      <section className={m.card}>
        <h2 className={m.cardTitle}>Where the rest lives</h2>
        <p className={m.muted}>Payments, email and job sources are set on the server (the engine’s settings file), not here, so a mistake on this page can never stop i-jobs working. Staff permissions are on the Team page.</p>
      </section>
    </>
  );
}
