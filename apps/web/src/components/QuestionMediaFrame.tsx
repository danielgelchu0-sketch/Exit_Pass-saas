import { useEffect, useState } from 'react';
import { Image as ImageIcon, RefreshCw } from 'lucide-react';
import { resolveQuestionMediaUrl, shouldLoadMediaImage } from '../lib/data-saver.ts';

export interface QuestionMediaFrameProps {
  readonly mediaObjectKey: string;
  readonly mediaAltText: string | null;
  readonly dataSaverPref: boolean;
  readonly isLoaded?: boolean | undefined;
  readonly onLoadImage?: ((mediaObjectKey: string) => void) | undefined;
}

/**
 * Data-Saver-safe question media frame (`FR-027`, `NFR-012`, `docs/02_DESIGN_SYSTEM.md §5.1`).
 * Uses a fixed `aspect-video` container (`CLS = 0`) and never mounts `<img>` while Data-Saver
 * is active until the learner taps "Load image".
 */
export function QuestionMediaFrame(props: QuestionMediaFrameProps): React.JSX.Element {
  const [internalLoadedKeys, setInternalLoadedKeys] = useState<Record<string, boolean>>({});
  const [loadFailed, setLoadFailed] = useState<boolean>(false);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  useEffect(() => {
    setLoadFailed(false);
    setRetryNonce(0);
  }, [props.mediaObjectKey]);

  const loadedMap: Readonly<Record<string, boolean>> =
    props.isLoaded !== undefined ? { [props.mediaObjectKey]: props.isLoaded } : internalLoadedKeys;

  const shouldRenderImage = shouldLoadMediaImage({
    dataSaverActive: props.dataSaverPref,
    mediaObjectKey: props.mediaObjectKey,
    loadedMediaKeys: loadedMap,
  });

  const altText =
    props.mediaAltText !== null && props.mediaAltText.trim().length > 0
      ? props.mediaAltText.trim()
      : 'Reference diagram for this question';

  const resolvedUrl = resolveQuestionMediaUrl(props.mediaObjectKey);

  function handleLoadClick(): void {
    setLoadFailed(false);
    if (props.onLoadImage !== undefined) {
      props.onLoadImage(props.mediaObjectKey);
      return;
    }
    setInternalLoadedKeys((prev) => ({
      ...prev,
      [props.mediaObjectKey]: true,
    }));
  }

  if (!shouldRenderImage) {
    return (
      <figure
        aria-label={altText}
        className="mt-4 flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-md border border-border bg-surface-alt p-4 text-center"
      >
        <ImageIcon className="h-6 w-6 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
        <figcaption className="mt-2 max-w-[48ch] text-[0.875rem] font-medium text-text">
          {altText}
        </figcaption>
        <p className="mt-1 text-[0.75rem] text-muted">Image paused by Data-Saver</p>
        <button
          type="button"
          onClick={handleLoadClick}
          className="mt-3 inline-flex min-h-[48px] items-center justify-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          Load image
        </button>
      </figure>
    );
  }

  if (resolvedUrl === null || loadFailed) {
    return (
      <figure
        aria-label={altText}
        className="mt-4 flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-md border border-border bg-surface-alt p-4 text-center"
      >
        <ImageIcon className="h-6 w-6 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
        <figcaption className="mt-2 max-w-[48ch] text-[0.875rem] font-medium text-text">
          {altText}
        </figcaption>
        <p className="mt-1 text-[0.75rem] text-muted">
          Could not load image right now. You can continue answering using the description above.
        </p>
        {resolvedUrl !== null && (
          <button
            type="button"
            onClick={() => {
              setLoadFailed(false);
              setRetryNonce((prev) => prev + 1);
            }}
            className="mt-3 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <RefreshCw className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Retry image</span>
          </button>
        )}
      </figure>
    );
  }

  const imageSrc =
    retryNonce === 0
      ? resolvedUrl
      : `${resolvedUrl}${resolvedUrl.includes('?') ? '&' : '?'}retry=${retryNonce}`;

  return (
    <figure className="mt-4 flex aspect-video w-full items-center justify-center overflow-hidden rounded-md border border-border bg-surface-alt p-2">
      <img
        src={imageSrc}
        alt={altText}
        loading="lazy"
        decoding="async"
        onError={() => setLoadFailed(true)}
        className="max-h-full max-w-full object-contain"
      />
    </figure>
  );
}
