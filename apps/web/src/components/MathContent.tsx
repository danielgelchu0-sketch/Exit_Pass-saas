import { resolveMathContent } from '../lib/math.ts';

export interface MathContentProps {
  readonly renderedHtml: string | null | undefined;
  readonly fallbackText: string;
  readonly inline?: boolean | undefined;
  readonly lang?: string | undefined;
  readonly className?: string | undefined;
}

/**
 * Renders server-pre-rendered KaTeX HTML inside `.ep-rendered-content` with zero client-side
 * KaTeX JS overhead and zero layout shift (`CLS = 0`).
 */
export function MathContent(props: MathContentProps): React.JSX.Element {
  const resolved = resolveMathContent(props.renderedHtml, props.fallbackText);
  const baseClass = props.inline === true ? 'ep-rendered-content inline' : 'ep-rendered-content';
  const combinedClass =
    props.className !== undefined && props.className.trim().length > 0
      ? `${baseClass} ${props.className}`
      : baseClass;

  if (resolved.mode === 'html') {
    return props.inline === true ? (
      <span
        lang={props.lang}
        className={combinedClass}
        dangerouslySetInnerHTML={{ __html: resolved.html }}
      />
    ) : (
      <div
        lang={props.lang}
        className={combinedClass}
        dangerouslySetInnerHTML={{ __html: resolved.html }}
      />
    );
  }

  return props.inline === true ? (
    <span lang={props.lang} className={combinedClass}>
      {resolved.text}
    </span>
  ) : (
    <div lang={props.lang} className={combinedClass}>
      {resolved.text}
    </div>
  );
}
