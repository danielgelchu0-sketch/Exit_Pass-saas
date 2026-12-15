export interface AnimatedLogoProps {
  readonly className?: string | undefined;
  readonly decorative?: boolean | undefined;
}

/**
 * One-time CSS stroke-draw + fill fade-in animated Exit_Pass logo (`apps/web/public/icon.svg`).
 * Never blocks form interaction and respects `prefers-reduced-motion`.
 */
export function AnimatedLogo(props: AnimatedLogoProps): React.JSX.Element {
  const decorative = props.decorative ?? true;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      className={props.className ?? 'h-12 w-12 shrink-0'}
      aria-hidden={decorative ? 'true' : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'Exit_Pass logo'}
    >
      <rect
        x="1"
        y="1"
        width="62"
        height="62"
        rx="14"
        pathLength={100}
        fill="#0F5C4D"
        stroke="#0F5C4D"
        strokeWidth="2"
        className="ep-logo-badge"
      />
      <path
        d="M18 20h12c3.3 0 6 2.7 6 6v22c-1.8-1.5-4.1-2.3-6.5-2.3H18V20Zm28 0H34c-3.3 0-6 2.7-6 6v22c1.8-1.5 4.1-2.3 6.5-2.3H46V20Z"
        pathLength={100}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinejoin="round"
        className="ep-logo-book"
      />
    </svg>
  );
}

/**
 * One-time SVG outline draw-in + fill fade-in wordmark matching `<AnimatedLogo />`.
 * Renders screen-reader text via `.sr-only` and skips motion under `prefers-reduced-motion`.
 */
export function AnimatedWordmark(props: {
  readonly className?: string | undefined;
}): React.JSX.Element {
  return (
    <span className="inline-flex items-center">
      <span className="sr-only">Exit_Pass</span>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 156 34"
        aria-hidden="true"
        className={props.className ?? 'h-7 w-auto'}
      >
        <text
          x="0"
          y="25"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="1.1"
          strokeLinejoin="round"
          fontFamily="inherit"
          fontSize="26"
          fontWeight="700"
          letterSpacing="-0.02em"
          className="ep-wordmark-text"
        >
          Exit_Pass
        </text>
      </svg>
    </span>
  );
}
