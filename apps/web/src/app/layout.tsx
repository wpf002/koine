import type { Metadata, Viewport } from 'next';
import { Hanken_Grotesk, IBM_Plex_Mono, Newsreader } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const newsreader = Newsreader({
  subsets: ['latin', 'latin-ext'],
  style: ['normal', 'italic'],
  variable: '--font-newsreader',
  display: 'swap',
});

const hanken = Hanken_Grotesk({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-hanken',
  display: 'swap',
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'Koine',
    template: '%s · Koine',
  },
  description:
    'Open tooling for Bible translation into languages that have none. Winnow ranks what a checker reads first; Ford ranks which Bible to adapt from.',
};

/*
 * No hard-coded theme colour. The palette follows prefers-color-scheme, and
 * declaring `colorScheme` here lets the browser render form controls and
 * scrollbars in the matching theme before any CSS loads.
 */
export const viewport: Viewport = {
  colorScheme: 'light dark',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${newsreader.variable} ${hanken.variable} ${plexMono.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
