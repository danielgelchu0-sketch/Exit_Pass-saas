import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import {
  type AdminPaymentStats,
  ClientRequestError,
  approveManualPayment,
  generateSeatCodes,
  getAdminPaymentStats,
  listPendingManualPayments,
  rejectManualPayment,
} from '../lib/api-client.ts';

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ClientRequestError && err.userMessage.trim().length > 0) {
    return err.userMessage;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return fallback;
}

interface AdminPaymentUser {
  readonly email?: string | null;
  readonly fullName?: string | null;
  readonly displayName?: string | null;
}

interface AdminPaymentOrder {
  readonly id?: string | null;
  readonly userId?: string | null;
  readonly totalAmountMinor?: number | null;
  readonly status?: string | null;
  readonly user?: AdminPaymentUser | null;
}

interface AdminPayment {
  readonly id: string;
  readonly user?: AdminPaymentUser | null;
  readonly method?: string | null;
  readonly amount?: number | string | null;
  readonly transactionRef?: string | null;
  readonly txRef?: string | null;
  readonly paymentChannel?: string | null;
  readonly expectedAmountMinor?: number | null;
  readonly createdAt?: string | null;
  readonly order?: AdminPaymentOrder | null;
}

function getUserName(payment: AdminPayment): string {
  const user = payment.user ?? payment.order?.user ?? null;
  return (
    user?.fullName ??
    user?.displayName ??
    user?.email ??
    payment.order?.userId ??
    'Unknown learner'
  );
}

function getUserEmail(payment: AdminPayment): string | null {
  const user = payment.user ?? payment.order?.user ?? null;
  const email = user?.email?.trim();
  return email && email.length > 0 ? email : null;
}

function getMethod(payment: AdminPayment): string {
  return payment.paymentChannel ?? payment.method ?? 'UNKNOWN';
}

function getReference(payment: AdminPayment): string {
  return payment.transactionRef ?? payment.txRef ?? '—';
}

function formatAmount(payment: AdminPayment): string {
  if (payment.expectedAmountMinor !== null && payment.expectedAmountMinor !== undefined) {
    return `${(payment.expectedAmountMinor / 100).toFixed(2)} ETB`;
  }
  if (typeof payment.amount === 'number') {
    return `${payment.amount.toFixed(2)} ETB`;
  }
  if (payment.amount !== null && payment.amount !== undefined) {
    return String(payment.amount);
  }
  return '—';
}

export function AdminPaymentsPage(props: { withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T> }) {
  const [payments, setPayments] = useState<AdminPayment[]>([]);
  const [stats, setStats] = useState<AdminPaymentStats | null>(null);
  const [count, setCount] = useState<number>(10);
  const [codes, setCodes] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load(): Promise<void> {
    setLoading(true);
    try {
      const [pendingRes, statsRes] = await props.withTokenRefresh((t) =>
        Promise.all([listPendingManualPayments(t), getAdminPaymentStats(t)]),
      );
      setPayments((pendingRes as { payments?: AdminPayment[] } | null)?.payments ?? []);
      setStats(statsRes ?? null);
      setError(null);
    } catch (err: unknown) {
      setError(extractErrorMessage(err, 'Could not load pending manual payments.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleApprove(payment: AdminPayment): Promise<void> {
    setBusyId(payment.id);
    setError(null);
    setNotice(null);
    try {
      await props.withTokenRefresh((t) => approveManualPayment(t, payment.id));
      setNotice('Payment approved and learner access activated.');
      await load();
    } catch (err: unknown) {
      setError(extractErrorMessage(err, 'Could not approve this payment.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(payment: AdminPayment): Promise<void> {
    setBusyId(payment.id);
    setError(null);
    setNotice(null);
    try {
      await props.withTokenRefresh((t) => rejectManualPayment(t, payment.id));
      setNotice('Payment rejected.');
      await load();
    } catch (err: unknown) {
      setError(extractErrorMessage(err, 'Could not reject this payment.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleGenerate(): Promise<void> {
    setBusyId('generate');
    setError(null);
    setNotice(null);
    try {
      const res = (await props.withTokenRefresh((t) => generateSeatCodes(t, { count }))) as
        | { codes?: string[] }
        | null;
      const generated = res?.codes ?? [];
      setCodes(generated);
      setNotice(`Generated ${generated.length} seat code(s).`);
    } catch (err: unknown) {
      setError(extractErrorMessage(err, 'Could not generate seat codes.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a
          href="/admin"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>← Back to Operator Console</span>
        </a>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw
            className={`h-4 w-4 shrink-0 ${loading ? 'animate-spin' : ''}`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      <header className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">Manual Payments &amp; Vouchers</h1>
        <p className="mt-1 text-sm text-slate-600">
          Review pending Telebirr/CBE transfers, approve them to activate access, reject invalid
          submissions, and generate one-time seat codes for learners.
        </p>
      </header>

      <section aria-label="Platform Metrics" className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Platform Metrics
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Registered Learners', value: stats?.totalLearners ?? 0 },
            { label: 'Active Paid Passes', value: stats?.activePaidPasses ?? 0 },
            { label: 'Pending Verifications', value: stats?.pendingManualPayments ?? 0 },
            { label: 'Exams Taken', value: stats?.totalExamAttempts ?? 0 },
          ].map((metric) => (
            <div
              key={metric.label}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <p className="text-xs font-medium text-slate-600">{metric.label}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {loading && stats === null ? '—' : metric.value.toLocaleString()}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-slate-50 p-5 shadow-sm space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          How Admin Verification &amp; Voucher Codes Work
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 text-sm text-slate-700">
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <p className="font-semibold text-slate-900">Pending Transfers</p>
            <p className="mt-1">
              Compare the student&apos;s Transaction ID and ETB amount against your Telebirr or CBE
              SMS on your phone, then click <strong>Approve</strong> to unlock their account
              immediately (or <strong>Reject</strong> if invalid).
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3.5">
            <p className="font-semibold text-slate-900">Generate Codes</p>
            <p className="mt-1">
              Create single-use <code className="font-mono text-xs">EP-XXXX-XXXX</code> voucher codes
              for students paying in cash, via Telegram (<span className="font-medium">@Exit_pass</span>),
              or in 5+ student group bundles (<span className="font-medium">169 ETB/student</span>).
              Copy and send one code per student.
            </p>
          </div>
        </div>
      </section>

      {error !== null && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {notice !== null && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Pending Transfers</h2>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-600">
            {payments.length} pending
          </span>
        </div>
        {loading ? (
          <p className="mt-4 text-sm text-slate-500">Loading pending payments...</p>
        ) : payments.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No pending manual payments right now.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {payments.map((payment) => {
              const method = getMethod(payment);
              const reference = getReference(payment);
              const userName = getUserName(payment);
              const studentEmail = getUserEmail(payment);
              return (
                <li
                  key={payment.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold text-slate-900">
                        {userName}
                        {studentEmail !== null && studentEmail !== userName ? (
                          <span className="ml-2 font-normal text-slate-600">
                            ({studentEmail})
                          </span>
                        ) : null}
                      </p>
                      <p className="text-sm text-slate-600">
                        <span className="font-semibold text-slate-800">{method}</span> ·{' '}
                        <span className="font-semibold text-slate-800">{formatAmount(payment)}</span>{' '}
                        · Transaction ID:{' '}
                        <span className="font-mono font-semibold text-slate-900">{reference}</span>
                      </p>
                      {payment.createdAt !== null && payment.createdAt !== undefined ? (
                        <p className="text-xs text-slate-500">
                          Submitted: {new Date(payment.createdAt).toLocaleString()}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyId === payment.id}
                        onClick={() => void handleApprove(payment)}
                        className="inline-flex min-h-[40px] items-center rounded-md bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {busyId === payment.id ? 'Processing...' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === payment.id}
                        onClick={() => void handleReject(payment)}
                        className="inline-flex min-h-[40px] items-center rounded-md border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Generate Codes</h2>
        <p className="mt-1 text-sm text-slate-600">
          Create one-time access codes for learners. Codes are shown after generation.
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block w-full space-y-1 text-sm font-medium text-slate-700 sm:max-w-[220px]">
            <span>Number of codes</span>
            <input
              type="number"
              min={1}
              max={50}
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </label>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={busyId === 'generate'}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${busyId === 'generate' ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{busyId === 'generate' ? 'Generating...' : 'Generate Codes'}</span>
          </button>
        </div>
        {codes.length > 0 && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-sm font-semibold text-emerald-900">Generated seat codes</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {codes.map((code) => (
                <li
                  key={code}
                  className="rounded border border-emerald-300 bg-white px-3 py-1.5 font-mono text-sm text-emerald-900"
                >
                  {code}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
