'use client';

/**
 * Header — brand · nav · account, openai.com styling (hairline bottom
 * border, pill nav links, pill CTA). Dark by default with a theme toggle.
 * Connected state shows the address as a button with a caret; clicking it
 * opens a dropdown with Disconnect. Disconnected state shows a settings
 * popover for the SUBFROST origin + a Connect CTA.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronDown, Loader2, Moon, Settings2, Sun, Unplug } from 'lucide-react';
import { useVendorWallet } from '@/context/VendorWalletContext';
import { truncateAddress } from '@/lib/format';
import SnowfortLogo from '@/components/SnowfortLogo';

const NAV = [
  { href: '/swap', label: 'Swap' },
  { href: '/portfolio', label: 'Portfolio' },
  { href: '/sign', label: 'Sign' },
  { href: '/verify', label: 'Verify' },
];

const THEME_STORAGE_KEY = 'vendor:theme';

function ThemeToggle() {
  const [light, setLight] = useState(false);

  useEffect(() => {
    setLight(document.documentElement.dataset.theme === 'light');
  }, []);

  const toggle = () => {
    const next = !light;
    setLight(next);
    if (next) {
      document.documentElement.dataset.theme = 'light';
    } else {
      delete document.documentElement.dataset.theme;
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next ? 'light' : 'dark');
    } catch {
      /* storage unavailable */
    }
  };

  return (
    <button
      type="button"
      className="oa-btn-ghost !px-2"
      onClick={toggle}
      aria-label={light ? 'Switch to dark mode' : 'Switch to light mode'}
    >
      {light ? <Moon size={15} /> : <Sun size={15} />}
    </button>
  );
}

export default function Header() {
  const pathname = usePathname();
  const {
    hydrated,
    session,
    subfrostOrigin,
    setSubfrostOrigin,
    connect,
    disconnect,
    connecting,
    connectError,
  } = useVendorWallet();
  const [showSettings, setShowSettings] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);

  // Close dropdowns on outside click.
  useEffect(() => {
    if (!showAccount && !showSettings) return;
    const handler = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setShowAccount(false);
      }
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setShowSettings(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showAccount, showSettings]);

  return (
    <header className="sticky top-0 z-40 bg-[color:var(--oa-bg)]/90 backdrop-blur border-b border-[color:var(--oa-border)]">
      <div className="max-w-5xl mx-auto px-5 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <Link href="/swap" className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
            <SnowfortLogo size={22} />
            Snowfort
          </Link>
          <nav className="flex items-center gap-1">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`oa-nav-link ${pathname?.startsWith(item.href) ? 'oa-nav-link-active' : ''}`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-1.5">
          <ThemeToggle />

          {hydrated && session ? (
            <div ref={accountRef} className="relative">
              <button
                type="button"
                className="oa-btn-secondary !px-4 !py-2 !text-[13px]"
                onClick={() => setShowAccount((v) => !v)}
                title={session.account.address}
              >
                {truncateAddress(session.account.address)}
                <ChevronDown
                  size={13}
                  className={`transition-transform ${showAccount ? 'rotate-180' : ''}`}
                />
              </button>
              {showAccount && (
                <div className="absolute right-0 top-full mt-2 w-64 oa-card p-2 shadow-xl">
                  <div className="px-3 py-2 text-xs text-[color:var(--oa-ink-tertiary)] break-all">
                    {session.account.address}
                  </div>
                  <button
                    type="button"
                    className="oa-row w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium text-[color:var(--oa-ink)]"
                    onClick={() => {
                      setShowAccount(false);
                      disconnect();
                    }}
                  >
                    <Unplug size={14} />
                    Disconnect
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div ref={settingsRef} className="relative">
                <button
                  type="button"
                  className="oa-btn-ghost !px-2"
                  onClick={() => setShowSettings((v) => !v)}
                  aria-label="Connection settings"
                >
                  <Settings2 size={15} />
                </button>
                {showSettings && (
                  <div className="absolute right-0 top-full mt-2 w-80 oa-card p-4 shadow-xl">
                    <label className="oa-label" htmlFor="subfrost-origin">
                      SUBFROST app origin
                    </label>
                    <input
                      id="subfrost-origin"
                      className="oa-input"
                      value={subfrostOrigin}
                      onChange={(e) => setSubfrostOrigin(e.target.value)}
                      placeholder="https://staging-app.subfrost.io"
                    />
                    <p className="mt-2 text-xs text-[color:var(--oa-ink-tertiary)]">
                      The wallet popup opens on this origin.
                    </p>
                  </div>
                )}
              </div>
              <button
                type="button"
                className="oa-btn-primary !px-4 !py-2"
                onClick={connect}
                disabled={!hydrated || connecting}
              >
                {connecting && <Loader2 size={14} className="animate-spin" />}
                {connecting ? 'Waiting for SUBFROST…' : 'Connect wallet'}
              </button>
            </>
          )}
        </div>
      </div>
      {connectError && (
        <div className="max-w-5xl mx-auto px-5 pb-2 text-sm text-[color:var(--oa-danger)]">
          {connectError}
        </div>
      )}
    </header>
  );
}
