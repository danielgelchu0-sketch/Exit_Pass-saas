import { Check, Flag, X } from 'lucide-react';
import { getNavigatorTileState, type NavigatorTileState } from '../lib/exam-session.ts';

export interface NavigatorItemSummary {
  readonly questionId: string;
  readonly sortOrder: number;
  readonly isAnswered: boolean;
  readonly isFlagged: boolean;
}

export interface ExamNavigatorProps {
  readonly items: readonly NavigatorItemSummary[];
  readonly currentIndex: number;
  readonly isOpenMobile: boolean;
  readonly isTimedMode: boolean;
  readonly isSubmitting: boolean;
  readonly onSelectIndex: (index: number) => void;
  readonly onCloseMobile: () => void;
  readonly onRequestSubmit: () => void;
}

function tileClasses(state: NavigatorTileState): string {
  switch (state) {
    case 'current':
      return 'border-2 border-primary bg-primary text-on-primary font-bold';
    case 'flagged':
      return 'border border-accent bg-[var(--ep-color-warning-bg)] text-accent font-semibold';
    case 'answered':
      return 'border border-primary bg-[var(--ep-color-success-bg)] text-success font-semibold';
    case 'unvisited':
      return 'border border-border bg-surface text-text hover:bg-surface-alt';
  }
}

function tileAriaState(state: NavigatorTileState): string {
  switch (state) {
    case 'current':
      return 'current question';
    case 'flagged':
      return 'marked for review';
    case 'answered':
      return 'answered';
    case 'unvisited':
      return 'not answered';
  }
}

function NavigatorContent(props: {
  readonly items: readonly NavigatorItemSummary[];
  readonly currentIndex: number;
  readonly isTimedMode: boolean;
  readonly isSubmitting: boolean;
  readonly onSelectIndex: (index: number) => void;
  readonly onCloseMobile?: (() => void) | undefined;
  readonly onRequestSubmit: () => void;
}): React.JSX.Element {
  const answeredCount = props.items.filter((item) => item.isAnswered).length;
  const flaggedCount = props.items.filter((item) => item.isFlagged).length;

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h2 className="text-[1.125rem] font-semibold text-text">Questions</h2>
          <p className="text-[0.875rem] text-muted">
            {answeredCount} of {props.items.length} answered
            {flaggedCount > 0 ? ` · ${flaggedCount} for review` : ''}
          </p>
        </div>

        {props.onCloseMobile !== undefined && (
          <button
            type="button"
            onClick={props.onCloseMobile}
            aria-label="Close question list"
            className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border border-border bg-surface text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-3 text-[0.875rem] text-muted" aria-label="Legend">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm bg-primary" aria-hidden="true" />
          <span>Current</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Check className="h-4 w-4 text-success" strokeWidth={1.75} aria-hidden="true" />
          <span>Answered</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Flag className="h-4 w-4 text-accent" strokeWidth={1.75} aria-hidden="true" />
          <span>For review</span>
        </span>
      </div>

      <div className="grid max-h-[50vh] grid-cols-5 gap-2 overflow-y-auto pr-1 lg:max-h-[calc(100vh-20rem)]">
        {props.items.map((item, idx) => {
          const state = getNavigatorTileState({
            isCurrent: idx === props.currentIndex,
            isFlagged: item.isFlagged,
            isAnswered: item.isAnswered,
          });
          return (
            <button
              key={item.questionId}
              type="button"
              onClick={() => {
                props.onSelectIndex(idx);
                props.onCloseMobile?.();
              }}
              aria-current={idx === props.currentIndex ? 'step' : undefined}
              aria-label={`Question ${idx + 1}, ${tileAriaState(state)}`}
              className={`relative inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md text-[0.875rem] tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${tileClasses(state)}`}
            >
              <span>{idx + 1}</span>
              {item.isFlagged && (
                <Flag
                  className="absolute right-1 top-1 h-3 w-3"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              )}
              {!item.isFlagged && item.isAnswered && idx !== props.currentIndex && (
                <Check
                  className="absolute right-1 top-1 h-3 w-3"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-auto border-t border-border pt-3">
        <button
          type="button"
          disabled={props.isSubmitting}
          onClick={props.onRequestSubmit}
          className="inline-flex min-h-[48px] w-full items-center justify-center rounded-md bg-primary px-4 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          {props.isTimedMode ? 'Submit Exam' : 'Finish Practice'}
        </button>
      </div>
    </div>
  );
}

/**
 * Responsive Question Navigator:
 * - Desktop (`>= 1024px`): persistent `288px` (`18rem`) left rail.
 * - Mobile (`< 1024px`): bottom overlay sheet when toggled open.
 */
export function ExamNavigator(props: ExamNavigatorProps): React.JSX.Element {
  return (
    <>
      <aside
        aria-label="Question navigator"
        className="hidden lg:block lg:w-[18rem] lg:shrink-0 lg:self-start lg:sticky lg:top-[4.5rem] lg:rounded-lg lg:border lg:border-border lg:bg-surface lg:p-4"
      >
        <NavigatorContent
          items={props.items}
          currentIndex={props.currentIndex}
          isTimedMode={props.isTimedMode}
          isSubmitting={props.isSubmitting}
          onSelectIndex={props.onSelectIndex}
          onRequestSubmit={props.onRequestSubmit}
        />
      </aside>

      {props.isOpenMobile && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-black/45 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Question navigator"
        >
          <div className="w-full rounded-t-xl border-t border-border bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] shadow-[var(--ep-shadow-sheet)]">
            <NavigatorContent
              items={props.items}
              currentIndex={props.currentIndex}
              isTimedMode={props.isTimedMode}
              isSubmitting={props.isSubmitting}
              onSelectIndex={props.onSelectIndex}
              onCloseMobile={props.onCloseMobile}
              onRequestSubmit={() => {
                props.onCloseMobile();
                props.onRequestSubmit();
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}
