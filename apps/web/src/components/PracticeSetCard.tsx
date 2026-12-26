import { Clock, FileText, Lock, Play } from 'lucide-react';
import type { BlueprintModuleItem } from '../lib/api-client.ts';

export interface PracticeSetCardProps {
  readonly module: BlueprintModuleItem;
  readonly hasActivePass: boolean;
  readonly starting: boolean;
  onStartPractice: (module: BlueprintModuleItem) => void;
  onUnlock: () => void;
}

const badgeClasses =
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.7rem] font-bold uppercase tracking-wide';

export function PracticeSetCard(props: PracticeSetCardProps): React.JSX.Element {
  const isLocked = !props.hasActivePass;

  const cardClasses = `overflow-hidden rounded-lg border p-4 transition-colors ${
    isLocked
      ? 'border-border bg-surface hover:border-primary'
      : 'border-primary/40 bg-surface-alt hover:border-primary'
  }`;

  return (
    <li className={cardClasses}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <button
          type="button"
          onClick={isLocked ? props.onUnlock : undefined}
          disabled={props.starting && !isLocked}
          className="min-w-0 flex-1 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          aria-label={`${props.module.title}: ${isLocked ? 'Unlock MoE blueprint topic drill' : 'Start MoE blueprint topic drill'}`}
        >
          <span className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[0.7rem] font-bold uppercase tracking-wide bg-surface text-muted">
              <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              MoE Blueprint Topic Drills
            </span>
            <span
              className={`${badgeClasses} ${
                isLocked
                  ? 'border-warning bg-[var(--ep-color-warning-bg)] text-text'
                  : 'border-primary bg-[var(--ep-color-info-bg)] text-primary'
              }`}
            >
              {isLocked ? (
                <Lock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              )}
              {isLocked ? 'Locked' : 'Full Access'}
            </span>
          </span>
          <span className="mt-2 block text-[1rem] font-semibold leading-snug text-text">
            {props.module.title}
          </span>
          <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-muted">
            <span className="inline-flex items-center gap-1">
              <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {props.module.questionCount} questions
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              Practice Mode
            </span>
            <span>{props.module.weightPercent}% of Official Exam</span>
          </span>
        </button>

        <div className="flex flex-wrap gap-2 sm:shrink-0">
          <button
            type="button"
            disabled={props.starting}
            onClick={isLocked ? props.onUnlock : () => props.onStartPractice(props.module)}
            className="ep-btn-primary min-h-[44px] px-3.5 text-[0.875rem] font-semibold"
          >
            {isLocked ? (
              <Lock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{isLocked ? 'Unlock Practice' : 'Start Practice'}</span>
          </button>
        </div>
      </div>
      {isLocked && (
        <p className="mt-2 text-[0.8125rem] text-muted">
          Purchase Full Access to open this MoE blueprint topic drill in Practice Mode with instant
          feedback.
        </p>
      )}
    </li>
  );
}
