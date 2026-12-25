import type { PaymentService, VerifyPaymentResult } from '@exit-pass/api/payments';
import type {
  ReconciliationOrderRecord,
  ReconciliationRepository,
} from './reconciliation-repository.ts';

export const PAYMENT_RECONCILIATION_QUEUE = 'payment-reconciliation' as const;
export const PAYMENT_RECONCILIATION_CRON = '*/2 * * * *' as const;
export const DEFAULT_STALE_PENDING_AGE_MS = 5 * 60 * 1000;
export const DEFAULT_RECONCILE_BATCH_SIZE = 100;

export interface ReconciliationLogger {
  info(payload: Record<string, unknown>, message?: string): void;
  warn(payload: Record<string, unknown>, message?: string): void;
  error(payload: Record<string, unknown>, message?: string): void;
}

export interface ReconciliationRunSummary {
  readonly staleChecked: number;
  readonly expiredChecked: number;
  readonly activated: number;
  readonly failed: number;
  readonly disputed: number;
  readonly expired: number;
  readonly deferred: number;
  readonly errors: number;
}

export interface PaymentReconciliationService {
  runOnce(): Promise<ReconciliationRunSummary>;
}

export interface PaymentReconciliationServiceDeps {
  readonly repository: ReconciliationRepository;
  readonly paymentService: Pick<PaymentService, 'verifyAndProcessPayment'>;
  readonly logger?: ReconciliationLogger | undefined;
  readonly now?: (() => Date) | undefined;
  readonly staleAgeMs?: number | undefined;
  readonly batchSize?: number | undefined;
}

interface MutableSummary {
  staleChecked: number;
  expiredChecked: number;
  activated: number;
  failed: number;
  disputed: number;
  expired: number;
  deferred: number;
  errors: number;
}

/**
 * Reconciles stale `PENDING` Chapa orders (> 5m old) and expires abandoned orders (> 24h old)
 * per `docs/05_API_AND_PAYMENT_SPEC.md` §4.2 (`FR-012`, `BR-002`).
 */
export function createPaymentReconciliationService(
  deps: PaymentReconciliationServiceDeps,
): PaymentReconciliationService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const staleAgeMs = deps.staleAgeMs ?? DEFAULT_STALE_PENDING_AGE_MS;
  const batchSize = deps.batchSize ?? DEFAULT_RECONCILE_BATCH_SIZE;

  async function processStaleOrder(
    order: ReconciliationOrderRecord,
    summary: MutableSummary,
  ): Promise<void> {
    for (const payment of order.initiatedPayments) {
      let result: VerifyPaymentResult;
      try {
        result = await deps.paymentService.verifyAndProcessPayment(payment.txRef, {
          existingTarget: payment,
        });
      } catch (err: unknown) {
        summary.errors += 1;
        deps.logger?.error(
          {
            event: 'reconciliation_stale_verify_error',
            orderId: order.orderId,
            txRef: payment.txRef,
            message: err instanceof Error ? err.message : 'Unknown error',
          },
          'reconciliation_stale_verify_error',
        );
        continue;
      }

      switch (result.outcome) {
        case 'activated':
          summary.activated += 1;
          return;
        case 'failed':
          summary.failed += 1;
          return;
        case 'disputed':
          summary.disputed += 1;
          return;
        case 'already_processed':
          return;
        case 'pending':
        case 'verification_deferred':
          summary.deferred += 1;
          break;
        case 'not_live':
          summary.deferred += 1;
          break;
        case 'not_found':
          break;
      }
    }
  }

  async function processExpiredOrder(
    order: ReconciliationOrderRecord,
    summary: MutableSummary,
  ): Promise<void> {
    let shouldExpire = true;
    let orderTerminal = false;

    for (const payment of order.initiatedPayments) {
      let result: VerifyPaymentResult;
      try {
        result = await deps.paymentService.verifyAndProcessPayment(payment.txRef, {
          existingTarget: payment,
        });
      } catch (err: unknown) {
        summary.errors += 1;
        shouldExpire = false;
        deps.logger?.error(
          {
            event: 'reconciliation_expired_verify_error',
            orderId: order.orderId,
            txRef: payment.txRef,
            message: err instanceof Error ? err.message : 'Unknown error',
          },
          'reconciliation_expired_verify_error',
        );
        continue;
      }

      switch (result.outcome) {
        case 'activated':
          summary.activated += 1;
          orderTerminal = true;
          shouldExpire = false;
          break;
        case 'failed':
          summary.failed += 1;
          orderTerminal = true;
          shouldExpire = false;
          break;
        case 'disputed':
          summary.disputed += 1;
          orderTerminal = true;
          shouldExpire = false;
          break;
        case 'already_processed':
          orderTerminal = true;
          shouldExpire = false;
          break;
        case 'not_live':
          shouldExpire = false;
          summary.deferred += 1;
          break;
        case 'pending':
        case 'not_found':
          break;
        case 'verification_deferred':
          if (result.deferredReason !== 'NOT_FOUND') {
            shouldExpire = false;
            summary.deferred += 1;
          }
          break;
      }

      if (orderTerminal) {
        break;
      }
    }

    if (!orderTerminal && shouldExpire) {
      const transitioned = await deps.repository.expirePendingOrder(order.orderId);
      if (transitioned) {
        summary.expired += 1;
        deps.logger?.info(
          {
            event: 'reconciliation_order_expired',
            orderId: order.orderId,
          },
          'reconciliation_order_expired',
        );
      }
    }
  }

  return {
    async runOnce(): Promise<ReconciliationRunSummary> {
      const now = nowFn();
      const staleBefore = new Date(now.getTime() - staleAgeMs);

      const summary: MutableSummary = {
        staleChecked: 0,
        expiredChecked: 0,
        activated: 0,
        failed: 0,
        disputed: 0,
        expired: 0,
        deferred: 0,
        errors: 0,
      };

      const staleOrders = await deps.repository.findStalePendingOrders({
        staleBefore,
        now,
        limit: batchSize,
      });
      summary.staleChecked = staleOrders.length;

      for (const order of staleOrders) {
        await processStaleOrder(order, summary);
      }

      const expiredOrders = await deps.repository.findExpiredPendingOrders({
        now,
        limit: batchSize,
      });
      summary.expiredChecked = expiredOrders.length;

      for (const order of expiredOrders) {
        await processExpiredOrder(order, summary);
      }

      deps.logger?.info(
        {
          event: 'reconciliation_run_completed',
          ...summary,
        },
        'reconciliation_run_completed',
      );

      return { ...summary };
    },
  };
}
