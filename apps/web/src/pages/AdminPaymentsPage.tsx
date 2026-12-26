import { useEffect, useState } from 'react';
import {
  approveManualPayment,
  generateSeatCodes,
  listPendingManualPayments,
  rejectManualPayment,
} from '../lib/api-client.ts';

export function AdminPaymentsPage(props: { withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T> }) {
  const [payments, setPayments] = useState<unknown[]>([]);
  const [count, setCount] = useState<number>(10);
  const [codes, setCodes] = useState<string[]>([]);

  async function load() {
    const res: unknown = await props.withTokenRefresh((t) => listPendingManualPayments(t));
    setPayments(res?.payments ?? []);
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleApprove(id: string) {
    await props.withTokenRefresh((t) => approveManualPayment(t, id));
    await load();
  }

  async function handleReject(id: string) {
    await props.withTokenRefresh((t) => rejectManualPayment(t, id));
    await load();
  }

  async function handleGenerate() {
    const res: unknown = await props.withTokenRefresh((t) =>
      generateSeatCodes(t, { count }),
    );
    setCodes(res?.codes ?? []);
  }

  return (
    <div className="space-y-6">
      <section>
        <h2>Pending Transfers</h2>
        {payments.map((p: unknown) => (
          <div key={p.id} className="border p-3">
            <div>{p.user?.email} {p.user?.fullName}</div>
            <div>{p.method} {p.amount} {p.transactionRef}</div>
            <button onClick={() => handleApprove(p.id)}>Approve</button>
            <button onClick={() => handleReject(p.id)}>Reject</button>
          </div>
        ))}
      </section>
      <section>
        <h2>Generate Codes</h2>
        <input type="number" value={count} onChange={(e) => setCount(Number(e.target.value))} min={1} max={50} />
        <button onClick={handleGenerate}>Generate Codes</button>
        <div>{codes.join(', ')}</div>
      </section>
    </div>
  );
}
