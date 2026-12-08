import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { Providers } from './providers';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const geist = Geist({ subsets: ['latin'], variable: '--font-sans' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-mono' });

const SITE = 'https://sodax-terminal.vercel.app';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: {
    default: 'SODAX Terminal: every chain, every stock, one terminal',
    template: '%s · SODAX Terminal',
  },
  description:
    'Swap across 28 networks, buy tokenized stocks on any chain, rest limit orders, lend, borrow and stake. A cross-chain trading terminal built on the SODAX API.',
  applicationName: 'SODAX Terminal',
  openGraph: {
    type: 'website',
    url: SITE,
    siteName: 'SODAX Terminal',
    title: 'SODAX Terminal',
    description: 'Every chain. Every stock. One terminal. Built on the SODAX API.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'SODAX Terminal',
    description: 'Every chain. Every stock. One terminal. Built on the SODAX API.',
  },
};

export const viewport: Viewport = {
  themeColor: '#0b0b0a',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={cn(geist.variable, geistMono.variable, 'font-sans')}>
      <body>
        <Providers>
          <TooltipProvider>{children}</TooltipProvider>
        </Providers>
      </body>
    </html>
  );
}
