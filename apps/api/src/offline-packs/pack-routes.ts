import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type { IssuePackLeaseRepoResult } from './pack-repository.ts';
import type {
  ListOfflinePacksResult,
  OfflinePackService,
  RequestPackBuildResult,
} from './pack-service.ts';

interface ListPacksQuery {
  readonly disciplineId?: string | undefined;
}

interface PackParams {
  readonly packId: string;
}

interface IssueLeaseBody {
  readonly deviceId: string;
}

interface AdminBuildPackBody {
  readonly disciplineId: string;
}

const LIST_PACKS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    disciplineId: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

const LIST_PACKS_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['packs'],
  properties: {
    packs: {
      type: 'array',
      items: {
        type: 'object',
        required: ['packId', 'packVersion', 'sizeBytes', 'sha256Checksum', 'downloadUrl'],
        properties: {
          packId: { type: 'string' },
          packVersion: { type: 'integer' },
          sizeBytes: { type: 'integer' },
          sha256Checksum: { type: 'string' },
          downloadUrl: { type: 'string' },
        },
      },
    },
  },
} as const;

const PACK_PARAMS_SCHEMA = {
  type: 'object',
  required: ['packId'],
  additionalProperties: false,
  properties: {
    packId: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

const ISSUE_LEASE_BODY_SCHEMA = {
  type: 'object',
  required: ['deviceId'],
  additionalProperties: false,
  properties: {
    deviceId: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

const ISSUE_LEASE_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['leaseId', 'wrappedCek', 'expiresAt', 'serverUtc', 'entitlementValidUntil'],
  properties: {
    leaseId: { type: 'string' },
    wrappedCek: { type: 'string' },
    expiresAt: { type: 'string' },
    serverUtc: { type: 'string' },
    entitlementValidUntil: { type: 'string' },
  },
} as const;

const ADMIN_BUILD_BODY_SCHEMA = {
  type: 'object',
  required: ['disciplineId'],
  additionalProperties: false,
  properties: {
    disciplineId: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

const ADMIN_BUILD_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['jobId', 'disciplineId'],
  properties: {
    jobId: { type: 'string' },
    disciplineId: { type: 'string' },
  },
} as const;

/**
 * Register paid-only Dorm Mode offline pack endpoints (`GET /v1/offline/packs`,
 * `POST /v1/offline/packs/:packId/lease`, `GET /v1/offline/packs/:packId/download`)
 * and single-operator admin pack build trigger (`POST /v1/admin/offline-packs/build`).
 */
export function registerOfflinePackRoutes(
  app: ApiAppInstance,
  offlinePackService: OfflinePackService,
  tokenService: TokenService,
): void {
  app.get<{ Querystring: ListPacksQuery }>(
    '/v1/offline/packs',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        querystring: LIST_PACKS_QUERY_SCHEMA,
        response: {
          200: LIST_PACKS_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Querystring: ListPacksQuery }>,
    ): Promise<ListOfflinePacksResult> => {
      const claims = authenticateRequest(request, tokenService);
      return offlinePackService.listPacks({
        userId: claims.sub,
        disciplineId: request.query.disciplineId,
      });
    },
  );

  app.post<{ Params: PackParams; Body: IssueLeaseBody }>(
    '/v1/offline/packs/:packId/lease',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        params: PACK_PARAMS_SCHEMA,
        body: ISSUE_LEASE_BODY_SCHEMA,
        response: {
          200: ISSUE_LEASE_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Params: PackParams; Body: IssueLeaseBody }>,
    ): Promise<IssuePackLeaseRepoResult> => {
      const claims = authenticateRequest(request, tokenService);
      return offlinePackService.issueLease({
        userId: claims.sub,
        packId: request.params.packId,
        deviceId: request.body.deviceId,
      });
    },
  );

  app.get<{ Params: PackParams }>(
    '/v1/offline/packs/:packId/download',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        params: PACK_PARAMS_SCHEMA,
      },
    },
    async (
      request: FastifyRequest<{ Params: PackParams }>,
      reply: FastifyReply,
    ): Promise<Buffer> => {
      const claims = authenticateRequest(request, tokenService);
      const pack = await offlinePackService.downloadEncryptedPack({
        userId: claims.sub,
        packId: request.params.packId,
      });

      void reply.header('Content-Type', 'application/octet-stream');
      void reply.header('Content-Length', String(pack.sizeBytes));
      void reply.header('X-Content-Type-Options', 'nosniff');
      void reply.header('Cache-Control', 'no-store');
      void reply.header('X-Pack-Sha256', pack.sha256Checksum);
      return pack.data;
    },
  );

  app.post<{ Body: AdminBuildPackBody }>(
    '/v1/admin/offline-packs/build',
    {
      preValidation: async (request: FastifyRequest): Promise<void> => {
        authenticateRequest(request, tokenService);
      },
      schema: {
        body: ADMIN_BUILD_BODY_SCHEMA,
        response: {
          202: ADMIN_BUILD_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Body: AdminBuildPackBody }>,
      reply: FastifyReply,
    ): Promise<RequestPackBuildResult> => {
      const claims = authenticateRequest(request, tokenService);
      const result = await offlinePackService.requestPackBuild({
        actorUserId: claims.sub,
        actorRole: claims.role,
        disciplineId: request.body.disciplineId,
      });
      void reply.code(202);
      return result;
    },
  );
}
