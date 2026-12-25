import type { InstitutionType } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { hashRequestIp } from '../auth/otp-service.ts';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import type {
  BlueprintModuleCatalogItem,
  CatalogRepository,
  DisciplineCatalogItem,
  InstitutionCatalogItem,
  ListProductsRepoResult,
} from './catalog-repository.ts';
export type { BlueprintModuleCatalogItem } from './catalog-repository.ts';

export const DEFAULT_CATALOG_RATE_LIMIT_PER_MIN = 60;
export const DEFAULT_CATALOG_RATE_WINDOW_SEC = 60;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ListDisciplinesInput {
  readonly launchedOnly?: string | boolean | undefined;
  readonly clientIp: string;
}

export interface ListInstitutionsInput {
  readonly type?: string | undefined;
  readonly clientIp: string;
}

export interface ListProductsInput {
  readonly disciplineId?: string | undefined;
  readonly clientIp: string;
}

export interface ListBlueprintModulesInput {
  readonly disciplineId: string;
  readonly clientIp: string;
}

export interface ListBlueprintModulesResult {
  readonly modules: readonly BlueprintModuleCatalogItem[];
}

export interface ListDisciplinesResult {
  readonly disciplines: readonly DisciplineCatalogItem[];
}

export interface ListInstitutionsResult {
  readonly institutions: readonly InstitutionCatalogItem[];
}

export type ListProductsResult = ListProductsRepoResult;

export interface CatalogService {
  listDisciplines(input: ListDisciplinesInput): Promise<ListDisciplinesResult>;
  listInstitutions(input: ListInstitutionsInput): Promise<ListInstitutionsResult>;
  listProducts(input: ListProductsInput): Promise<ListProductsResult>;
  listBlueprintModules(input: ListBlueprintModulesInput): Promise<ListBlueprintModulesResult>;
}

export interface CatalogServiceDeps {
  readonly repository: CatalogRepository;
  readonly otpHashPepper: string;
  readonly ipRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
}

function parseLaunchedOnly(raw: string | boolean | undefined): boolean {
  if (raw === undefined) {
    return false;
  }
  if (typeof raw === 'boolean') {
    return raw;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false' || normalized === '') {
    return false;
  }
  throw new AppError('VALIDATION_ERROR', 'launchedOnly must be "true" or "false"');
}

function parseInstitutionType(raw: string | undefined): InstitutionType | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const normalized = raw.trim().toUpperCase();
  if (normalized === '') {
    return undefined;
  }
  if (normalized === 'PUBLIC' || normalized === 'PRIVATE') {
    return normalized;
  }
  throw new AppError('VALIDATION_ERROR', 'type must be "PUBLIC" or "PRIVATE"');
}

export function createCatalogService(deps: CatalogServiceDeps): CatalogService {
  if (deps.otpHashPepper.trim().length === 0) {
    throw new Error('otpHashPepper must not be empty');
  }

  const nowFn = deps.now ?? ((): Date => new Date());
  const ipRateLimiter =
    deps.ipRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_CATALOG_RATE_LIMIT_PER_MIN,
      windowSec: DEFAULT_CATALOG_RATE_WINDOW_SEC,
    });

  function enforceRateLimit(clientIp: string): void {
    const ipHash = hashRequestIp(clientIp, deps.otpHashPepper);
    const check = ipRateLimiter.consume(ipHash, nowFn());
    if (!check.allowed) {
      throw new AppError('RATE_LIMITED', 'Too many catalog requests; please wait and try again', {
        retryAfterSec: check.retryAfterSec,
      });
    }
  }

  return {
    async listDisciplines(input: ListDisciplinesInput): Promise<ListDisciplinesResult> {
      enforceRateLimit(input.clientIp);
      const launchedOnly = parseLaunchedOnly(input.launchedOnly);
      const disciplines = await deps.repository.listDisciplines({ launchedOnly });
      return { disciplines };
    },

    async listInstitutions(input: ListInstitutionsInput): Promise<ListInstitutionsResult> {
      enforceRateLimit(input.clientIp);
      const type = parseInstitutionType(input.type);
      const institutions = await deps.repository.listInstitutions({ type });
      return { institutions };
    },

    async listProducts(input: ListProductsInput): Promise<ListProductsResult> {
      enforceRateLimit(input.clientIp);
      let disciplineId: string | undefined;
      if (input.disciplineId !== undefined && input.disciplineId.trim().length > 0) {
        const trimmed = input.disciplineId.trim();
        if (!UUID_PATTERN.test(trimmed)) {
          throw new AppError('VALIDATION_ERROR', 'Invalid disciplineId format');
        }
        disciplineId = trimmed;
      }
      return deps.repository.listProducts({
        ...(disciplineId !== undefined ? { disciplineId } : {}),
        now: nowFn(),
      });
    },

    async listBlueprintModules(
      input: ListBlueprintModulesInput,
    ): Promise<ListBlueprintModulesResult> {
      enforceRateLimit(input.clientIp);
      const trimmed = input.disciplineId.trim();
      if (!UUID_PATTERN.test(trimmed)) {
        throw new AppError('VALIDATION_ERROR', 'Invalid disciplineId format');
      }
      return deps.repository.listBlueprintModules({ disciplineId: trimmed, now: nowFn() });
    },
  };
}
