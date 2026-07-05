'use client';

/**
 * Verify page — paste a message, address, and BIP-322 signature and check
 * its validity. Verification is public (no wallet connection needed). The
 * network is auto-detected from the address prefix. Uses the vendor-native
 * BIP-322 verifier (mirrors the alkanes SDK's verifyMessageSimple).
 */

import { useState } from 'react';
import * as bitcoin from 'bitcoinjs-lib';
import { BadgeCheck, ShieldX, ShieldQuestion } from 'lucide-react';
import { verifyMessageSimple } from '@/lib/bip322';

/** Pick the bitcoinjs network from a bech32 address prefix. */
function networkForAddress(address: string): bitcoin.Network | null {
  const a = address.trim().toLowerCase();
  if (a.startsWith('bc1')) return bitcoin.networks.bitcoin;
  if (a.startsWith('tb1')) return bitcoin.networks.testnet;
  if (a.startsWith('bcrt1')) return bitcoin.networks.regtest;
  return null;
}

type Result =
  | { state: 'idle' }
  | { state: 'valid' }
  | { state: 'invalid' }
  | { state: 'error'; message: string };

export default function VerifyPage() {
  const [message, setMessage] = useState('');
  const [address, setAddress] = useState('');
  const [signature, setSignature] = useState('');
  const [result, setResult] = useState<Result>({ state: 'idle' });

  const canVerify = message.length > 0 && address.trim().length > 0 && signature.trim().length > 0;

  const handleVerify = () => {
    try {
      const network = networkForAddress(address);
      if (!network) {
        setResult({
          state: 'error',
          message: 'Unrecognized address (expected a bc1… / tb1… / bcrt1… bech32 address).',
        });
        return;
      }
      const ok = verifyMessageSimple({
        message,
        address: address.trim(),
        signature: signature.trim(),
        network,
      });
      setResult({ state: ok ? 'valid' : 'invalid' });
    } catch (e) {
      setResult({ state: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  // Any edit invalidates the previous result.
  const onEdit =
    (setter: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setter(e.target.value);
      setResult({ state: 'idle' });
    };

  return (
    <main className="max-w-5xl mx-auto px-5 min-h-[calc(100dvh-3.5rem)] flex items-center justify-center py-12">
      <div className="w-full max-w-md flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight px-1">Verify message</h1>
        <p className="text-sm text-[color:var(--oa-ink-secondary)] px-1 -mt-1">
          Check a BIP-322 signature against a message and address.
        </p>

        <div className="oa-tile p-4 flex flex-col gap-2">
          <label className="text-xs font-medium text-[color:var(--oa-ink-secondary)]" htmlFor="verify-message">
            Message
          </label>
          <textarea
            id="verify-message"
            className="w-full bg-transparent text-sm font-medium focus:outline-none placeholder:text-[color:var(--oa-ink-tertiary)] resize-y min-h-24"
            value={message}
            onChange={onEdit(setMessage)}
            placeholder="The signed message…"
          />
        </div>

        <div className="oa-tile p-4 flex flex-col gap-2">
          <label className="text-xs font-medium text-[color:var(--oa-ink-secondary)]" htmlFor="verify-address">
            Address
          </label>
          <input
            id="verify-address"
            className="w-full bg-transparent text-sm font-medium focus:outline-none placeholder:text-[color:var(--oa-ink-tertiary)]"
            value={address}
            onChange={onEdit(setAddress)}
            placeholder="bc1p… / bc1q… / bcrt1…"
          />
        </div>

        <div className="oa-tile p-4 flex flex-col gap-2">
          <label className="text-xs font-medium text-[color:var(--oa-ink-secondary)]" htmlFor="verify-signature">
            Signature (base64)
          </label>
          <textarea
            id="verify-signature"
            className="w-full bg-transparent text-sm font-medium focus:outline-none placeholder:text-[color:var(--oa-ink-tertiary)] resize-y min-h-20 break-all"
            value={signature}
            onChange={onEdit(setSignature)}
            placeholder="AUC…"
          />
        </div>

        <button type="button" className="oa-btn-primary w-full !py-3" onClick={handleVerify} disabled={!canVerify}>
          Verify
        </button>

        {result.state === 'valid' && (
          <div className="flex items-center gap-2 text-sm font-medium text-[color:var(--oa-success)] px-1">
            <BadgeCheck size={18} className="shrink-0" />
            Valid — this address signed this message.
          </div>
        )}
        {result.state === 'invalid' && (
          <div className="flex items-center gap-2 text-sm font-medium text-[color:var(--oa-danger)] px-1">
            <ShieldX size={18} className="shrink-0" />
            Invalid — the signature does not match this message and address.
          </div>
        )}
        {result.state === 'error' && (
          <div className="flex items-start gap-2 text-sm text-[color:var(--oa-danger)] px-1">
            <ShieldQuestion size={18} className="mt-0.5 shrink-0" />
            <span className="break-words min-w-0">{result.message}</span>
          </div>
        )}
      </div>
    </main>
  );
}
