import { useEffect, useState } from 'react';
import { getPaymentConfig, redeemSeatCode, submitManualPayment } from '../lib/api-client.ts';

export function ManualPaymentPanel(props: {
  withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  disciplineId?: string;
  examCount?: number;
  onUnlocked?: () => void;
}) {
  const [config, setConfig] = useState<unknown>(null);
  const [tab, setTab] = useState<'code' | 'ref'>('code');
  const [code, setCode] = useState('');
  const [method, setMethod] = useState<'TELEBIRR' | 'CBE'>('TELEBIRR');
  const [ref, setRef] = useState('');
  const [amount, setAmount] = useState<number>(129);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void getPaymentConfig().then((c: unknown) => setConfig(c));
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
      await props.withTokenRefresh((token) => submitManualPayment(token, {
        disciplineId: props.disciplineId,
        method,
        transactionRef: ref,
        amountEtb: amount,
      }));
      setMessage('Reference Submitted — verified within 15–60 minutes');
    } catch {
      setMessage('Duplicate or invalid reference');
    }
  }

  const mp = config?.manualPayment ?? {};

  return (
    <div className="rounded-xl border p-4 space-y-4">
      <div className="text-sm">
        <div>Telebirr: {mp.telebirrNumber} ({mp.telebirrName})</div>
        <div>CBE: {mp.cbeAccount} ({mp.cbeName})</div>
        <a href={mp.supportTelegram}>Support</a>
      </div>
      <div className="flex gap-2">
        <button onClick={() => setTab('code')}>Redeem Access Code</button>
        <button onClick={() => setTab('ref')}>Submit Reference</button>
      </div>
      {tab === 'code' ? (
        <div className="space-y-2">
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="EP-XXXX-XXXX" />
          <button onClick={handleRedeem}>Unlock Immediately</button>
        </div>
      ) : (
        <div className="space-y-2">
          <select value={method} onChange={(e) => setMethod(e.target.value as 'TELEBIRR' | 'CBE')}>
            <option value="TELEBIRR">TELEBIRR</option>
            <option value="CBE">CBE</option>
          </select>
          <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Transaction reference" />
          <button onClick={handleSubmit}>Submit for Verification</button>
        </div>
      )}
      {message && <div className="text-sm">{message}</div>}
      <div className="text-xs">
        <div>MoE Blueprint-weighted domains</div>
        <div>17,730+ questions with step-by-step explanations</div>
        <div>Pass-readiness analytics</div>
        <div>Fast mobile PWA</div>
      </div>
    </div>
  );
}
