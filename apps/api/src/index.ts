import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp, type ApiAppInstance } from './app.ts';
import { createPrismaAdminCatalogRepository } from './admin/admin-catalog-repository.ts';
import { createAdminCatalogService } from './admin/admin-catalog-service.ts';
import { createPrismaAdminContentRepository } from './admin/admin-content-repository.ts';
import { createAdminContentService } from './admin/admin-content-service.ts';
import { createPrismaAdminOrderRepository } from './admin/admin-order-repository.ts';
import { createAdminOrderService } from './admin/admin-order-service.ts';
import { createPrismaQuestionRepository } from './content/question-repository.ts';
import { createQuestionService } from './content/question-service.ts';
import { createPrismaAuthSessionRepository } from './auth/auth-repository.ts';
import { createMockEmailGateway, createSmtpEmailGateway } from './auth/email-gateway.ts';
import { createPasswordLoginService } from './auth/login-service.ts';
import {
  createPrismaOtpAccountLookupRepository,
  createPrismaOtpChallengeRepository,
} from './auth/otp-repository.ts';
import { createOtpChallengeService } from './auth/otp-service.ts';
import { createOtpVerifyService } from './auth/otp-verify-service.ts';
import { createAuthSessionService } from './auth/session-service.ts';
import { createMockSmsGateway, createSmsEthiopiaGateway } from './auth/sms-gateway.ts';
import { createTokenService } from './auth/token-service.ts';
import { createPrismaCatalogRepository } from './catalog/catalog-repository.ts';
import { createCatalogService } from './catalog/catalog-service.ts';
import { loadApiConfig, DEV_ONLY_OFFLINE_PACK_MASTER_KEY } from './config.ts';
import { createDatabaseHealthCheck, createPrismaClient } from './db.ts';
import { createPrismaEntitlementRepository } from './entitlements/entitlement-repository.ts';
import { createEntitlementService } from './entitlements/entitlement-service.ts';
import { createPrismaExamRepository } from './exams/exam-repository.ts';
import { createExamService } from './exams/exam-service.ts';
import { createLogger } from './observability/logger.ts';
import {
  createLocalFilesystemOfflinePackObjectStore,
  createOfflinePackService,
  createPrismaOfflinePackRepository,
  createS3OfflinePackObjectStore,
} from './offline-packs/index.ts';
import { createPrismaOrderRepository } from './orders/order-repository.ts';
import { createOrderService } from './orders/order-service.ts';
import { createChapaHttpGateway, createMockChapaGateway } from './payments/chapa-gateway.ts';
import { createPrismaPaymentRepository } from './payments/payment-repository.ts';
import { createPaymentService } from './payments/payment-service.ts';
import { createPrismaProfileRepository } from './profile/profile-repository.ts';
import { createProfileService } from './profile/profile-service.ts';
import { createPrismaReadinessRepository } from './readiness/readiness-repository.ts';
import { createReadinessService } from './readiness/readiness-service.ts';
import { createPrismaSyncRepository, createSyncService } from './sync/index.ts';

export const PACKAGE_NAME = 'api' as const;

export { buildApp, type ApiAppInstance } from './app.ts';
export { loadApiConfig, type ApiConfig } from './config.ts';
export { createDatabaseHealthCheck, createPrismaClient } from './db.ts';

export interface StartedApiServer {
  readonly app: ApiAppInstance;
  stop(): Promise<void>;
}

export async function startApiServer(): Promise<StartedApiServer> {
  await import('dotenv/config');
  const config = loadApiConfig();
  const prisma = createPrismaClient(config.databaseUrl);
  await prisma.$connect();

  const logger = createLogger(undefined, config.logLevel);
  const smsGateway =
    config.smsProvider === 'smsethiopia'
      ? createSmsEthiopiaGateway({
          apiKey: config.smsEthiopiaApiKey ?? '',
          baseUrl: config.smsEthiopiaBaseUrl,
          timeoutMs: config.smsTimeoutMs,
          logger,
        })
      : createMockSmsGateway({ logger });
  const emailGateway =
    config.emailProvider === 'smtp'
      ? createSmtpEmailGateway({
          host: config.smtpHost ?? '',
          port: config.smtpPort,
          secure: config.smtpSecure,
          user: config.smtpUser ?? '',
          pass: config.smtpPass ?? '',
          from: config.smtpFrom ?? '',
          logger,
        })
      : createMockEmailGateway({ logger });
  const otpRepository = createPrismaOtpChallengeRepository(prisma);
  const otpAccountLookup = createPrismaOtpAccountLookupRepository(prisma);
  const authSessionRepository = createPrismaAuthSessionRepository(prisma);
  const tokenService = createTokenService({
    jwtSecret: config.jwtSecret,
    accessTokenTtlSec: config.accessTokenTtlSec,
    refreshTokenTtlSec: config.refreshTokenTtlSec,
  });
  const otpService = createOtpChallengeService({
    repository: otpRepository,
    smsGateway,
    emailGateway,
    accountLookup: otpAccountLookup,
    authSignupOtpChannel: config.authSignupOtpChannel,
    authRecoveryOtpChannel: config.authRecoveryOtpChannel,
    otpHashPepper: config.otpHashPepper,
    otpTtlSec: config.otpTtlSec,
    resendCooldownSec: config.otpCooldownSec,
    logger,
  });
  const otpVerifyService = createOtpVerifyService({
    otpRepository,
    authSessionRepository,
    tokenService,
    otpHashPepper: config.otpHashPepper,
    logger,
  });
  const loginService = createPasswordLoginService({
    repository: authSessionRepository,
    tokenService,
    otpHashPepper: config.otpHashPepper,
    logger,
  });
  const sessionService = createAuthSessionService({
    repository: authSessionRepository,
    tokenService,
    otpHashPepper: config.otpHashPepper,
    logger,
  });
  const catalogRepository = createPrismaCatalogRepository(prisma);
  const catalogService = createCatalogService({
    repository: catalogRepository,
    otpHashPepper: config.otpHashPepper,
  });
  const profileRepository = createPrismaProfileRepository(prisma);
  const profileService = createProfileService({
    repository: profileRepository,
    logger,
  });
  const readinessRepository = createPrismaReadinessRepository(prisma);
  const readinessService = createReadinessService({
    repository: readinessRepository,
    logger,
  });
  const examRepository = createPrismaExamRepository(prisma);
  const examService = createExamService({
    repository: examRepository,
    logger,
  });
  const entitlementRepository = createPrismaEntitlementRepository(prisma);
  const entitlementService = createEntitlementService({
    repository: entitlementRepository,
    logger,
  });
  const orderRepository = createPrismaOrderRepository(prisma);
  const orderService = createOrderService({
    repository: orderRepository,
    logger,
  });
  if (config.nodeEnv === 'production' && config.chapaSecretKey === undefined) {
    throw new Error('CHAPA_SECRET_KEY is required in production');
  }
  if (config.nodeEnv === 'production' && config.chapaWebhookSecret === undefined) {
    throw new Error('CHAPA_WEBHOOK_SECRET is required in production');
  }
  if (config.nodeEnv === 'production' && config.offlinePackMasterKey === undefined) {
    throw new Error('OFFLINE_PACK_MASTER_KEY is required in production');
  }
  const offlinePackMasterKey = config.offlinePackMasterKey ?? DEV_ONLY_OFFLINE_PACK_MASTER_KEY;
  const offlinePackObjectStore =
    config.offlinePackStorageMode === 's3'
      ? (() => {
          if (
            config.s3Endpoint === undefined ||
            config.s3Region === undefined ||
            config.s3Bucket === undefined ||
            config.s3AccessKeyId === undefined ||
            config.s3SecretAccessKey === undefined
          ) {
            throw new Error(
              'S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required when OFFLINE_PACK_STORAGE_MODE=s3',
            );
          }
          return createS3OfflinePackObjectStore({
            endpoint: config.s3Endpoint,
            region: config.s3Region,
            bucket: config.s3Bucket,
            accessKeyId: config.s3AccessKeyId,
            secretAccessKey: config.s3SecretAccessKey,
          });
        })()
      : createLocalFilesystemOfflinePackObjectStore({
          baseDir: config.offlinePackStorageDir,
        });
  const offlinePackRepository = createPrismaOfflinePackRepository(prisma);
  const offlinePackService = createOfflinePackService({
    repository: offlinePackRepository,
    objectStore: offlinePackObjectStore,
    masterKey: offlinePackMasterKey,
    logger,
  });
  const chapaGateway =
    config.chapaSecretKey !== undefined
      ? createChapaHttpGateway({
          secretKey: config.chapaSecretKey,
          baseUrl: config.chapaBaseUrl,
          timeoutMs: config.chapaTimeoutMs,
          logger,
        })
      : createMockChapaGateway({ logger });
  const paymentRepository = createPrismaPaymentRepository(prisma);
  const paymentService = createPaymentService({
    repository: paymentRepository,
    chapaGateway,
    allowedReturnOrigins: config.corsAllowedOrigins,
    chapaWebhookSecret: config.chapaWebhookSecret,
    logger,
  });
  const syncRepository = createPrismaSyncRepository(prisma);
  const syncService = createSyncService({
    repository: syncRepository,
    logger,
  });
  const adminCatalogRepository = createPrismaAdminCatalogRepository(prisma);
  const adminCatalogService = createAdminCatalogService({
    repository: adminCatalogRepository,
    logger,
  });
  const questionRepository = createPrismaQuestionRepository(prisma);
  const questionService = createQuestionService({
    repository: questionRepository,
    logger,
  });
  const adminContentRepository = createPrismaAdminContentRepository(prisma);
  const adminContentService = createAdminContentService({
    repository: adminContentRepository,
    logger,
  });
  const adminOrderRepository = createPrismaAdminOrderRepository(prisma);
  const adminOrderService = createAdminOrderService({
    repository: adminOrderRepository,
    paymentService,
    logger,
  });

  const app = await buildApp({
    config,
    checkDbHealth: createDatabaseHealthCheck(prisma),
    logger,
    otpService,
    otpVerifyService,
    loginService,
    isDeviceActive: authSessionRepository.isDeviceActive,
    sessionService,
    tokenService,
    catalogService,
    profileService,
    readinessService,
    examService,
    entitlementService,
    orderService,
    paymentService,
    offlinePackService,
    syncService,
    adminCatalogService,
    questionService,
    adminContentService,
    adminOrderService,
  });

  await app.listen({ port: config.port, host: config.host });

  let stopped = false;
  return {
    app,
    stop: async (): Promise<void> => {
      if (stopped) return;
      stopped = true;
      await app.close();
      await prisma.$disconnect();
    },
  };
}

const isMainModule =
  process.argv[1] !== undefined &&
  resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isMainModule) {
  startApiServer()
    .then((server) => {
      const shutdown = async (signal: string): Promise<void> => {
        server.app.log.info({ event: 'shutdown_signal', signal });
        await server.stop();
        process.exit(0);
      };
      process.once('SIGINT', () => {
        void shutdown('SIGINT');
      });
      process.once('SIGTERM', () => {
        void shutdown('SIGTERM');
      });
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error(
        JSON.stringify({
          service: 'exit-pass-api',
          level: 'fatal',
          event: 'api_boot_failed',
          message,
        }),
      );
      process.exit(1);
    });
}
