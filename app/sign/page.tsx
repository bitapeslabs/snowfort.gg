'use client';

/**
 * Sign page — type arbitrary text and sign it with the connected SUBFROST
 * wallet via the /request/signmessage popup. The resulting signature (raw
 * ECDSA over sha256(message), base64 — see subfrost-connect protocol notes)
 * is shown below the text along with the signing key.
 */

import { useState } from 'react';
import { Loader2, PenLine, XCircle } from 'lucide-react';
import { SubfrostConnectError, type SignMessageResult } from 'subfrost-connect';
import { useVendorWallet } from '@/context/VendorWalletContext';

type SignState =
  | { phase: 'idle' }
  | { phase: 'signing' }
  | { phase: 'cancelled' }
  | { phase: 'error'; message: string };

export default function SignMessagePage() {
  const { hydrated, session, connector, connect, connecting } = useVendorWallet();
  const [text, setText] = useState('');
  const [state, setState] = useState<SignState>({ phase: 'idle' });
  const [result, setResult] = useState<SignMessageResult | null>(null);
  /** The exact text the shown signature covers. */
  const [signedText, setSignedText] = useState<string | null>(null);

  const busy = state.phase === 'signing';
  const canSign = !busy && !!session && !!connector && text.length > 0;

  const handleSign = async () => {
    if (!canSign || !connector) return;
    setState({ phase: 'signing' });
    setResult(null);
    setSignedText(null);
    try {
      const res = await connector.signMessage({ message: text });
      setResult(res);
      setSignedText(text);
      setState({ phase: 'idle' });
    } catch (e) {
      if (e instanceof SubfrostConnectError && (e.code === 'POPUP_CLOSED' || e.code === 'USER_REJECTED')) {
        setState({ phase: 'cancelled' });
        return;
      }
      setState({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  if (!hydrated) return null;

  if (!session) {
    return (
      <main className="max-w-5xl mx-auto px-5 min-h-[calc(100dvh-3.5rem)] flex items-center justify-center">
        <div className="text-center max-w-sm">
          <h1 className="text-2xl font-semibold tracking-tight mb-2">Sign message</h1>
          <p className="text-sm text-[color:var(--oa-ink-secondary)] mb-6">
            Connect your SUBFROST wallet to sign messages.
          </p>
          <button type="button" className="oa-btn-primary" onClick={connect} disabled={connecting}>
            {connecting ? 'Waiting for SUBFROST…' : 'Connect wallet'}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-5xl mx-auto px-5 min-h-[calc(100dvh-3.5rem)] flex items-center justify-center py-12">
      <div className="w-full max-w-md flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight px-1">Sign message</h1>

        <div className="oa-tile p-4 flex flex-col gap-2">
          <label
            className="text-xs font-medium text-[color:var(--oa-ink-secondary)]"
            htmlFor="sign-message-text"
          >
            Message
          </label>
          <textarea
            id="sign-message-text"
            className="w-full bg-transparent text-sm font-medium focus:outline-none placeholder:text-[color:var(--oa-ink-tertiary)] resize-y min-h-28"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type the text to sign…"
            disabled={busy}
          />
        </div>

        <button type="button" className="oa-btn-primary w-full !py-3" onClick={handleSign} disabled={!canSign}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <PenLine size={15} />}
          {busy ? 'Waiting for signature in SUBFROST…' : 'Sign with wallet'}
        </button>

        {busy && (
          <p className="text-xs text-[color:var(--oa-ink-tertiary)] px-1">
            Review and sign in the SUBFROST popup. Closing it cancels.
          </p>
        )}
        {state.phase === 'cancelled' && (
          <div className="flex items-center gap-2 text-sm text-[color:var(--oa-ink-secondary)] px-1">
            <XCircle size={15} className="shrink-0" />
            Signing was cancelled.
          </div>
        )}
        {state.phase === 'error' && (
          <div className="flex items-start gap-2 text-sm text-[color:var(--oa-danger)] px-1">
            <XCircle size={15} className="mt-0.5 shrink-0" />
            <span className="break-words min-w-0">{state.message}</span>
          </div>
        )}

        {result && signedText !== null && (
          <div className="oa-tile p-4 flex flex-col gap-3">
            <div>
              <div className="text-xs font-medium text-[color:var(--oa-ink-secondary)] mb-1">
                Signature
              </div>
              <div className="text-sm break-all">{result.signature}</div>
            </div>
            <div className="text-xs text-[color:var(--oa-ink-tertiary)] space-y-1">
              <div className="break-all">Signer: {result.address}</div>
              <div className="break-all">Public key: {result.publicKey}</div>
              {signedText !== text && (
                <div className="text-[color:var(--oa-danger)]">
                  The message was edited after signing — this signature covers the previous text.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
