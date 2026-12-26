import type { ApiAppInstance } from '../app.ts';
import type { ApiConfig } from '../config.ts';

export async function registerPaymentsConfigRoutes(app: ApiAppInstance, config: ApiConfig): Promise<void> {
  app.get('/v1/payments/config', async () => ({
    paymentsLive: config.paymentsLive,
    manualPayment: {
      telebirrNumber: config.manualTelebirrNumber ?? null,
      telebirrName: config.manualTelebirrName ?? null,
      cbeAccount: config.manualCbeAccount ?? null,
      cbeName: config.manualCbeName ?? null,
      supportTelegram: config.manualSupportTelegram ?? null,
    },
    pricingTiers: {
      flagship: { minExams: 10, priceEtb: 249, regularPriceEtb: 450 },
      standard: { minExams: 4, maxExams: 9, priceEtb: 199, regularPriceEtb: 350 },
      compact: { minExams: 1, maxExams: 3, priceEtb: 129, regularPriceEtb: 200 },
      groupBatch: { minSeats: 5, pricePerSeatEtb: 169 },
    },
  }));
}
