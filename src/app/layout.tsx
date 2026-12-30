import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

/* ============================================================
   FONTS
   ============================================================ */
// The font files live in ./fonts, so a build never has to download them.
// (Fetching them from Google Fonts during the build made deploys fail at random.)
const plusJakartaSans = localFont({
  src: [
    { path: './fonts/plus-jakarta-sans-latin-wght-normal.woff2', weight: '200 800', style: 'normal' },
    { path: './fonts/plus-jakarta-sans-latin-wght-italic.woff2', weight: '200 800', style: 'italic' },
  ],
  variable: '--font-display',
  display: 'swap',
  preload: true,
});

const dmSans = localFont({
  src: [
    { path: './fonts/dm-sans-latin-wght-normal.woff2', weight: '100 1000', style: 'normal' },
    { path: './fonts/dm-sans-latin-wght-italic.woff2', weight: '100 1000', style: 'italic' },
  ],
  variable: '--font-body',
  display: 'swap',
  preload: true,
});

export const metadata: Metadata = {
  metadataBase: new URL('https://interviews.novacore.com'),

  title: {
    default: 'NovaCore Interview Portal — NovaCore',
    template: '%s · NovaCore',
  },
  description:
    'AI-powered interview management platform by NovaCore. Fast, practical, and business-ready hiring assessments.',

  keywords: [
    'NovaCore',
    'interview management',
    'hiring assessment',
    'HR platform',
    'AI recruitment',
    'candidate quiz',
  ],

  authors: [{ name: 'NovaCore', url: 'https://novacore.com' }],
  creator: 'NovaCore',
  publisher: 'NovaCore',

  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: 'https://interview.novacore.com',
    siteName: 'NovaCore Interview Portal',
    title: 'NovaCore Interview Portal — NovaCore',
    description:
      'AI-powered interview management. Fast. Practical. Business-Ready.',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'NovaCore Interview Portal',
      },
    ],
  },

  twitter: {
    card: 'summary_large_image',
    title: 'NovaCore Interview Portal — NovaCore',
    description:
      'AI-powered interview management. Fast. Practical. Business-Ready.',
    images: ['/og-image.png'],
    creator: '@novacore',
  },

  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
  },

  manifest: '/manifest.json',

  robots: {
    index: false,   // keep the portal unlisted from search engines
    follow: false,
  },
};

/* ============================================================
   VIEWPORT
   ============================================================ */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#e8483a' },
    { media: '(prefers-color-scheme: dark)', color: '#d03a2d' },
  ],
};

/* ============================================================
   ROOT LAYOUT
   ============================================================ */
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${dmSans.variable}`}
      suppressHydrationWarning
      data-scroll-behavior="smooth"
    >
      <head>
        {/* Preconnect to Google Fonts CDN for faster font load */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />

        {/* Inline critical brand token so first paint is on-brand */}
        <style dangerouslySetInnerHTML={{
          __html: `
          :root {
            --brand-primary: #e8483a;
            --brand-hover:   #d03a2d;
            --color-bg:      #fafaf9;
          }
          /* Prevent flash of unstyled body */
          body { background-color: #fafaf9; }
        `}} />
      </head>

      <body
        className="
          font-body antialiased
          bg-[--color-bg] text-charcoal-900
          min-h-dvh flex flex-col
          selection:bg-brand-100 selection:text-brand-900
        "
      >
        {/* Skip-to-content link for keyboard / screen-reader users */}
        <a
          href="#main-content"
          className="
            sr-only focus:not-sr-only
            fixed top-4 left-4 z-[100]
            bg-brand-600 text-white
            font-display font-semibold text-sm
            px-4 py-2 rounded-xl
            shadow-brand-sm
            focus:outline-none focus:ring-2 focus:ring-brand-400 focus:ring-offset-2
            transition-all duration-150
          "
        >
          Skip to content
        </a>

        {/* Main content area — grows to fill viewport */}
        <main
          id="main-content"
          className="flex-1 flex flex-col"
        >
          {children}
        </main>

        {/* Portal-level toast / notification mount point */}
        <div id="toast-root" aria-live="polite" aria-atomic="true" />

        {/* Modal mount point */}
        <div id="modal-root" />
      </body>
    </html>
  );
}