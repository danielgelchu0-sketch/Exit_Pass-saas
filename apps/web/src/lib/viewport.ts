import { useEffect, useState } from 'react';

const PHONE_USER_AGENT_PATTERN = /Android.*Mobile|iPhone|iPod|IEMobile|Opera Mini|BlackBerry/i;

export const DESKTOP_MIN_WIDTH_PX = 901;

/**
 * Returns true when the browser presents a handheld phone User-Agent
 * (mobile view active; browser "Desktop site" mode is NOT enabled).
 */
export function isPhoneMobileUserAgent(userAgent?: string): boolean {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return PHONE_USER_AGENT_PATTERN.test(ua);
}

/**
 * Uses the multi-column desktop layout only above 900px AND when the browser
 * is not in default handheld phone mode. Enabling "Desktop site" in Chrome/Safari
 * switches both the User-Agent and simulated viewport (~980px), activating desktop view.
 */
export function shouldUseDesktopLayout(options?: {
  readonly width?: number | undefined;
  readonly userAgent?: string | undefined;
}): boolean {
  const width = options?.width ?? (typeof window !== 'undefined' ? window.innerWidth : 390);
  if (width < DESKTOP_MIN_WIDTH_PX) {
    return false;
  }
  return !isPhoneMobileUserAgent(options?.userAgent);
}

/** Reactive viewport hook that keeps phones in mobile layout unless Desktop View is enabled. */
export function useIsDesktopLayout(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => shouldUseDesktopLayout());

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handleResize = (): void => {
      setIsDesktop(shouldUseDesktopLayout());
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return isDesktop;
}
