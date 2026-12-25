import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import type { PasswordLoginService } from './login-service.ts';
import type { VerifyOtpResult } from './otp-verify-service.ts';

interface PasswordLoginBody {
  readonly email: string;
  readonly password: string;
  readonly deviceFingerprint: string;
  readonly platformLabel: string;
  readonly checkoutOnly?: boolean | undefined;
}

const PASSWORD_LOGIN_BODY_SCHEMA = {
  type: 'object',
  required: ['email', 'password', 'deviceFingerprint', 'platformLabel'],
  additionalProperties: false,
  properties: {
    email: { type: 'string', minLength: 1, maxLength: 254 },
    password: { type: 'string', minLength: 1, maxLength: 128 },
    deviceFingerprint: { type: 'string', minLength: 1, maxLength: 128 },
    platformLabel: { type: 'string', minLength: 1, maxLength: 80 },
    checkoutOnly: { type: 'boolean' },
  },
} as const;

const PASSWORD_LOGIN_RESPONSE_SCHEMA = {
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

/** Registers password-based sign-in route bound strictly to the user's single registered device. */
export function registerLoginRoutes(app: ApiAppInstance, loginService: PasswordLoginService): void {
  app.post<{ Body: PasswordLoginBody }>(
    '/v1/auth/login',
    {
      schema: {
        body: PASSWORD_LOGIN_BODY_SCHEMA,
        response: {
          200: PASSWORD_LOGIN_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: PasswordLoginBody }>,
      reply: FastifyReply,
    ): Promise<VerifyOtpResult> => {
      const result = await loginService.loginWithPassword({
        ...(request.body.email !== undefined ? { email: request.body.email } : {}),
        password: request.body.password,
        deviceFingerprint: request.body.deviceFingerprint,
        platformLabel: request.body.platformLabel,
        clientIp: request.ip,
        checkoutOnly: request.body.checkoutOnly,
      });
      void reply.code(200);
      return result;
    },
  );
}
