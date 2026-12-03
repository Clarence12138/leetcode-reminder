import { withPracticeListIntent } from '../leetcode/url';
import {
  getBuiltinProblemList,
  type BuiltinProblemItem,
  type BuiltinProblemList,
  type BuiltinProblemListId,
  type BuiltinProblemSection,
} from './problem-lists';
import { isProblemPaused } from './queue-policy';
import type { NextPractice, ProblemRecord } from './types';

export type ProblemListStatus = 'TODO' | 'DUE' | 'PENDING' | 'DONE' | 'PAUSED';

export interface ProblemListEntry {
  readonly item: BuiltinProblemItem;
  readonly index: number;
  readonly sectionId: string;
  readonly sectionName: string;
  readonly record: ProblemRecord | null;
  readonly status: ProblemListStatus;
}

export interface ProblemListSectionProgress {
  readonly section: BuiltinProblemSection;
  readonly entries: readonly ProblemListEntry[];
  readonly total: number;
  readonly practiced: number;
  readonly todo: number;
  readonly due: number;
}

export interface ProblemListProgress {
  readonly list: BuiltinProblemList;
  readonly total: number;
  readonly practiced: number;
  readonly todo: number;
  readonly due: number;
  readonly pending: number;
  readonly nextTodo: BuiltinProblemItem | null;
  readonly nextTodoSection: string | null;
  readonly firstDue: ProblemRecord | null;
}

export interface ListLookupOptions {
  readonly now?: number;
  readonly excludeSlug?: string;
}

export function practiceProblemUrl(
  item: Pick<BuiltinProblemItem, 'url'>,
  listId: BuiltinProblemListId,
): string {
  return withPracticeListIntent(item.url, listId);
}

export function indexProblemsBySlug(problems: readonly ProblemRecord[]): ReadonlyMap<string, ProblemRecord> {
  return new Map(problems.map((problem) => [problem.slug, problem]));
}

export function classifyListEntryStatus(
  record: ProblemRecord | null,
  now: number,
): ProblemListStatus {
  if (!record) return 'TODO';
  if (isProblemPaused(record)) return 'PAUSED';
  if (record.nextReviewAt === null) return 'PENDING';
  if (record.nextReviewAt <= now) return 'DUE';
  return 'DONE';
}

export function buildListSections(
  listId: BuiltinProblemListId,
  problems: readonly ProblemRecord[],
  now = Date.now(),
): readonly ProblemListSectionProgress[] {
  const list = getBuiltinProblemList(listId);
  const bySlug = indexProblemsBySlug(problems);
  let cursor = 0;
  return list.sections.map((section) => {
    const entries = section.items.map((item): ProblemListEntry => {
      cursor += 1;
      const record = bySlug.get(item.slug) ?? null;
      return {
        item,
        index: cursor,
        sectionId: section.id,
        sectionName: section.name,
        record,
        status: classifyListEntryStatus(record, now),
      };
    });
    return summarizeSection(section, entries);
  });
}

function summarizeSection(
  section: BuiltinProblemSection,
  entries: readonly ProblemListEntry[],
): ProblemListSectionProgress {
  let practiced = 0;
  let due = 0;
  for (const entry of entries) {
    if (entry.record) practiced += 1;
    if (entry.status === 'DUE') due += 1;
  }
  return {
    section,
    entries,
    total: entries.length,
    practiced,
    todo: entries.length - practiced,
    due,
  };
}

export function computeListProgress(
  listId: BuiltinProblemListId,
  problems: readonly ProblemRecord[],
  options: ListLookupOptions = {},
): ProblemListProgress {
  const now = options.now ?? Date.now();
  const list = getBuiltinProblemList(listId);
  const sections = buildListSections(listId, problems, now);
  return reduceListProgress(list, sections, options.excludeSlug);
}

function reduceListProgress(
  list: BuiltinProblemList,
  sections: readonly ProblemListSectionProgress[],
  excludeSlug: string | undefined,
): ProblemListProgress {
  let practiced = 0;
  let due = 0;
  let pending = 0;
  let nextTodo: BuiltinProblemItem | null = null;
  let nextTodoSection: string | null = null;
  let firstDue: ProblemRecord | null = null;
  for (const entry of sections.flatMap((section) => section.entries)) {
    if (entry.record) practiced += 1;
    if (entry.status === 'DUE') {
      due += 1;
      if (!firstDue) firstDue = entry.record;
    }
    if (entry.status === 'PENDING') pending += 1;
    if (!nextTodo && entry.status === 'TODO' && entry.item.slug !== excludeSlug) {
      nextTodo = entry.item;
      nextTodoSection = entry.sectionName;
    }
  }
  return {
    list,
    total: list.items.length,
    practiced,
    todo: list.items.length - practiced,
    due,
    pending,
    nextTodo,
    nextTodoSection,
    firstDue,
  };
}

export function pickNextPracticeProblem(
  listId: BuiltinProblemListId,
  problems: readonly ProblemRecord[],
  options: ListLookupOptions = {},
): NextPractice | null {
  const progress = computeListProgress(listId, problems, options);
  if (!progress.nextTodo || !progress.nextTodoSection) return null;
  return {
    listId,
    listName: progress.list.name,
    listShortName: progress.list.shortName,
    sectionName: progress.nextTodoSection,
    problem: progress.nextTodo,
    url: practiceProblemUrl(progress.nextTodo, listId),
    remainingCount: progress.todo,
    practicedCount: progress.practiced,
    totalCount: progress.total,
  };
}
