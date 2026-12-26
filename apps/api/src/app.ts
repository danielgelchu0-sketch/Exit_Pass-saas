import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import type { Logger } from 'pino';
import { AppError, toErrorEnvelope } from '@exit-pass/shared';
import { registerAdminCatalogRoutes } from './admin/admin-catalog-routes.ts';
import type { AdminCatalogService } from './admin/admin-catalog-service.ts';
import { registerAdminContentRoutes } from './admin/admin-content-routes.ts';
import type { AdminContentService } from './admin/admin-content-service.ts';
import { registerAdminOrderRoutes } from './admin/admin-order-routes.ts';
import type { AdminOrderService } from './admin/admin-order-service.ts';
import type { QuestionService } from './content/question-service.ts';
import { authenticateRequest } from './auth/auth-guard.ts';
import { registerLoginRoutes } from './auth/login-routes.ts';
import type { PasswordLoginService } from './auth/login-service.ts';
import { registerOtpRoutes } from './auth/otp-routes.ts';
import type { OtpChallengeService } from './auth/otp-service.ts';
import type { OtpVerifyService } from './auth/otp-verify-service.ts';
import { registerSessionRoutes } from './auth/session-routes.ts';
import type { AuthSessionService } from './auth/session-service.ts';
import type { TokenService } from './auth/token-service.ts';
import { registerCatalogRoutes } from './catalog/catalog-routes.ts';
import type { CatalogService } from './catalog/catalog-service.ts';
import type { ApiConfig } from './config.ts';
import type { DatabaseHealthCheck } from './db.ts';
import { registerEntitlementRoutes } from './entitlements/entitlement-routes.ts';
import type { EntitlementService } from './entitlements/entitlement-service.ts';
import { registerExamRoutes } from './exams/exam-routes.ts';
import type { ExamService } from './exams/exam-service.ts';
import { createLogger } from './observability/logger.ts';
import { registerOrderRoutes } from './orders/order-routes.ts';
import type { OrderService } from './orders/order-service.ts';
import { registerOfflinePackRoutes } from './offline-packs/pack-routes.ts';
import type { OfflinePackService } from './offline-packs/pack-service.ts';
import { registerPaymentRoutes } from './payments/payment-routes.ts';
import { registerSeatCodeRoutes } from './payments/seat-code-routes.ts';
import { registerAdminSeatCodeRoutes } from './admin/admin-seat-code-routes.ts';
import type { SeatCodeRepository } from './payments/seat-code-repository.ts';
import type { ManualPaymentRepository } from './payments/manual-payment-repository.ts';
import { registerManualPaymentRoutes } from './payments/manual-payment-routes.ts';
import { registerPaymentsConfigRoutes } from './payments/payments-config-routes.ts';
import type { PaymentService } from './payments/payment-service.ts';
import { registerProfileRoutes } from './profile/profile-routes.ts';
import type { ProfileService } from './profile/profile-service.ts';
import { registerReadinessRoutes } from './readiness/readiness-routes.ts';
import type { ReadinessService } from './readiness/readiness-service.ts';
import { registerSyncRoutes } from './sync/sync-routes.ts';
import type { SyncService } from './sync/sync-service.ts';

export type ApiAppInstance = FastifyInstance<Server, IncomingMessage, ServerResponse, Logger>;

export interface BuildAppDeps {
  readonly config: ApiConfig;
  readonly checkDbHealth: DatabaseHealthCheck;
  readonly logger?: Logger | undefined;
  readonly otpService?: OtpChallengeService | undefined;
  readonly otpVerifyService?: OtpVerifyService | undefined;
  readonly loginService?: PasswordLoginService | undefined;
  readonly isDeviceActive?: ((deviceId: string, userId: string) => Promise<boolean>) | undefined;
  readonly sessionService?: AuthSessionService | undefined;
  readonly tokenService?: TokenService | undefined;
  readonly catalogService?: CatalogService | undefined;
  readonly profileService?: ProfileService | undefined;
  readonly readinessService?: ReadinessService | undefined;
  readonly examService?: ExamService | undefined;
  readonly entitlementService?: EntitlementService | undefined;
  readonly orderService?: OrderService | undefined;
  readonly paymentService?: PaymentService | undefined;
  readonly seatCodeRepository?: SeatCodeRepository | undefined;
  readonly manualPaymentRepository?: ManualPaymentRepository | undefined;
  readonly offlinePackService?: OfflinePackService | undefined;
  readonly syncService?: SyncService | undefined;
  readonly adminCatalogService?: AdminCatalogService | undefined;
  readonly questionService?: QuestionService | undefined;
  readonly adminContentService?: AdminContentService | undefined;
  readonly adminOrderService?: AdminOrderService | undefined;
}

export interface HealthResponse {
  readonly status: 'ok' | 'degraded';
  readonly db: 'ok' | 'error';
  readonly timestamp: string;
}

const HEALTH_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['status', 'db', 'timestamp'],
  properties: {
    status: { type: 'string', enum: ['ok', 'degraded'] },
    db: { type: 'string', enum: ['ok', 'error'] },
    timestamp: { type: 'string' },
  },
} as const;

export async function buildApp(deps: BuildAppDeps): Promise<ApiAppInstance> {
  const logger = deps.logger ?? createLogger(undefined, deps.config.logLevel);
  const app = Fastify<Server, IncomingMessage, ServerResponse, Logger>({
    loggerInstance: logger,
    requestIdHeader: 'x-request-id',
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'", ...deps.config.cspConnectSrc],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    },
    frameguard: { action: 'deny' },
    hsts:
      deps.config.nodeEnv === 'production'
        ? { maxAge: 31_536_000, includeSubDomains: true }
        : false,
  });

  const allowedOrigins = new Set(deps.config.corsAllowedOrigins);
  await app.register(cors, {
    origin: (origin, cb): void => {
      if (origin === undefined || allowedOrigins.has(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Request-Id'],
    credentials: false,
  });

  app.setErrorHandler(
    async (
      error: FastifyError | Error,
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<void> => {
      if (error instanceof AppError) {
        const retryAfterSec = error.details?.['retryAfterSec'];
        if (error.statusCode === 429 && typeof retryAfterSec === 'number') {
          void reply.header('Retry-After', String(retryAfterSec));
        }
        await reply.code(error.statusCode).send(toErrorEnvelope(error));
        return;
      }

      const maybeValidation = error as FastifyError;
      if (maybeValidation.validation !== undefined) {
        await reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid request',
          },
        });
        return;
      }

      request.log.error({ errName: error.name, message: error.message }, 'unhandled_api_error');
      await reply.code(500).send({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Internal server error',
        },
      });
    },
  );

  app.get(
    '/health',
    {
      schema: {
        response: {
          200: HEALTH_RESPONSE_SCHEMA,
          503: HEALTH_RESPONSE_SCHEMA,
        },
      },
    },
    async (_request: FastifyRequest, reply: FastifyReply): Promise<HealthResponse> => {
      const dbOk = await deps.checkDbHealth();
      const payload: HealthResponse = {
        status: dbOk ? 'ok' : 'degraded',
        db: dbOk ? 'ok' : 'error',
        timestamp: new Date().toISOString(),
      };
      if (!dbOk) {
        void reply.code(503);
      }
      return payload;
    },
  );

  app.get(
    '/ping',
    async (_request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      void reply.code(200).send({ ok: true });
    },
  );

  if (deps.isDeviceActive !== undefined && deps.tokenService !== undefined) {
    const checkDeviceActive = deps.isDeviceActive;
    const tokenService = deps.tokenService;
    app.addHook('preHandler', async (request: FastifyRequest): Promise<void> => {
      const authHeader = request.headers.authorization;
      if (typeof authHeader !== 'string' || !/^Bearer\s+\S+$/i.test(authHeader.trim())) {
        return;
      }
      const claims = authenticateRequest(request, tokenService);
      if (claims.scope === 'checkout_only') {
        return;
      }
      const active = await checkDeviceActive(claims.deviceId, claims.sub);
      if (!active) {
        throw new AppError(
          'UNAUTHORIZED',
          'This device session is no longer active. Sign in again or verify with SMS.',
        );
      }
    });
  }

  if (deps.otpService !== undefined) {
    registerOtpRoutes(app, deps.otpService, deps.otpVerifyService);
  }

  if (deps.loginService !== undefined) {
    registerLoginRoutes(app, deps.loginService);
  }

  if (deps.sessionService !== undefined && deps.tokenService !== undefined) {
    registerSessionRoutes(app, deps.sessionService, deps.tokenService);
  }

  if (deps.catalogService !== undefined) {
    registerCatalogRoutes(app, deps.catalogService, deps.tokenService);
  }

  if (deps.profileService !== undefined && deps.tokenService !== undefined) {
    registerProfileRoutes(app, deps.profileService, deps.tokenService);
  }

  if (deps.readinessService !== undefined && deps.tokenService !== undefined) {
    registerReadinessRoutes(app, deps.readinessService, deps.tokenService);
  }

  if (deps.examService !== undefined && deps.tokenService !== undefined) {
    registerExamRoutes(app, deps.examService, deps.tokenService);
  }

  if (deps.entitlementService !== undefined && deps.tokenService !== undefined) {
    registerEntitlementRoutes(app, deps.entitlementService, deps.tokenService);
  }

  if (deps.orderService !== undefined && deps.tokenService !== undefined) {
    registerOrderRoutes(app, deps.orderService, deps.tokenService);
  }

  if (deps.paymentService !== undefined) {
    await registerPaymentRoutes(app, deps.paymentService, deps.tokenService);
    if (deps.seatCodeRepository !== undefined && deps.tokenService !== undefined) {
      await registerSeatCodeRoutes(app, deps.seatCodeRepository, deps.tokenService);
      await registerAdminSeatCodeRoutes(app, deps.seatCodeRepository, deps.tokenService);
    }
    if (deps.manualPaymentRepository !== undefined && deps.tokenService !== undefined) {
      await registerManualPaymentRoutes(app, deps.manualPaymentRepository, deps.tokenService);
    }
    await registerPaymentsConfigRoutes(app, deps.config);
  }

  if (deps.offlinePackService !== undefined && deps.tokenService !== undefined) {
    registerOfflinePackRoutes(app, deps.offlinePackService, deps.tokenService);
  }

  if (deps.syncService !== undefined && deps.tokenService !== undefined) {
    registerSyncRoutes(app, deps.syncService, deps.tokenService);
  }

  if (deps.adminCatalogService !== undefined && deps.tokenService !== undefined) {
    registerAdminCatalogRoutes(app, deps.adminCatalogService, deps.tokenService);
  }

  if (
    (deps.questionService !== undefined || deps.adminContentService !== undefined) &&
    deps.tokenService !== undefined
  ) {
    registerAdminContentRoutes(app, {
      questionService: deps.questionService,
      adminContentService: deps.adminContentService,
      tokenService: deps.tokenService,
    });
  }

  if (deps.adminOrderService !== undefined && deps.tokenService !== undefined) {
    registerAdminOrderRoutes(app, deps.adminOrderService, deps.tokenService);
  }

  return app;
}
