import { masterAccess } from './_parts/access';
import { MasterShell } from './_parts/shell';

export default async function MasterLayout({ children }: { children: React.ReactNode }) {
  const a = await masterAccess();
  return <MasterShell access={{ isMaster: a.isMaster, permissions: a.permissions }} name={a.name}>{children}</MasterShell>;
}
