import { useMemo, useState } from 'react';
import {
  buildListSections,
  computeListProgress,
  type ProblemListProgress,
} from '../../../src/domain/practice-plan';
import {
  BUILTIN_PROBLEM_LISTS,
  type BuiltinProblemListId,
} from '../../../src/domain/problem-lists';
import type { DailySummary, Settings } from '../../../src/domain/types';
import { sendExtensionRequest } from '../../../src/shared/messaging';
import { PageHeading, useToast } from '../../../src/ui/components';
import { ListFilterBar } from './lists/ListFilterBar';
import { ListHeroCard } from './lists/ListHeroCard';
import {
  countEntriesByStatus,
  EMPTY_LIST_FILTERS,
  filterListSections,
  hasActiveListFilters,
  listDifficultyFacets,
  type ListFilters,
} from './lists/lists-model';
import { ListSectionAccordion } from './lists/ListSectionAccordion';
import { ListSwitcher } from './lists/ListSwitcher';
import './lists/lists.css';

const EMPTY_SET: ReadonlySet<string> = new Set();

export function ListsView({ refresh, settings, summary }: {
  readonly refresh: () => Promise<void>;
  readonly settings: Settings;
  readonly summary: DailySummary;
}): React.ReactElement {
  const model = useListsViewModel(summary.problems, settings.activePracticeListId);
  const { busy, toggleActive } = useActivePracticeToggle(settings, refresh);
  const { currentProgress, filtered, filteredSections, selectedId } = model;
  return (
    <div className="view-content lists-view">
      <PageHeading
        description="按预设高频题单顺序刷题，通过后自动纳入复习计划；也可设为当前主刷题单，在弹窗与概览一键继续。"
        title="预设题单"
      />
      <ListSwitcher
        activeListId={settings.activePracticeListId}
        items={model.listProgresses}
        onSelect={model.selectList}
        selectedId={selectedId}
      />
      <ListHeroCard
        busy={busy}
        isActivePractice={settings.activePracticeListId === selectedId}
        onToggleActive={() => void toggleActive(selectedId)}
        progress={currentProgress}
        settings={settings}
      />
      <ListFilterBar
        allExpanded={model.allExpanded}
        difficulties={model.difficulties}
        filters={model.filters}
        onChange={model.patchFilters}
        onReset={model.resetFilters}
        onToggleExpandAll={model.toggleExpandAll}
        resultCount={model.resultCount}
        statusCounts={model.statusCounts}
        total={currentProgress.total}
      />
      <ListSectionAccordion
        collapsedIds={model.collapsedIds}
        forceExpanded={filtered}
        listId={selectedId}
        onResetFilters={model.resetFilters}
        onToggleSection={model.toggleSection}
        sections={filteredSections}
        settings={settings}
      />
    </div>
  );
}

function useListsViewModel(
  problems: DailySummary['problems'],
  activeListId: BuiltinProblemListId | null,
) {
  const [selectedId, setSelectedId] = useState<BuiltinProblemListId>(() => activeListId ?? 'hot-100');
  const [filters, setFilters] = useState<ListFilters>(EMPTY_LIST_FILTERS);
  const [collapsedByList, setCollapsedByList] = useState<Readonly<Record<string, ReadonlySet<string>>>>({});

  const listProgresses = useMemo<readonly ProblemListProgress[]>(
    () => BUILTIN_PROBLEM_LISTS.map((list) => computeListProgress(list.id, problems)),
    [problems],
  );
  const currentProgress = listProgresses.find((item) => item.list.id === selectedId) ?? listProgresses[0]!;
  const sections = useMemo(() => buildListSections(selectedId, problems), [selectedId, problems]);
  const filteredSections = useMemo(() => filterListSections(sections, filters), [sections, filters]);
  const statusCounts = useMemo(() => countEntriesByStatus(sections, filters), [sections, filters]);
  const difficulties = useMemo(() => listDifficultyFacets(sections), [sections]);
  const collapsedIds = collapsedByList[selectedId] ?? EMPTY_SET;
  const allExpanded = collapsedIds.size === 0;

  return {
    allExpanded,
    collapsedIds,
    currentProgress,
    difficulties,
    filtered: hasActiveListFilters(filters),
    filteredSections,
    filters,
    listProgresses,
    resultCount: filteredSections.reduce((sum, item) => sum + item.entries.length, 0),
    selectedId,
    statusCounts,
    patchFilters: (patch: Partial<ListFilters>) => setFilters((current) => ({ ...current, ...patch })),
    resetFilters: () => setFilters(EMPTY_LIST_FILTERS),
    selectList: (id: BuiltinProblemListId) => {
      setSelectedId(id);
      setFilters(EMPTY_LIST_FILTERS);
    },
    toggleSection: (sectionId: string) => setCollapsedByList((prev) => toggleCollapsed(prev, selectedId, sectionId)),
    toggleExpandAll: () => setCollapsedByList((prev) => ({
      ...prev,
      [selectedId]: allExpanded ? new Set(sections.map((item) => item.section.id)) : new Set(),
    })),
  };
}

function toggleCollapsed(
  prev: Readonly<Record<string, ReadonlySet<string>>>,
  listId: BuiltinProblemListId,
  sectionId: string,
): Readonly<Record<string, ReadonlySet<string>>> {
  const next = new Set(prev[listId] ?? []);
  if (next.has(sectionId)) next.delete(sectionId);
  else next.add(sectionId);
  return { ...prev, [listId]: next };
}

function useActivePracticeToggle(settings: Settings, refresh: () => Promise<void>) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const toggleActive = async (listId: BuiltinProblemListId): Promise<void> => {
    setBusy(true);
    const nextId = settings.activePracticeListId === listId ? null : listId;
    try {
      await sendExtensionRequest({
        type: 'settings.update',
        payload: { activePracticeListId: nextId },
      });
      await refresh();
      toast.show({
        tone: 'success',
        message: nextId ? '已设为当前主刷题单，弹窗和概览可直接继续刷' : '已取消当前主刷题单',
      });
    } catch (cause) {
      toast.show({
        tone: 'error',
        message: cause instanceof Error ? cause.message : '更新主刷题单失败',
      });
    } finally {
      setBusy(false);
    }
  };
  return { busy, toggleActive };
}
