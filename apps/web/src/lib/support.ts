export const DEFAULT_SUPPORT_TELEGRAM_HANDLE = 'Exit_pass';

export interface ConnectionLike {
  readonly saveData?: boolean | undefined;
}

export interface NavigatorLike {
  readonly connection?: ConnectionLike | undefined;
}

/** Resolve the configured Telegram support handle without a leading `@`. */
export function getTelegramHandle(rawHandle?: string): string {
  const source =
    rawHandle ??
    (typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env['VITE_SUPPORT_TELEGRAM_HANDLE'] as string | undefined)
      : undefined);

  const trimmed = source?.trim().replace(/^@+/, '') ?? '';
  return trimmed.length > 0 ? trimmed : DEFAULT_SUPPORT_TELEGRAM_HANDLE;
}

/** Build the direct `https://t.me/<handle>` support DM URL. */
export function getTelegramSupportUrl(rawHandle?: string): string {
  return `https://t.me/${getTelegramHandle(rawHandle)}`;
}

/** Detect browser Data-Saver preference (`navigator.connection.saveData === true`). */
export function detectDefaultDataSaver(nav?: NavigatorLike): boolean {
  const target =
    nav ?? (typeof navigator !== 'undefined' ? (navigator as unknown as NavigatorLike) : undefined);
  return target?.connection?.saveData === true;
}
