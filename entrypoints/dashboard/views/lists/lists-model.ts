import {
  practiceProblemUrl,
  type ProblemListEntry,
  type ProblemListSectionProgress,
} from '../../../../src/domain/practice-plan';
import type { BuiltinProblemListId } from '../../../../src/domain/problem-lists';
import type { Difficulty, Settings } from '../../../../src/domain/types';
import { withReviewResetIntent } from '../../../../src/leetcode/url';
import { calendarDaysBetween, difficultyLabel, formatDate, formatInDisplayZone } from '../../../../src/ui/format';
import type { FacetOption } from '../problem-filters';

export type ListStatusFilter = 'ALL' | 'TODO' | 'PRACTICED' | 'DUE';

export type ListFilters = Readonly<{
  search: string;
  status: ListStatusFilter;
  difficulties: readonly Difficulty[];
}>;

export const EMPTY_LIST_FILTERS: ListFilters = {
  search: '',
  status: 'ALL',
  difficulties: [],
};

export interface ListStatusCounts {
  readonly all: number;
  readonly todo: number;
  readonly practiced: number;
  readonly due: number;
}

export interface FilteredSection {
  readonly section: ProblemListSectionProgress;
  readonly entries: readonly ProblemListEntry[];
}

const DIFFICULTIES: readonly Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];

export function hasActiveListFilters(filters: ListFilters): boolean {
  return filters.search.trim() !== '' || filters.status !== 'ALL' || filters.difficulties.length > 0;
}

export function filterListSections(
  sections: readonly ProblemListSectionProgress[],
  filters: ListFilters,
): readonly FilteredSection[] {
  const query = filters.search.trim().toLocaleLowerCase('zh-CN');
  const result: FilteredSection[] = [];
  for (const section of sections) {
    const entries = section.entries.filter((entry) => matchesEntry(entry, filters, query));
    if (entries.length > 0) result.push({ section, entries });
  }
  return result;
}

export function countEntriesByStatus(
  sections: readonly ProblemListSectionProgress[],
  filters: ListFilters,
): ListStatusCounts {
  const query = filters.search.trim().toLocaleLowerCase('zh-CN');
  const baseFilters: ListFilters = { ...filters, status: 'ALL' };
  let all = 0;
  let todo = 0;
  let practiced = 0;
  let due = 0;
  for (const entry of sections.flatMap((section) => section.entries)) {
    if (!matchesEntry(entry, baseFilters, query)) continue;
    all += 1;
    if (entry.status === 'TODO') todo += 1;
    else practiced += 1;
    if (entry.status === 'DUE') due += 1;
  }
  return { all, todo, practiced, due };
}

export function listDifficultyFacets(
  sections: readonly ProblemListSectionProgress[],
): readonly FacetOption<Difficulty>[] {
  const entries = sections.flatMap((section) => section.entries);
  return DIFFICULTIES.map((value) => ({
    value,
    label: difficultyLabel[value],
    count: entries.filter((entry) => entry.item.difficulty === value).length,
  }));
}

export function entryActionUrl(
  entry: ProblemListEntry,
  listId: BuiltinProblemListId,
  settings: Pick<Settings, 'resetCodeOnReview'>,
): string {
  if (entry.status === 'DUE' && entry.record) {
    return settings.resetCodeOnReview ? withReviewResetIntent(entry.record.url) : entry.record.url;
  }
  return practiceProblemUrl(entry.item, listId);
}

export function describeListEntryDue(entry: ProblemListEntry): {
  readonly text: string;
  readonly tone: 'todo' | 'due' | 'pending' | 'paused' | 'done';
} {
  if (entry.status === 'TODO') return { text: '未刷', tone: 'todo' };
  if (entry.status === 'PAUSED') return { text: '已暂停', tone: 'paused' };
  if (entry.status === 'PENDING' || !entry.record?.nextReviewAt) return { text: '待评估', tone: 'pending' };
  return formatScheduledDue(entry.record.nextReviewAt);
}

function formatScheduledDue(timestamp: number): { readonly text: string; readonly tone: 'due' | 'done' } {
  const days = calendarDaysBetween(timestamp);
  if (days < 0) return { text: `逾期 ${-days} 天`, tone: 'due' };
  if (days === 0) return { text: '今天到期', tone: 'due' };
  if (days === 1) return { text: '明天复习', tone: 'done' };
  if (days < 14) return { text: `${days} 天后复习`, tone: 'done' };
  const sameYear = formatInDisplayZone(timestamp, { year: 'numeric' }) === formatInDisplayZone(Date.now(), { year: 'numeric' });
  const date = sameYear ? formatInDisplayZone(timestamp, { month: 'short', day: 'numeric' }) : formatDate(timestamp);
  return { text: `${date} 复习`, tone: 'done' };
}

function matchesEntry(entry: ProblemListEntry, filters: ListFilters, query: string): boolean {
  if (!matchesStatus(entry, filters.status)) return false;
  if (filters.difficulties.length > 0 && !filters.difficulties.includes(entry.item.difficulty)) return false;
  if (!query) return true;
  return [entry.item.frontendId, entry.item.title, entry.item.slug, entry.sectionName].some((value) =>
    value.toLocaleLowerCase('zh-CN').includes(query),
  );
}

function matchesStatus(entry: ProblemListEntry, status: ListStatusFilter): boolean {
  if (status === 'TODO') return entry.status === 'TODO';
  if (status === 'PRACTICED') return entry.status !== 'TODO';
  if (status === 'DUE') return entry.status === 'DUE';
  return true;
}
