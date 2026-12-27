import { useEffect, useState } from 'react';
import { getPaymentConfig, redeemSeatCode, submitManualPayment } from '../lib/api-client.ts';

export function ManualPaymentPanel(props: {
  withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  disciplineId?: string;
  examCount?: number;
  onUnlocked?: () => void;
  showGuideBanner?: boolean;
}) {
  const [config, setConfig] = useState<unknown>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [tab, setTab] = useState<'ref' | 'code'>('ref');
  const [code, setCode] = useState('');
  const [method, setMethod] = useState<'TELEBIRR' | 'CBE'>('TELEBIRR');
  const [ref, setRef] = useState('');
  const examCount = props.examCount ?? 0;
  const priceEtb = examCount >= 10 ? 249 : examCount >= 4 ? 199 : 129;
  const regularEtb = examCount >= 10 ? 450 : examCount >= 4 ? 350 : 200;
  const tierLabel = examCount >= 10 ? 'Flagship Department Pass' : examCount >= 4 ? 'Standard Department Pass' : 'Compact Department Pass';

  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const c = await getPaymentConfig();
        if (!cancelled) setConfig(c);
      } catch {
        if (!cancelled) setConfig({ manualPayment: {} });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleRedeem() {
    try {
      await props.withTokenRefresh((token) => redeemSeatCode(token, code));
      setMessage('Unlocked successfully');
      props.onUnlocked?.();
    } catch {
      setMessage('Invalid or already used code');
    }
  }

  async function handleSubmit() {
    try {
      await props.withTokenRefresh((token) =>
        submitManualPayment(token, {
          disciplineId: props.disciplineId,
          method,
          transactionRef: ref,
          amountEtb: priceEtb,
        } as never),
      );
      setMessage(
        'Transaction ID Submitted! Manual verification takes 1–3 hours between classes (late-night transfers are approved first thing in the morning). Nothing is wrong while pending—your access unlocks automatically once verified.',
      );
    } catch {
      setMessage(
        'Invalid or duplicate Transaction ID. Please check your Telebirr/CBE SMS or send a clear receipt screenshot to @Exit_pass on Telegram.',
      );
    }
  }

  function copy(value: string, key: string) {
    void navigator.clipboard.writeText(value);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  }

  const cfg = (config ?? {}) as { manualPayment?: Record<string, unknown> };
  const mp = cfg.manualPayment ?? {};

  if (loading) return <div className="rounded-xl border p-6">Loading payment details...</div>;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
      <div className="text-lg font-semibold">Pay via Telebirr / CBE or Redeem Access Code (Active Now)</div>
      {props.showGuideBanner && (
        <div className="rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-3 text-sm">
          Step 1: Transfer {priceEtb} ETB to the Telebirr or CBE account below. Step 2: Enter your
          Telebirr Transaction Number or CBE Transaction ID (or paste an Access Code) to unlock full
          access.
        </div>
      )}
      <div className="text-sm font-semibold">
        {tierLabel}: <span className="line-through text-slate-400">{regularEtb} ETB</span>{' '}
        <span className="font-bold">{priceEtb} ETB</span>
      </div>
      <div className="text-sm space-y-1">
        <div>
          Telebirr: {String(mp.telebirrNumber ?? '')} ({String(mp.telebirrName ?? '')})
          <button onClick={() => copy(String(mp.telebirrNumber ?? ''), 'telebirr')} className="ml-2 text-xs underline">
            {copied === 'telebirr' ? 'Copied!' : 'Copy'}
          </button>
        </div>
        <div>
          CBE: {String(mp.cbeAccount ?? '')} ({String(mp.cbeName ?? '')})
          <button onClick={() => copy(String(mp.cbeAccount ?? ''), 'cbe')} className="ml-2 text-xs underline">
            {copied === 'cbe' ? 'Copied!' : 'Copy'}
          </button>
        </div>
        <div className="rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-3 text-sm">
          <div className="font-semibold">Need Help or Faster Verification? Message us on Telegram</div>
          <a
            href="https://t.me"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline"
          >
            Telegram Support: @Exit_pass
          </a>
          <p className="mt-1 text-[0.8125rem]">
            If you encounter any problem—or want faster verification—message us on Telegram (@Exit_pass)
            with a clear screenshot of your Telebirr/CBE receipt. You can also reach us there for 5+
            classmate group codes (169 ETB/student) or question feedback.
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <button onClick={() => setTab('ref')} className={`px-3 py-1 rounded ${tab === 'ref' ? 'bg-emerald-600 text-white' : 'border'}`}>
          Submit Transaction ID (Manual Payment)
        </button>
        <button onClick={() => setTab('code')} className={`px-3 py-1 rounded ${tab === 'code' ? 'bg-emerald-600 text-white' : 'border'}`}>
          Redeem Access Code
        </button>
      </div>
      {tab === 'code' ? (
        <div className="space-y-2">
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="EP-XXXX-XXXX" className="border p-2 w-full" />
          <button onClick={handleRedeem} className="bg-emerald-600 text-white px-4 py-2 rounded">Unlock Immediately</button>
        </div>
      ) : (
        <div className="space-y-2">
          <select value={method} onChange={(e) => setMethod(e.target.value as 'TELEBIRR' | 'CBE')} className="border p-2 w-full">
            <option value="TELEBIRR">TELEBIRR</option>
            <option value="CBE">CBE</option>
          </select>
          <label className="block space-y-1 text-sm font-medium text-slate-700">
            <span>
              {method === 'TELEBIRR'
                ? 'Telebirr Transaction Number / ID'
                : 'CBE Transaction ID / FT Reference'}
            </span>
            <input
              value={ref}
              onChange={(e) => setRef(e.target.value)}
              placeholder={
                method === 'TELEBIRR'
                  ? 'e.g., CE93ABC123 (from your Telebirr SMS/receipt)'
                  : 'e.g., FT26361XXXXX (from your CBE SMS/receipt)'
              }
              className="border p-2 w-full font-normal text-slate-900"
            />
          </label>
          <div className="rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-3 text-sm">
            Manual verification usually takes 1–3 hours between classes (late-night transfers are approved first
            thing in the morning). Nothing is wrong while your Transaction ID is pending—your payment is completely safe.
          </div>
          <button onClick={handleSubmit} className="bg-emerald-600 text-white px-4 py-2 rounded">Submit Transaction ID</button>
        </div>
      )}
      {message && <div className="text-sm">{message}</div>}
    </div>
  );
}
