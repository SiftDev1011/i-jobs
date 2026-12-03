export const metadata = {
  title: { template: '%s · Master Workplace', default: 'Master Workplace' },
  robots: { index: false, follow: false },
};

export default function MasterRoot({ children }: { children: React.ReactNode }) {
  return children;
}
