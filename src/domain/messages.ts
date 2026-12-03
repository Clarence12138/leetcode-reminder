import type { BuiltinProblemListId } from './problem-lists';
import type {
  BackupV2,
  DailySummary,
  DetectionIssue,
  HistoryImportResult,
  HistoryRatingMode,
  LeetCodeHistoryProblem,
  MasteryRating,
  NextReview,
  ProblemMetadata,
  ReviewContext,
  ReviewPreview,
  Settings,
  SubmissionReview,
  SubmissionTrigger,
} from './types';

export type ExtensionRequest =
  | { readonly type: 'history.start'; readonly payload: { readonly rating: HistoryRatingMode } }
  | { readonly type: 'history.cancel' }
  | {
      readonly type: 'submission.accepted';
      readonly payload: {
        readonly metadata: ProblemMetadata;
        readonly submissionId: string;
        readonly trigger: SubmissionTrigger;
        readonly acceptedAt: number;
      };
    }
  | {
      readonly type: 'submission.rate';
      readonly payload: {
        readonly submissionId: string;
        readonly rating: MasteryRating;
      };
    }
  | {
      readonly type: 'submission.discard';
      readonly payload: {
        readonly submissionId: string;
      };
    }
  | {
      /** 撤销评分：把已评分提交恢复为待评估，并重算排期。 */
      readonly type: 'submission.unrate';
      readonly payload: {
        readonly submissionId: string;
        /** 本次要撤销的评分；与当前评分不一致时拒绝（已在别处改过）。 */
        readonly rating?: MasteryRating;
      };
    }
  | {
      readonly type: 'review.next';
      readonly payload?: {
        readonly excludeProblemId?: string;
        readonly listId?: BuiltinProblemListId;
      };
    }
  | {
      readonly type: 'review.context';
      readonly payload: {
        readonly problemId: string;
      };
    }
  | {
      readonly type: 'review.preview';
      readonly payload: {
        readonly problemId: string;
        readonly submissionId: string;
      };
    }
  | {
      readonly type: 'dashboard.query';
      readonly payload?: {
        readonly search?: string;
        readonly difficulty?: string;
        readonly tag?: string;
      };
    }
  | {
      readonly type: 'settings.update';
      readonly payload: Partial<Settings>;
    }
  | { readonly type: 'settings.get' }
  | { readonly type: 'backup.export' }
  | {
      readonly type: 'backup.import';
      readonly payload: {
        readonly backup: unknown;
        readonly mode: 'merge' | 'replace';
      };
    }
  | {
      readonly type: 'history.import';
      readonly payload: {
        readonly problems: readonly LeetCodeHistoryProblem[];
        readonly rating: HistoryRatingMode;
      };
    }
  | {
      readonly type: 'issue.record';
      readonly payload: Omit<DetectionIssue, 'id'>;
    }
  | {
      readonly type: 'issue.mark-read';
      readonly payload: { readonly issueIds: readonly number[] };
    }
  | {
      readonly type: 'issue.resolve';
      readonly payload: { readonly issueIds: readonly number[] };
    }
  | { readonly type: 'notification.test' }
  | { readonly type: 'data.clear' }
  | {
      readonly type: 'problem.delete';
      readonly payload: { readonly problemIds: readonly string[] };
    }
  | {
      readonly type: 'problem.set-paused';
      readonly payload: { readonly problemIds: readonly string[]; readonly paused: boolean };
    }
  | {
      readonly type: 'problem.set-group';
      readonly payload: { readonly problemIds: readonly string[]; readonly groupId: string | null };
    }
  | {
      readonly type: 'problem.apply-list-group';
      readonly payload: {
        readonly listIds: readonly BuiltinProblemListId[];
        readonly groupId: string | null;
      };
    };

export type ExtensionResponse =
  | { readonly ok: true; readonly data?: unknown }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

export type TypedResponse<T extends ExtensionRequest['type']> =
  T extends 'submission.accepted'
    ? {
        readonly created: boolean;
        readonly review: SubmissionReview;
        readonly nextReviewAt: number | null;
      }
    : T extends 'submission.rate' | 'submission.unrate'
      ? { readonly review: SubmissionReview; readonly nextReviewAt: number | null }
      : T extends 'submission.discard'
        ? { readonly problemDeleted: boolean }
      : T extends 'review.preview'
        ? ReviewPreview
      : T extends 'review.next'
        ? NextReview
      : T extends 'review.context'
        ? ReviewContext
      : T extends 'dashboard.query'
        ? DailySummary
        : T extends 'settings.get' | 'settings.update'
          ? Settings
          : T extends 'backup.export'
            ? BackupV2
            : T extends 'issue.mark-read' | 'issue.resolve'
              ? { readonly updatedCount: number }
              : T extends 'problem.delete'
                ? { readonly deletedCount: number }
                : T extends 'problem.set-paused' | 'problem.set-group'
                  ? { readonly updatedCount: number }
                  : T extends 'problem.apply-list-group'
                    ? { readonly updatedCount: number; readonly matchedCount: number }
                    : T extends 'history.import'
                      ? HistoryImportResult
                      : unknown;
