export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'exitpass.theme.v1';

/** Read saved theme override (`light` or `dark`) from `localStorage`, if present. */
export function loadStoredTheme(storage?: Pick<Storage, 'getItem'>): ThemeMode | null {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (targetStorage === undefined) return null;
  try {
    const raw = targetStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'light' || raw === 'dark' ? raw : null;
  } catch {
    return null;
  }
}

/** Save user theme preference cleanly to `localStorage`. */
export function saveStoredTheme(theme: ThemeMode, storage?: Pick<Storage, 'setItem'>): void {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (targetStorage === undefined) return;
  try {
    targetStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

/** Resolve initial theme from saved preference or OS/browser `prefers-color-scheme`. */
export function resolveInitialTheme(options?: {
  readonly storage?: Pick<Storage, 'getItem'> | undefined;
  readonly prefersDark?: boolean | undefined;
}): ThemeMode {
  const stored = loadStoredTheme(options?.storage);
  if (stored !== null) return stored;

  if (options?.prefersDark !== undefined) {
    return options.prefersDark ? 'dark' : 'light';
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

/** Apply `data-theme` on `document.documentElement` so CSS tokens update globally. */
export function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
}
