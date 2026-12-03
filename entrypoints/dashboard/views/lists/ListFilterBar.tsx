import type { Difficulty } from '../../../../src/domain/types';
import { Button, ChipMenu, Segmented, type ChipMenuOption } from '../../../../src/ui/components';
import { Icon } from '../../../../src/ui/Icon';
import type { FacetOption } from '../problem-filters';
import { CountHint } from '../problems/ProblemFilterBar';
import {
  hasActiveListFilters,
  type ListFilters,
  type ListStatusCounts,
  type ListStatusFilter,
} from './lists-model';

export interface ListFilterBarProps {
  readonly allExpanded: boolean;
  readonly difficulties: readonly FacetOption<Difficulty>[];
  readonly filters: ListFilters;
  readonly onChange: (patch: Partial<ListFilters>) => void;
  readonly onReset: () => void;
  readonly onToggleExpandAll: () => void;
  readonly resultCount: number;
  readonly statusCounts: ListStatusCounts;
  readonly total: number;
}

export function ListFilterBar(props: ListFilterBarProps): React.ReactElement {
  const { filters, onChange } = props;
  const filtered = hasActiveListFilters(filters);
  const difficultyOptions: ChipMenuOption<Difficulty>[] = props.difficulties.map((facet) => ({
    value: facet.value,
    label: facet.label,
    hint: <CountHint count={facet.count} />,
  }));
  return (
    <div className="pfilters lfilters">
      <label className="field psearch">
        <Icon name="search" size={15} />
        <input
          aria-label="搜索题单题目"
          onChange={(event) => onChange({ search: event.target.value })}
          placeholder="搜索题号、标题或章节"
          type="search"
          value={filters.search}
        />
      </label>
      <ListStatusSegment counts={props.statusCounts} onChange={(status) => onChange({ status })} value={filters.status} />
      <ChipMenu
        label="难度"
        onChange={(difficulties) => onChange({ difficulties })}
        options={difficultyOptions}
        selected={filters.difficulties}
      />
      <span className="pfilters-spacer" />
      {filtered && (
        <span className="pfilters-result">
          <span aria-live="polite" className="num">{props.resultCount} / {props.total} 题</span>
          <Button onClick={props.onReset} size="sm" tone="ghost">清除筛选</Button>
        </span>
      )}
      {!filtered && (
        <Button onClick={props.onToggleExpandAll} size="sm" tone="ghost">
          {props.allExpanded ? '折叠全部章节' : '展开全部章节'}
        </Button>
      )}
    </div>
  );
}

function ListStatusSegment({ counts, onChange, value }: {
  readonly counts: ListStatusCounts;
  readonly onChange: (value: ListStatusFilter) => void;
  readonly value: ListStatusFilter;
}): React.ReactElement {
  const option = (status: ListStatusFilter, label: string, count: number) => ({
    value: status,
    label: <>{label} <span className="seg-count num">{count}</span></>,
    ariaLabel: `${label}（${count}）`,
  });
  return (
    <Segmented
      ariaLabel="按刷题状态筛选"
      onChange={onChange}
      options={[
        option('ALL', '全部', counts.all),
        option('TODO', '未刷', counts.todo),
        option('PRACTICED', '已刷', counts.practiced),
        option('DUE', '待复习', counts.due),
      ]}
      value={value}
    />
  );
}
