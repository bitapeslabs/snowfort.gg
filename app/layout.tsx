import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { VendorWalletProvider } from '@/context/VendorWalletContext';
import Header from '@/components/Header';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Snowfort',
  description:
    'Snowfort — a dapp that connects to a SUBFROST wallet via the subfrost-connect SDK: swap alkanes, view your portfolio, and sign/verify messages through the SUBFROST popup.',
};

// Dark is the default; apply a persisted light preference before first paint
// so theme switches don't flash.
const THEME_INIT = `try{if(localStorage.getItem('vendor:theme')==='light')document.documentElement.dataset.theme='light'}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.className} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body className="min-h-dvh antialiased">
        <VendorWalletProvider>
          <Header />
          {children}
        </VendorWalletProvider>
      </body>
    </html>
  );
}
