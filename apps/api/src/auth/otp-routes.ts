import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import type { OtpChallengeService, RequestOtpResult } from './otp-service.ts';

interface OtpRequestBody {
  readonly phone: string;
  readonly consentAccepted: boolean;
}

const OTP_REQUEST_BODY_SCHEMA = {
  type: 'object',
  required: ['phone', 'consentAccepted'],
  additionalProperties: false,
  properties: {
    phone: { type: 'string', minLength: 1, maxLength: 32 },
    consentAccepted: { type: 'boolean' },
  },
} as const;

const OTP_REQUEST_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['challengeId', 'expiresAt', 'resendAfterSec'],
  properties: {
    challengeId: { type: 'string' },
    expiresAt: { type: 'string' },
    resendAfterSec: { type: 'number' },
  },
} as const;

export function registerOtpRoutes(app: ApiAppInstance, otpService: OtpChallengeService): void {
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
      });
      void reply.code(202);
      return result;
    },
  );
}
