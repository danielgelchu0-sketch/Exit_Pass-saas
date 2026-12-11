import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import type {
  CatalogService,
  ListDisciplinesResult,
  ListInstitutionsResult,
  ListProductsResult,
} from './catalog-service.ts';

interface DisciplinesQuery {
  readonly launchedOnly?: string | undefined;
}

interface InstitutionsQuery {
  readonly type?: string | undefined;
}

interface ProductsQuery {
  readonly disciplineId?: string | undefined;
}

const DISCIPLINES_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    launchedOnly: { type: 'string', enum: ['true', 'false'] },
  },
} as const;

const DISCIPLINES_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['disciplines'],
  properties: {
    disciplines: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'id',
          'code',
          'name',
          'amharicName',
          'isLaunched',
          'examQuestionCount',
          'examDurationMinutes',
          'permittedAidsJson',
        ],
        properties: {
          id: { type: 'string' },
          code: { type: 'string' },
          name: { type: 'string' },
          amharicName: { type: ['string', 'null'] },
          isLaunched: { type: 'boolean' },
          examQuestionCount: { type: ['number', 'null'] },
          examDurationMinutes: { type: ['number', 'null'] },
          permittedAidsJson: {},
        },
      },
    },
  },
} as const;

const INSTITUTIONS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', enum: ['PUBLIC', 'PRIVATE', 'public', 'private'] },
  },
} as const;

const INSTITUTIONS_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['institutions'],
  properties: {
    institutions: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'name', 'shortCode', 'type', 'region', 'isActive'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          shortCode: { type: ['string', 'null'] },
          type: { type: 'string', enum: ['PUBLIC', 'PRIVATE'] },
          region: { type: ['string', 'null'] },
          isActive: { type: 'boolean' },
        },
      },
    },
  },
} as const;

const PRODUCTS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    disciplineId: { type: 'string', minLength: 1, maxLength: 64 },
  },
} as const;

const PRODUCTS_RESPONSE_SCHEMA = {
  type: 'object',
  required: ['products', 'sittings'],
  properties: {
    products: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'id',
          'code',
          'name',
          'type',
          'disciplineId',
          'examSittingId',
          'isActive',
          'price',
        ],
        properties: {
          id: { type: 'string' },
          code: { type: 'string' },
          name: { type: 'string' },
          type: { type: 'string', enum: ['SEASON_PASS', 'GROUP_SEAT_PACK'] },
          disciplineId: { type: ['string', 'null'] },
          examSittingId: { type: 'string' },
          isActive: { type: 'boolean' },
          price: {
            type: 'object',
            required: [
              'priceVersionId',
              'currency',
              'amountMinor',
              'taxMinor',
              'isTaxInclusive',
              'effectiveFrom',
              'effectiveUntil',
            ],
            properties: {
              priceVersionId: { type: 'string' },
              currency: { type: 'string' },
              amountMinor: { type: 'integer' },
              taxMinor: { type: 'integer' },
              isTaxInclusive: { type: 'boolean' },
              effectiveFrom: { type: 'string' },
              effectiveUntil: { type: ['string', 'null'] },
            },
          },
        },
      },
    },
    sittings: {
      type: 'array',
      items: {
        type: 'object',
        required: [
          'id',
          'code',
          'label',
          'examWindowStart',
          'examWindowEnd',
          'passValidFrom',
          'passValidUntil',
          'passMarkPercent',
          'isActive',
        ],
        properties: {
          id: { type: 'string' },
          code: { type: 'string' },
          label: { type: 'string' },
          examWindowStart: { type: 'string' },
          examWindowEnd: { type: 'string' },
          passValidFrom: { type: 'string' },
          passValidUntil: { type: 'string' },
          passMarkPercent: { type: 'integer' },
          isActive: { type: 'boolean' },
        },
      },
    },
  },
} as const;

/** Register public `GET /v1/catalog/disciplines` and `GET /v1/catalog/institutions` routes. */
export function registerCatalogRoutes(app: ApiAppInstance, catalogService: CatalogService): void {
  app.get<{ Querystring: DisciplinesQuery }>(
    '/v1/catalog/disciplines',
    {
      schema: {
        querystring: DISCIPLINES_QUERY_SCHEMA,
        response: {
          200: DISCIPLINES_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Querystring: DisciplinesQuery }>,
      reply: FastifyReply,
    ): Promise<ListDisciplinesResult> => {
      const result = await catalogService.listDisciplines({
        launchedOnly: request.query.launchedOnly,
        clientIp: request.ip,
      });
      void reply.code(200);
      return result;
    },
  );

  app.get<{ Querystring: InstitutionsQuery }>(
    '/v1/catalog/institutions',
    {
      schema: {
        querystring: INSTITUTIONS_QUERY_SCHEMA,
        response: {
          200: INSTITUTIONS_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Querystring: InstitutionsQuery }>,
      reply: FastifyReply,
    ): Promise<ListInstitutionsResult> => {
      const result = await catalogService.listInstitutions({
        type: request.query.type,
        clientIp: request.ip,
      });
      void reply.code(200);
      return result;
    },
  );

  app.get<{ Querystring: ProductsQuery }>(
    '/v1/catalog/products',
    {
      schema: {
        querystring: PRODUCTS_QUERY_SCHEMA,
        response: {
          200: PRODUCTS_RESPONSE_SCHEMA,
        },
      },
    },
    async (
      request: FastifyRequest<{ Querystring: ProductsQuery }>,
      reply: FastifyReply,
    ): Promise<ListProductsResult> => {
      const result = await catalogService.listProducts({
        disciplineId: request.query.disciplineId,
        clientIp: request.ip,
      });
      void reply.code(200);
      return result;
    },
  );
}
