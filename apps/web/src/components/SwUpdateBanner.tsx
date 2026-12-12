import { RefreshCw, X } from 'lucide-react';

export interface SwUpdateBannerProps {
  readonly isApplying: boolean;
  readonly onReload: () => void;
  readonly onDismiss: () => void;
}

/**
 * Plain-English reload prompt shown only outside active exam attempts (`FR-026`).
 */
export function SwUpdateBanner(props: SwUpdateBannerProps): React.JSX.Element {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-labelledby="sw-update-heading"
      className="mb-5 flex flex-col gap-3 rounded-lg border border-info bg-[var(--ep-color-info-bg)] p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <RefreshCw
          className="mt-0.5 h-5 w-5 shrink-0 text-info"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <h2 id="sw-update-heading" className="text-[1rem] font-semibold text-text">
            App update ready
          </h2>
          <p className="mt-0.5 text-[0.875rem] leading-[1.5] text-text">
            A newer version of Exit_Pass is ready. Reload to use the latest update.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
        <button
          type="button"
          disabled={props.isApplying}
          onClick={props.onReload}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md bg-primary px-4 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <RefreshCw className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{props.isApplying ? 'Reloading...' : 'Reload now'}</span>
        </button>

        <button
          type="button"
          disabled={props.isApplying}
          onClick={props.onDismiss}
          className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <X className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Later</span>
        </button>
      </div>
    </section>
  );
}
