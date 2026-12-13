import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiAppInstance } from '../app.ts';
import { authenticateAdminRequest } from '../auth/auth-guard.ts';
import type { TokenService } from '../auth/token-service.ts';
import type {
  AdminBlueprintRecord,
  AdminDisciplineRecord,
  AdminExamSittingRecord,
  AdminPriceVersionRecord,
  AdminProductWithPricesRecord,
} from './admin-catalog-repository.ts';
import type { AdminCatalogService } from './admin-catalog-service.ts';

interface DisciplineParams {
  readonly disciplineId: string;
}

interface BlueprintParams {
  readonly blueprintId: string;
}

interface BlueprintsQuery {
  readonly disciplineId?: string | undefined;
}

interface SittingParams {
  readonly sittingId: string;
}

interface ProductParams {
  readonly productId: string;
}

const UUID_PARAM_SCHEMA = {
  type: 'string',
  minLength: 1,
  maxLength: 64,
} as const;

const DISCIPLINE_PARAMS_SCHEMA = {
  type: 'object',
  required: ['disciplineId'],
  additionalProperties: false,
  properties: { disciplineId: UUID_PARAM_SCHEMA },
} as const;

const BLUEPRINT_PARAMS_SCHEMA = {
  type: 'object',
  required: ['blueprintId'],
  additionalProperties: false,
  properties: { blueprintId: UUID_PARAM_SCHEMA },
} as const;

const BLUEPRINTS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: { disciplineId: UUID_PARAM_SCHEMA },
} as const;

const SITTING_PARAMS_SCHEMA = {
  type: 'object',
  required: ['sittingId'],
  additionalProperties: false,
  properties: { sittingId: UUID_PARAM_SCHEMA },
} as const;

const PRODUCT_PARAMS_SCHEMA = {
  type: 'object',
  required: ['productId'],
  additionalProperties: false,
  properties: { productId: UUID_PARAM_SCHEMA },
} as const;

const CREATE_DISCIPLINE_BODY_SCHEMA = {
  type: 'object',
  required: ['code', 'name'],
  additionalProperties: false,
  properties: {
    code: { type: 'string', minLength: 2, maxLength: 40 },
    name: { type: 'string', minLength: 1, maxLength: 160 },
    amharicName: { type: ['string', 'null'], maxLength: 160 },
    isLaunched: { type: 'boolean' },
    examQuestionCount: { type: ['integer', 'null'], minimum: 1, maximum: 300 },
    examDurationMinutes: { type: ['integer', 'null'], minimum: 10, maximum: 480 },
    permittedAidsJson: { type: ['object', 'null'] },
  },
} as const;

const UPDATE_DISCIPLINE_BODY_SCHEMA = {
  type: 'object',
  minProperties: 1,
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 160 },
    amharicName: { type: ['string', 'null'], maxLength: 160 },
    isLaunched: { type: 'boolean' },
    examQuestionCount: { type: ['integer', 'null'], minimum: 1, maximum: 300 },
    examDurationMinutes: { type: ['integer', 'null'], minimum: 10, maximum: 480 },
    permittedAidsJson: { type: ['object', 'null'] },
  },
} as const;

const BLUEPRINT_MODULE_ITEM_SCHEMA = {
  type: 'object',
  required: ['code', 'title', 'weightPercent'],
  additionalProperties: false,
  properties: {
    code: { type: 'string', minLength: 2, maxLength: 40 },
    title: { type: 'string', minLength: 1, maxLength: 160 },
    amharicTitle: { type: ['string', 'null'], maxLength: 160 },
    weightPercent: { type: 'integer', minimum: 1, maximum: 100 },
    sortOrder: { type: 'integer', minimum: 0, maximum: 1000 },
  },
} as const;

const CREATE_BLUEPRINT_BODY_SCHEMA = {
  type: 'object',
  required: ['disciplineId', 'sourceRef', 'modules'],
  additionalProperties: false,
  properties: {
    disciplineId: UUID_PARAM_SCHEMA,
    versionNumber: { type: 'integer', minimum: 1, maximum: 1000 },
    sourceRef: { type: 'string', minLength: 1, maxLength: 255 },
    reviewStatus: {
      type: 'string',
      enum: ['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'ARCHIVED'],
    },
    effectiveFrom: { type: ['string', 'null'], maxLength: 64 },
    modules: {
      type: 'array',
      minItems: 1,
      items: BLUEPRINT_MODULE_ITEM_SCHEMA,
    },
  },
} as const;

const UPDATE_BLUEPRINT_BODY_SCHEMA = {
  type: 'object',
  minProperties: 1,
  additionalProperties: false,
  properties: {
    sourceRef: { type: 'string', minLength: 1, maxLength: 255 },
    reviewStatus: {
      type: 'string',
      enum: ['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'ARCHIVED'],
    },
    effectiveFrom: { type: ['string', 'null'], maxLength: 64 },
    modules: {
      type: 'array',
      minItems: 1,
      items: BLUEPRINT_MODULE_ITEM_SCHEMA,
    },
  },
} as const;

const CREATE_SITTING_BODY_SCHEMA = {
  type: 'object',
  required: [
    'code',
    'label',
    'examWindowStart',
    'examWindowEnd',
    'passValidFrom',
    'passValidUntil',
  ],
  additionalProperties: false,
  properties: {
    code: { type: 'string', minLength: 2, maxLength: 40 },
    label: { type: 'string', minLength: 1, maxLength: 120 },
    examWindowStart: { type: 'string', minLength: 1, maxLength: 64 },
    examWindowEnd: { type: 'string', minLength: 1, maxLength: 64 },
    passValidFrom: { type: 'string', minLength: 1, maxLength: 64 },
    passValidUntil: { type: 'string', minLength: 1, maxLength: 64 },
    passMarkPercent: { type: 'integer', minimum: 1, maximum: 100 },
    isActive: { type: 'boolean' },
  },
} as const;

const UPDATE_SITTING_BODY_SCHEMA = {
  type: 'object',
  minProperties: 1,
  additionalProperties: false,
  properties: {
    label: { type: 'string', minLength: 1, maxLength: 120 },
    examWindowStart: { type: 'string', minLength: 1, maxLength: 64 },
    examWindowEnd: { type: 'string', minLength: 1, maxLength: 64 },
    passValidFrom: { type: 'string', minLength: 1, maxLength: 64 },
    passValidUntil: { type: 'string', minLength: 1, maxLength: 64 },
    passMarkPercent: { type: 'integer', minimum: 1, maximum: 100 },
    isActive: { type: 'boolean' },
  },
} as const;

const CREATE_PRODUCT_BODY_SCHEMA = {
  type: 'object',
  required: ['code', 'name', 'examSittingId'],
  additionalProperties: false,
  properties: {
    code: { type: 'string', minLength: 2, maxLength: 64 },
    name: { type: 'string', minLength: 1, maxLength: 160 },
    disciplineId: { type: ['string', 'null'], maxLength: 64 },
    examSittingId: UUID_PARAM_SCHEMA,
    isActive: { type: 'boolean' },
  },
} as const;

const UPDATE_PRODUCT_BODY_SCHEMA = {
  type: 'object',
  minProperties: 1,
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 160 },
    isActive: { type: 'boolean' },
  },
} as const;

const CREATE_PRICING_BODY_SCHEMA = {
  type: 'object',
  required: ['productId', 'amountMinor', 'taxMinor', 'isTaxInclusive', 'effectiveFrom'],
  additionalProperties: false,
  properties: {
    productId: UUID_PARAM_SCHEMA,
    amountMinor: { type: 'integer', minimum: 1 },
    taxMinor: { type: 'integer', minimum: 0 },
    isTaxInclusive: { type: 'boolean' },
    effectiveFrom: { type: 'string', minLength: 1, maxLength: 64 },
    effectiveUntil: { type: ['string', 'null'], maxLength: 64 },
  },
} as const;

/**
 * Register single-operator `/v1/admin/*` routes for Disciplines, Blueprints,
 * Exam Sittings, Products, and ETB PriceVersions (`SUPER_ADMIN` / `OPS_ADMIN` only).
 */
export function registerAdminCatalogRoutes(
  app: ApiAppInstance,
  adminCatalogService: AdminCatalogService,
  tokenService: TokenService,
): void {
  const adminGuard = async (request: FastifyRequest): Promise<void> => {
    authenticateAdminRequest(request, tokenService);
  };

  app.get(
    '/v1/admin/disciplines',
    { preValidation: adminGuard },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<{ readonly disciplines: readonly AdminDisciplineRecord[] }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const disciplines = await adminCatalogService.listDisciplines({
        actorUserId: claims.sub,
        actorRole: claims.role,
      });
      void reply.code(200);
      return { disciplines };
    },
  );

  app.post(
    '/v1/admin/disciplines',
    {
      preValidation: adminGuard,
      schema: { body: CREATE_DISCIPLINE_BODY_SCHEMA },
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<{ readonly discipline: AdminDisciplineRecord }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const discipline = await adminCatalogService.createDiscipline(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.body,
      );
      void reply.code(201);
      return { discipline };
    },
  );

  app.patch<{ Params: DisciplineParams }>(
    '/v1/admin/disciplines/:disciplineId',
    {
      preValidation: adminGuard,
      schema: { params: DISCIPLINE_PARAMS_SCHEMA, body: UPDATE_DISCIPLINE_BODY_SCHEMA },
    },
    async (
      request: FastifyRequest<{ Params: DisciplineParams }>,
      reply: FastifyReply,
    ): Promise<{ readonly discipline: AdminDisciplineRecord }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const discipline = await adminCatalogService.updateDiscipline(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.params.disciplineId,
        request.body,
      );
      void reply.code(200);
      return { discipline };
    },
  );

  app.get<{ Querystring: BlueprintsQuery }>(
    '/v1/admin/blueprints',
    {
      preValidation: adminGuard,
      schema: { querystring: BLUEPRINTS_QUERY_SCHEMA },
    },
    async (
      request: FastifyRequest<{ Querystring: BlueprintsQuery }>,
      reply: FastifyReply,
    ): Promise<{ readonly blueprints: readonly AdminBlueprintRecord[] }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const blueprints = await adminCatalogService.listBlueprints(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.query.disciplineId,
      );
      void reply.code(200);
      return { blueprints };
    },
  );

  app.post(
    '/v1/admin/blueprints',
    {
      preValidation: adminGuard,
      schema: { body: CREATE_BLUEPRINT_BODY_SCHEMA },
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<{ readonly blueprint: AdminBlueprintRecord }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const blueprint = await adminCatalogService.createBlueprint(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.body,
      );
      void reply.code(201);
      return { blueprint };
    },
  );

  app.patch<{ Params: BlueprintParams }>(
    '/v1/admin/blueprints/:blueprintId',
    {
      preValidation: adminGuard,
      schema: { params: BLUEPRINT_PARAMS_SCHEMA, body: UPDATE_BLUEPRINT_BODY_SCHEMA },
    },
    async (
      request: FastifyRequest<{ Params: BlueprintParams }>,
      reply: FastifyReply,
    ): Promise<{ readonly blueprint: AdminBlueprintRecord }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const blueprint = await adminCatalogService.updateBlueprint(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.params.blueprintId,
        request.body,
      );
      void reply.code(200);
      return { blueprint };
    },
  );

  app.get(
    '/v1/admin/sittings',
    { preValidation: adminGuard },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<{ readonly sittings: readonly AdminExamSittingRecord[] }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const sittings = await adminCatalogService.listExamSittings({
        actorUserId: claims.sub,
        actorRole: claims.role,
      });
      void reply.code(200);
      return { sittings };
    },
  );

  app.post(
    '/v1/admin/sittings',
    {
      preValidation: adminGuard,
      schema: { body: CREATE_SITTING_BODY_SCHEMA },
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<{ readonly sittingId: string; readonly sitting: AdminExamSittingRecord }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const sitting = await adminCatalogService.createExamSitting(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.body,
      );
      void reply.code(201);
      return { sittingId: sitting.id, sitting };
    },
  );

  app.patch<{ Params: SittingParams }>(
    '/v1/admin/sittings/:sittingId',
    {
      preValidation: adminGuard,
      schema: { params: SITTING_PARAMS_SCHEMA, body: UPDATE_SITTING_BODY_SCHEMA },
    },
    async (
      request: FastifyRequest<{ Params: SittingParams }>,
      reply: FastifyReply,
    ): Promise<{ readonly sitting: AdminExamSittingRecord }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const sitting = await adminCatalogService.updateExamSitting(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.params.sittingId,
        request.body,
      );
      void reply.code(200);
      return { sitting };
    },
  );

  app.get(
    '/v1/admin/pricing',
    { preValidation: adminGuard },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<{ readonly products: readonly AdminProductWithPricesRecord[] }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const products = await adminCatalogService.listProductsWithPrices({
        actorUserId: claims.sub,
        actorRole: claims.role,
      });
      void reply.code(200);
      return { products };
    },
  );

  app.post(
    '/v1/admin/products',
    {
      preValidation: adminGuard,
      schema: { body: CREATE_PRODUCT_BODY_SCHEMA },
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<{ readonly product: AdminProductWithPricesRecord }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const product = await adminCatalogService.createProduct(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.body,
      );
      void reply.code(201);
      return { product };
    },
  );

  app.patch<{ Params: ProductParams }>(
    '/v1/admin/products/:productId',
    {
      preValidation: adminGuard,
      schema: { params: PRODUCT_PARAMS_SCHEMA, body: UPDATE_PRODUCT_BODY_SCHEMA },
    },
    async (
      request: FastifyRequest<{ Params: ProductParams }>,
      reply: FastifyReply,
    ): Promise<{ readonly product: AdminProductWithPricesRecord }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const product = await adminCatalogService.updateProduct(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.params.productId,
        request.body,
      );
      void reply.code(200);
      return { product };
    },
  );

  app.post(
    '/v1/admin/pricing',
    {
      preValidation: adminGuard,
      schema: { body: CREATE_PRICING_BODY_SCHEMA },
    },
    async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<{
      readonly priceVersionId: string;
      readonly priceVersion: AdminPriceVersionRecord;
    }> => {
      const claims = authenticateAdminRequest(request, tokenService);
      const priceVersion = await adminCatalogService.createPriceVersion(
        { actorUserId: claims.sub, actorRole: claims.role },
        request.body,
      );
      void reply.code(201);
      return { priceVersionId: priceVersion.id, priceVersion };
    },
  );
}
