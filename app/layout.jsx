import { Dela_Gothic_One, DotGothic16, M_PLUS_Rounded_1c, Unbounded } from 'next/font/google';
import './globals.css';

// All three cover Cyrillic; Dela Gothic One also has the katakana used for sound effects.
const dela = Dela_Gothic_One({ weight: '400', subsets: ['latin', 'cyrillic'], variable: '--font-dela', display: 'swap' });
// Dela lacks the Mongolian letters ө and ү (Google's "cyrillic-ext"); Unbounded fills just those glyphs.
// Only weight 800 is loaded, so the fallback stays heavy even though Dela text is weight 400.
const unbounded = Unbounded({ weight: '800', subsets: ['latin', 'cyrillic-ext'], variable: '--font-unb', display: 'swap' });
const dot = DotGothic16({ weight: '400', subsets: ['latin', 'cyrillic'], variable: '--font-dot', display: 'swap' });
const body = M_PLUS_Rounded_1c({ weight: ['500', '700', '800'], subsets: ['latin', 'cyrillic'], variable: '--font-body', display: 'swap' });

const ICON = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22%3E%3Crect x=%224%22 y=%224%22 width=%2290%22 height=%2290%22 rx=%2218%22 fill=%22oklch(79.9%25 0.107 286.7)%22/%3E%3Crect x=%222%22 y=%222%22 width=%2288%22 height=%2288%22 rx=%2218%22 fill=%22oklch(89.2%25 0.157 93)%22 stroke=%22oklch(25.3%25 0.086 281.1)%22 stroke-width=%226%22/%3E%3Ctext x=%2246%22 y=%2263%22 font-size=%2244%22 font-family=%22Arial Black,Arial%22 font-weight=%22900%22 font-style=%22italic%22 text-anchor=%22middle%22 fill=%22oklch(25.3%25 0.086 281.1)%22%3E13%3C/text%3E%3C/svg%3E';

export const metadata = {
  title: 'Монгол 13 · Online',
  description: 'Монгол 13 — play the Mongolian Big Two / Thirteen card game online with friends or bots.',
  icons: { icon: ICON },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: 'oklch(97.9% 0.012 91.5)',
};

export default function RootLayout({ children }) {
  return (
    <html lang="mn" className={`${dela.variable} ${unbounded.variable} ${dot.variable} ${body.variable}`}>
      <body className="halftone min-h-screen overflow-x-clip bg-paper font-sans font-medium text-ink antialiased">
        {children}
      </body>
    </html>
  );
}
