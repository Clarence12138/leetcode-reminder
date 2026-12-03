import type { ProblemListProgress } from '../../../../src/domain/practice-plan';
import type { BuiltinProblemListId } from '../../../../src/domain/problem-lists';
import { cx, Meter, Pill } from '../../../../src/ui/components';

export function ListSwitcher({ activeListId, items, onSelect, selectedId }: {
  readonly activeListId: BuiltinProblemListId | null;
  readonly items: readonly ProblemListProgress[];
  readonly onSelect: (id: BuiltinProblemListId) => void;
  readonly selectedId: BuiltinProblemListId;
}): React.ReactElement {
  return (
    <div aria-label="预设题单列表" className="lswitch" role="tablist">
      {items.map((progress) => (
        <ListCard
          isActivePractice={progress.list.id === activeListId}
          key={progress.list.id}
          onSelect={() => onSelect(progress.list.id)}
          progress={progress}
          selected={progress.list.id === selectedId}
        />
      ))}
    </div>
  );
}

function ListCard({ isActivePractice, onSelect, progress, selected }: {
  readonly isActivePractice: boolean;
  readonly onSelect: () => void;
  readonly progress: ProblemListProgress;
  readonly selected: boolean;
}): React.ReactElement {
  const { list, practiced, total } = progress;
  const pct = total > 0 ? Math.round((practiced / total) * 100) : 0;
  return (
    <button
      aria-selected={selected}
      className={cx('card lswitch-card', selected && 'is-selected')}
      onClick={onSelect}
      role="tab"
      type="button"
    >
      <div className="lswitch-top">
        <b>{list.name}</b>
        {isActivePractice && <Pill tone="brand">主刷</Pill>}
      </div>
      <div className="lswitch-meta num">
        <span>已刷 <strong>{practiced}</strong> / {total}</span>
        <em>{pct}%</em>
      </div>
      <Meter label={`${list.name}进度`} max={total} value={practiced} />
    </button>
  );
}
