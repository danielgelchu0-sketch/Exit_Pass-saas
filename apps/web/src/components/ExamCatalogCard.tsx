import { CheckCircle2, Clock, FileText, Layers, Lock, Play, Sparkles } from 'lucide-react';
import type { ExamAttemptMode, MockExamItem } from '../lib/api-client.ts';
import { isExitExam, resolveExamTrialKind, type ExamTrialContext } from '../lib/exam-catalog.ts';

export interface ExamCatalogCardProps {
  readonly mock: MockExamItem;
  readonly context: ExamTrialContext;
  readonly starting: boolean;
  readonly onStart: (mode: ExamAttemptMode, mock: MockExamItem) => void;
  readonly onUnlock: (mock: MockExamItem) => void;
}

const badgeClasses =
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.7rem] font-bold uppercase tracking-wide';

function accessBadge(kind: ReturnType<typeof resolveExamTrialKind>): {
  readonly label: string;
  readonly className: string;
  readonly icon: typeof Sparkles | typeof Lock | typeof CheckCircle2;
} {
  switch (kind) {
    case 'full-access':
      return {
        label: 'Full Access',
        className: 'border-success bg-[var(--ep-color-success-bg)] text-success',
        icon: CheckCircle2,
      };
    case 'free-preview':
      return {
        label: 'Free / Sample',
        className: 'border-primary bg-[var(--ep-color-info-bg)] text-primary',
        icon: Sparkles,
      };
    case 'locked':
      return {
        label: 'Locked',
        className: 'border-warning bg-[var(--ep-color-warning-bg)] text-text',
        icon: Lock,
      };
  }
}

export function ExamCatalogCard(props: ExamCatalogCardProps): React.JSX.Element {
  const kind = resolveExamTrialKind(props.mock, props.context);
  const isLocked = kind === 'locked';
  const isFreePreview = kind === 'free-preview';
  const badge = accessBadge(kind);
  const BadgeIcon = badge.icon;
  const TypeIcon = isExitExam(props.mock) ? FileText : Layers;
  const primaryMode: ExamAttemptMode | null = isLocked ? null : 'TIMED';
  const secondaryMode: ExamAttemptMode | null = isLocked ? null : 'TUTOR';

  const primaryLabel = isLocked
    ? 'Unlock / Start Exam'
    : isFreePreview
      ? 'Start free exam'
      : 'Start exam';

  const secondaryLabel = isFreePreview ? 'Practice mode' : 'Practice';

  const handlePrimary = (): void => {
    if (isLocked || primaryMode === null) {
      props.onUnlock(props.mock);
      return;
    }
    props.onStart(primaryMode, props.mock);
  };

  const handleSecondary = (): void => {
    if (isLocked || secondaryMode === null) {
      props.onUnlock(props.mock);
      return;
    }
    props.onStart(secondaryMode, props.mock);
  };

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
          onClick={isLocked ? () => props.onUnlock(props.mock) : undefined}
          disabled={props.starting && !isLocked}
          className="min-w-0 flex-1 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          aria-label={`${props.mock.title}: ${isLocked ? 'Unlock exam' : primaryLabel}`}
        >
          <span className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.7rem] font-bold uppercase tracking-wide ${
                isExitExam(props.mock)
                  ? 'border-primary bg-[var(--ep-color-info-bg)] text-primary'
                  : 'border-border bg-surface text-muted'
              }`}
            >
              <TypeIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {isExitExam(props.mock) ? 'Exit Exam' : 'Model Exam'}
            </span>
            <span className={`${badgeClasses} ${badge.className}`}>
              <BadgeIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {badge.label}
            </span>
          </span>
          <span className="mt-2 block text-[1rem] font-semibold leading-snug text-text">
            {props.mock.title}
          </span>
          <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-muted">
            <span className="inline-flex items-center gap-1">
              <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {props.mock.questionCount} questions
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {props.mock.durationMinutes} min
            </span>
            {props.mock.examYear !== null && props.mock.examYear !== undefined && (
              <span>Year {props.mock.examYear}</span>
            )}
          </span>
        </button>

        <div className="flex flex-wrap gap-2 sm:shrink-0">
          <button
            type="button"
            disabled={props.starting}
            onClick={handlePrimary}
            className="ep-btn-primary min-h-[44px] px-3.5 text-[0.875rem] font-semibold"
          >
            {isLocked ? (
              <Lock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{primaryLabel}</span>
          </button>
          {secondaryMode !== null && (
            <button
              type="button"
              disabled={props.starting}
              onClick={handleSecondary}
              className="ep-btn-secondary min-h-[44px] px-3.5 text-[0.875rem]"
            >
              <span>{secondaryLabel}</span>
            </button>
          )}
        </div>
      </div>
      {isLocked && (
        <p className="mt-2 text-[0.8125rem] text-muted">
          This exam is included in your department catalog. Unlock it to open it in the exam player.
        </p>
      )}
    </li>
  );
}
