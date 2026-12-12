import { detectDefaultDataSaver, type NavigatorLike } from './support.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type DataSaverSource = 'manual-override' | 'profile' | 'browser-save-data' | 'default';

export interface EffectiveDataSaverState {
  readonly enabled: boolean;
  readonly source: DataSaverSource;
}

const DATA_SAVER_OVERRIDE_PREFIX = 'exitpass.data_saver_override.v1.';

function getDefaultStorage(): StorageLike | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function getOverrideKey(userId: string): string {
  return `${DATA_SAVER_OVERRIDE_PREFIX}${userId}`;
}

/**
 * Load a user's explicit on-device Data-Saver override (`true` | `false`), or `null` if unset.
 */
export function loadDataSaverOverride(userId: string, storage?: StorageLike): boolean | null {
  if (userId.trim().length === 0) return null;
  const target = storage ?? getDefaultStorage();
  if (target === undefined) return null;
  try {
    const raw = target.getItem(getOverrideKey(userId));
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

/**
 * Persist or clear a user's explicit on-device Data-Saver override (`NFR-012` manual override).
 */
export function saveDataSaverOverride(
  userId: string,
  value: boolean | null,
  storage?: StorageLike,
): void {
  if (userId.trim().length === 0) return;
  const target = storage ?? getDefaultStorage();
  if (target === undefined) return;
  try {
    const key = getOverrideKey(userId);
    if (value === null) {
      target.removeItem(key);
      return;
    }
    target.setItem(key, value ? 'true' : 'false');
  } catch {
    // Ignore storage quota / private-mode errors.
  }
}

/**
 * Resolve effective Data-Saver mode:
 * 1. Explicit manual override on this device (allows overriding `Save-Data: on` in either direction)
 * 2. Saved account profile preference (`User.dataSaverPref`)
 * 3. Browser signal `navigator.connection.saveData === true` (`FR-027`, `NFR-012`)
 */
export function resolveEffectiveDataSaver(input: {
  readonly profilePref: boolean;
  readonly localOverride: boolean | null;
  readonly navigatorLike?: NavigatorLike | undefined;
}): EffectiveDataSaverState {
  if (input.localOverride !== null) {
    return { enabled: input.localOverride, source: 'manual-override' };
  }
  if (input.profilePref) {
    return { enabled: true, source: 'profile' };
  }
  if (detectDefaultDataSaver(input.navigatorLike)) {
    return { enabled: true, source: 'browser-save-data' };
  }
  return { enabled: false, source: 'default' };
}

/**
 * Return true only when an image should actually mount `<img>` and issue a network fetch.
 * When Data-Saver is active, returns `false` until the learner explicitly taps "Load image".
 */
export function shouldLoadMediaImage(input: {
  readonly dataSaverActive: boolean;
  readonly mediaObjectKey: string | null;
  readonly loadedMediaKeys: Readonly<Record<string, boolean>>;
}): boolean {
  if (input.mediaObjectKey === null || input.mediaObjectKey.trim().length === 0) {
    return false;
  }
  if (!input.dataSaverActive) {
    return true;
  }
  return input.loadedMediaKeys[input.mediaObjectKey] === true;
}

function resolveConfiguredMediaBaseUrl(explicitBaseUrl?: string): string | undefined {
  if (explicitBaseUrl !== undefined) {
    const trimmed = explicitBaseUrl.trim().replace(/\/+$/, '');
    return trimmed.length > 0 ? trimmed : undefined;
  }
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env['VITE_MEDIA_BASE_URL'] as string | undefined)
      : undefined;
  if (envBase !== undefined) {
    const trimmed = envBase.trim().replace(/\/+$/, '');
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

/**
 * Safely resolve a question `mediaObjectKey` to an HTTP(S) or same-origin `/media/...` image URL.
 * Rejects path traversal, protocol-relative URLs, and non-HTTP schemes (e.g. `javascript:`).
 */
export function resolveQuestionMediaUrl(
  mediaObjectKey: string | null,
  explicitBaseUrl?: string,
): string | null {
  if (mediaObjectKey === null) return null;
  const trimmed = mediaObjectKey.trim();
  if (trimmed.length === 0 || trimmed.includes('\\') || trimmed.includes('..')) {
    return null;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
      return null;
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith('//')) {
    return null;
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return null;
  }

  if (trimmed.startsWith('/')) {
    return trimmed;
  }

  const normalizedKey = trimmed.replace(/^\/+/, '');
  if (normalizedKey.length === 0) return null;

  const baseUrl = resolveConfiguredMediaBaseUrl(explicitBaseUrl);
  if (baseUrl !== undefined) {
    return `${baseUrl}/${normalizedKey}`;
  }
  return `/media/${normalizedKey}`;
}
