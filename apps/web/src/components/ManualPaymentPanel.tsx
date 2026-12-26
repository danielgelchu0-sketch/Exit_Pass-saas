import { useEffect, useState } from 'react';
import { getPaymentConfig, redeemSeatCode, submitManualPayment } from '../lib/api-client.ts';

export function ManualPaymentPanel(props: {
  withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  disciplineId?: string;
  examCount?: number;
  onUnlocked?: () => void;
}) {
  const [config, setConfig] = useState<unknown>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [tab, setTab] = useState<'code' | 'ref'>('code');
  const [code, setCode] = useState('');
  const [method, setMethod] = useState<'TELEBIRR' | 'CBE'>('TELEBIRR');
  const [ref, setRef] = useState('');
  const [amount, setAmount] = useState<number>(129);
  const [message, setMessage] = useState<string | null>(null);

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

  useEffect(() => {
    const n = props.examCount ?? 0;
    setAmount(n >= 10 ? 249 : n >= 4 ? 199 : 129);
  }, [props.examCount]);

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
          amountEtb: amount,
        } as never),
      );
      setMessage('Reference Submitted — verified within 15–60 minutes');
    } catch {
      setMessage('Duplicate or invalid reference');
    }
  }

  const cfg = (config ?? {}) as { manualPayment?: Record<string, unknown> };
  const mp = cfg.manualPayment ?? {};

  if (loading) return <div className="rounded-xl border p-6">Loading payment details...</div>;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
      <div className="text-sm space-y-1">
        <div>Telebirr: {String(mp.telebirrNumber ?? '')} ({String(mp.telebirrName ?? '')})</div>
        <div>CBE: {String(mp.cbeAccount ?? '')} ({String(mp.cbeName ?? '')})</div>
        <a href={`https://t.me${String(mp.supportTelegram ?? "").replace(/^@/, "")}`}>Support ({String(mp.supportTelegram ?? "")})</a>
      </div>
      <div className="flex gap-2">
        <button onClick={() => setTab('code')} className="px-3 py-1 border rounded">Redeem Access Code</button>
        <button onClick={() => setTab('ref')} className="px-3 py-1 border rounded">Submit Reference</button>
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
          <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Transaction reference" className="border p-2 w-full" />
          <button onClick={handleSubmit} className="bg-emerald-600 text-white px-4 py-2 rounded">Submit for Verification</button>
        </div>
      )}
      {message && <div className="text-sm">{message}</div>}
      <div className="text-xs text-slate-500">
        <div>MoE Blueprint-weighted domains</div>
        <div>17,730+ questions with step-by-step explanations</div>
        <div>Pass-readiness analytics</div>
        <div>Fast mobile PWA</div>
      </div>
    </div>
  );
}
