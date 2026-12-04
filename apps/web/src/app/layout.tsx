import '@fontsource-variable/inter';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { Icons } from '@/components/icons';

export const metadata: Metadata = {
  title: { default: 'i-jobs: remote jobs you can actually get', template: '%s · i-jobs' },
  description: 'i-jobs finds remote jobs you can actually get, matches them to your CV and applies for you, inside rules you set.',
  // The "i-jobs" wordmark, centred on a square (browser tabs, bookmarks, phone home screens).
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48 64x64' },
      { url: '/favicon.png', sizes: '64x64', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: { url: '/apple-icon.png', sizes: '180x180' },
  },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#FFFFFF' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-NG">
      <body>
        <Icons />
        {children}
      </body>
    </html>
  );
}
