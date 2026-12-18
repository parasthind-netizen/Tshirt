import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { CSSProperties, ReactNode } from 'react';
import { StageHost } from '@/components/shirt/stage-host';
import { Toaster } from '@/components/ui/toast';
import { themeVars } from '@/lib/theme';
import { getSetting } from '@/server/settings';
import './globals.css';

const body = localFont({ src: '../../assets/fonts/figtree-latin-wght-normal.woff2', variable: '--font-body', weight: '300 900' });
// The face the shirts are printed in. Headings use it on the employee pages.
const print = localFont({ src: '../../assets/fonts/anton-latin-400-normal.woff', variable: '--font-print', weight: '400', adjustFontFallback: false, fallback: ['Impact', 'sans-serif'] });

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { title } = await getSetting('event');
  return { title: { default: title, template: `%s | ${title}` }, robots: { index: false, follow: false } };
}
export async function generateViewport(): Promise<Viewport> {
  const { background } = await getSetting('event');
  return { themeColor: background, width: 'device-width', initialScale: 1 };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { background, accent } = await getSetting('event');
  return (
    <html lang="en" className={`${body.variable} ${print.variable}`} style={themeVars({ background, accent }) as CSSProperties}>
      <body>
        <StageHost />
        {children}
        <Toaster />
      </body>
    </html>
  );
}
