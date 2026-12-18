import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import type { OtpPurpose } from './otp-repository.ts';
import type { OtpChallengeService, RequestOtpResult } from './otp-service.ts';
import type { OtpVerifyService, VerifyOtpResult } from './otp-verify-service.ts';

interface OtpRequestBody {
  readonly phone: string;
  readonly consentAccepted: boolean;
  readonly email?: string | undefined;
  readonly purpose?: OtpPurpose | undefined;
}

interface OtpVerifyBody {
  readonly challengeId: string;
  readonly code: string;
  readonly deviceFingerprint: string;
  readonly platformLabel: string;
  readonly password?: string;
  readonly transferDevice?: boolean;
}

const OTP_REQUEST_BODY_SCHEMA = {
  type: 'object',
  required: ['phone', 'consentAccepted'],
  additionalProperties: false,
  properties: {
    phone: { type: 'string', minLength: 1, maxLength: 32 },
    consentAccepted: { type: 'boolean' },
    email: { type: 'string', maxLength: 254 },
    purpose: { type: 'string', enum: ['signup', 'signup_phone', 'recover', 'delete'] },
  },
} as const;

const OTP_REQUEST_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['challengeId', 'expiresAt', 'resendAfterSec', 'channel', 'destinationHint'],
  properties: {
    challengeId: { type: 'string' },
    expiresAt: { type: 'string' },
    resendAfterSec: { type: 'number' },
    channel: { type: 'string', enum: ['SMS', 'EMAIL'] },
    destinationHint: { type: 'string' },
  },
} as const;

const OTP_VERIFY_BODY_SCHEMA = {
  type: 'object',
  required: ['challengeId', 'code', 'deviceFingerprint', 'platformLabel'],
  additionalProperties: false,
  properties: {
    challengeId: { type: 'string', minLength: 1, maxLength: 64 },
    code: { type: 'string', minLength: 1, maxLength: 16 },
    deviceFingerprint: { type: 'string', minLength: 1, maxLength: 128 },
    platformLabel: { type: 'string', minLength: 1, maxLength: 80 },
    password: { type: 'string', minLength: 1, maxLength: 128 },
    transferDevice: { type: 'boolean' },
  },
} as const;

const OTP_EMAIL_VERIFY_BODY_SCHEMA = {
  type: 'object',
  required: ['challengeId', 'code'],
  additionalProperties: false,
  properties: {
    challengeId: { type: 'string', minLength: 1, maxLength: 64 },
    code: { type: 'string', minLength: 1, maxLength: 16 },
  },
} as const;

const OTP_VERIFY_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['accessToken', 'refreshToken', 'user'],
  properties: {
    accessToken: { type: 'string' },
    refreshToken: { type: 'string' },
    user: {
      type: 'object',
      required: [
        'id',
        'role',
        'status',
        'displayName',
        'disciplineId',
        'institutionId',
        'freeMocksUsed',
        'dataSaverPref',
        'phone',
      ],
      properties: {
        id: { type: 'string' },
        role: { type: 'string' },
        status: { type: 'string' },
        displayName: { type: ['string', 'null'] },
        disciplineId: { type: ['string', 'null'] },
        disciplineSelectedAt: { type: ['string', 'null'] },
        disciplineSwitchesUsed: { type: 'number' },
        institutionId: { type: ['string', 'null'] },
        freeMocksUsed: { type: 'number' },
        dataSaverPref: { type: 'boolean' },
        phone: { type: 'string' },
        email: { type: ['string', 'null'] },
        emailVerified: { type: 'boolean' },
      },
    },
  },
} as const;

export function registerOtpRoutes(
  app: ApiAppInstance,
  otpService: OtpChallengeService,
  otpVerifyService?: OtpVerifyService,
): void {
  app.post<{ Body: OtpRequestBody }>(
    '/v1/auth/otp/request',
    {
      schema: {
        body: OTP_REQUEST_BODY_SCHEMA,
        response: {
          202: OTP_REQUEST_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: OtpRequestBody }>,
      reply: FastifyReply,
    ): Promise<RequestOtpResult> => {
      const result = await otpService.requestOtp({
        phone: request.body.phone,
        consentAccepted: request.body.consentAccepted,
        clientIp: request.ip,
        ...(request.body.email !== undefined ? { email: request.body.email } : {}),
        ...(request.body.purpose !== undefined ? { purpose: request.body.purpose } : {}),
      });
      void reply.code(202);
      return result;
    },
  );

  if (otpVerifyService !== undefined) {
    app.post<{ Body: Pick<OtpVerifyBody, 'challengeId' | 'code'> }>(
      '/v1/auth/otp/verify-email',
      {
        schema: {
          body: OTP_EMAIL_VERIFY_BODY_SCHEMA,
          response: {
            200: {
              type: 'object',
              required: ['verified'],
              properties: { verified: { type: 'boolean', const: true } },
            },
          },
        },
      },
      async (
        request: FastifyRequest<{ Body: Pick<OtpVerifyBody, 'challengeId' | 'code'> }>,
        reply: FastifyReply,
      ): Promise<{ readonly verified: true }> => {
        const result = await otpVerifyService.verifySignupEmailOtp({
          challengeId: request.body.challengeId,
          code: request.body.code,
          clientIp: request.ip,
        });
        void reply.code(200);
        return result;
      },
    );

    app.post<{ Body: OtpVerifyBody }>(
      '/v1/auth/otp/verify',
      {
        schema: {
          body: OTP_VERIFY_BODY_SCHEMA,
          response: {
            200: OTP_VERIFY_RESPONSE_SCHEMA,
          },
        },
      },
      async (
        request: FastifyRequest<{ Body: OtpVerifyBody }>,
        reply: FastifyReply,
      ): Promise<VerifyOtpResult> => {
        const result = await otpVerifyService.verifyOtp({
          challengeId: request.body.challengeId,
          code: request.body.code,
          deviceFingerprint: request.body.deviceFingerprint,
          platformLabel: request.body.platformLabel,
          clientIp: request.ip,
          ...(request.body.password !== undefined ? { password: request.body.password } : {}),
          ...(request.body.transferDevice !== undefined
            ? { transferDevice: request.body.transferDevice }
            : {}),
        });
        void reply.code(200);
        return result;
      },
    );
  }
}
