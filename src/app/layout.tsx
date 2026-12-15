import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { CSSProperties, ReactNode } from 'react';
import { Toaster } from '@/components/ui/toast';
import { getSetting } from '@/server/settings';
import './globals.css';

const body = localFont({ src: '../../assets/fonts/instrument-sans-latin-wght-normal.woff2', variable: '--font-body', weight: '400 700' });
const display = localFont({ src: '../../assets/fonts/bricolage-grotesque-latin-standard-normal.woff2', variable: '--font-display-face', weight: '200 800' });

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { title } = await getSetting('event');
  return { title: { default: title, template: `%s | ${title}` }, robots: { index: false, follow: false } };
}
export const viewport: Viewport = { themeColor: '#071426', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { background, accent } = await getSetting('event');
  return (
    <html lang="en" className={`${body.variable} ${display.variable}`} style={{ '--bg': background, '--accent': accent } as CSSProperties}>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
