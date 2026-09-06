import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Koine',
    template: '%s · Koine',
  },
  description:
    'Open tooling for Bible translation into low-resource languages. Winnow triages translation drafts for review; Ford ranks donor languages and plans elicitation.',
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
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
