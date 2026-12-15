export const PLAY_TWA_SESSION_KEY = 'ep_play_twa_v1';
export const DEFAULT_TWA_PACKAGE_NAME = 'et.exitpass.app';
export const INDEPENDENT_EXAM_PREP_NOTICE =
  'Exit_Pass is an independent exam preparation tool and is not affiliated with or endorsed by EAES or the Ethiopian Ministry of Education.';

export interface TwaStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ResolvePlayTwaOptions {
  readonly search?: string | undefined;
  readonly referrer?: string | undefined;
  readonly storage?: TwaStorageLike | null | undefined;
  readonly envFlag?: string | undefined;
}

/**
 * Detect whether the web app is running inside the Google Play Store TWA (Companion Mode).
 * Uses URL launch markers (`?source=twa` or `?play_twa=1`), Android TWA referrer,
 * session persistence across SPA routes, and optional `VITE_PLAY_TWA_MODE`.
 */
export function resolvePlayTwaMode(options: ResolvePlayTwaOptions = {}): boolean {
  const envFlag =
    options.envFlag ??
    (typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env['VITE_PLAY_TWA_MODE'] as string | undefined)
      : undefined);

  if (envFlag === 'true') {
    return true;
  }

  const search = options.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const referrer = options.referrer ?? (typeof document !== 'undefined' ? document.referrer : '');
  const storage =
    options.storage !== undefined
      ? options.storage
      : typeof window !== 'undefined'
        ? getSafeSessionStorage()
        : null;

  const params = new URLSearchParams(search);
  const sourceParam = params.get('source')?.trim().toLowerCase();
  const twaParam = params.get('play_twa')?.trim().toLowerCase();

  if (sourceParam === 'web' || twaParam === '0' || twaParam === 'false') {
    try {
      storage?.removeItem(PLAY_TWA_SESSION_KEY);
    } catch {
      // Ignore storage access errors
    }
    return false;
  }

  const hasTwaMarker =
    sourceParam === 'twa' ||
    twaParam === '1' ||
    twaParam === 'true' ||
    referrer.toLowerCase().startsWith('android-app://');

  if (hasTwaMarker) {
    try {
      storage?.setItem(PLAY_TWA_SESSION_KEY, '1');
    } catch {
      // Ignore storage access errors
    }
    return true;
  }

  try {
    return storage?.getItem(PLAY_TWA_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function getSafeSessionStorage(): TwaStorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}
