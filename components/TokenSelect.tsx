'use client';

/**
 * TokenSelect — custom dropdown for choosing a token, styled like the
 * header's account dropdown (pill trigger with caret → oa-card panel).
 * Rows show TokenIcon + name with `symbol · id` beneath, like the
 * subfrost token pickers.
 */

import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import TokenIcon from './TokenIcon';
import type { TokenInfo } from '@/hooks/useTokenInfo';

export interface TokenOption {
  id: string;
  info: TokenInfo;
}

export default function TokenSelect({
  tokens,
  value,
  onChange,
  disabled,
  align = 'right',
}: {
  tokens: TokenOption[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const selected = tokens.find((t) => t.id === value);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        className="oa-btn-secondary !px-3 !py-2"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
      >
        {selected ? (
          <>
            <TokenIcon id={selected.id} symbol={selected.info.symbol} size="sm" />
            {selected.info.symbol}
          </>
        ) : (
          'Select'
        )}
        <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} top-full mt-2 w-64 oa-card p-2 shadow-xl z-30 max-h-72 overflow-y-auto oa-scroll flex flex-col gap-2`}
        >
          {tokens.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`oa-row w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left ${t.id === value ? 'bg-[color:var(--oa-bg-subtle)]' : ''}`}
              onClick={() => {
                onChange(t.id);
                setOpen(false);
              }}
            >
              <TokenIcon id={t.id} symbol={t.info.symbol} size="md" />
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{t.info.name}</div>
                <div className="text-xs text-[color:var(--oa-ink-tertiary)] truncate">
                  {t.info.symbol} · {t.id}
                </div>
              </div>
            </button>
          ))}
          {tokens.length === 0 && (
            <div className="px-3 py-2.5 text-sm text-[color:var(--oa-ink-tertiary)]">No tokens</div>
          )}
        </div>
      )}
    </div>
  );
}
