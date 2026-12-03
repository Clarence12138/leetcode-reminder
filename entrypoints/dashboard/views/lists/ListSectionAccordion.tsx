import type { ProblemListEntry } from '../../../../src/domain/practice-plan';
import type { BuiltinProblemListId } from '../../../../src/domain/problem-lists';
import type { Settings } from '../../../../src/domain/types';
import { Button, buttonClassName, Card, cx, DifficultyBadge, EmptyState, Meter, Pill } from '../../../../src/ui/components';
import { Icon } from '../../../../src/ui/Icon';
import {
  describeListEntryDue,
  entryActionUrl,
  type FilteredSection,
} from './lists-model';

export function ListSectionAccordion({
  collapsedIds,
  forceExpanded,
  listId,
  onResetFilters,
  onToggleSection,
  sections,
  settings,
}: {
  readonly collapsedIds: ReadonlySet<string>;
  readonly forceExpanded: boolean;
  readonly listId: BuiltinProblemListId;
  readonly onResetFilters: () => void;
  readonly onToggleSection: (sectionId: string) => void;
  readonly sections: readonly FilteredSection[];
  readonly settings: Pick<Settings, 'resetCodeOnReview'>;
}): React.ReactElement {
  if (sections.length === 0) {
    return (
      <Card padded={false}>
        <EmptyState
          action={<Button onClick={onResetFilters} size="sm">清除筛选</Button>}
          description="换个关键词或放宽筛选条件试试。"
          icon="search"
          title="没有符合条件的题目"
        />
      </Card>
    );
  }
  return (
    <div className="lsections">
      {sections.map(({ entries, section }) => {
        const expanded = forceExpanded || !collapsedIds.has(section.section.id);
        return (
          <SectionBlock
            entries={entries}
            expanded={expanded}
            key={section.section.id}
            listId={listId}
            onToggle={() => onToggleSection(section.section.id)}
            section={section}
            settings={settings}
          />
        );
      })}
    </div>
  );
}

function SectionBlock({ entries, expanded, listId, onToggle, section, settings }: {
  readonly entries: readonly ProblemListEntry[];
  readonly expanded: boolean;
  readonly listId: BuiltinProblemListId;
  readonly onToggle: () => void;
  readonly section: FilteredSection['section'];
  readonly settings: Pick<Settings, 'resetCodeOnReview'>;
}): React.ReactElement {
  const completed = section.practiced === section.total && section.total > 0;
  return (
    <Card className={cx('lsec', completed && 'is-complete')} padded={false}>
      <button
        aria-expanded={expanded}
        className="lsec-head"
        onClick={onToggle}
        type="button"
      >
        <Icon className={cx('lsec-chev', expanded && 'is-open')} name="chevron" size={15} />
        <strong className="lsec-name">{section.section.name}</strong>
        {section.due > 0 && <Pill tone="pending">{section.due} 题待复习</Pill>}
        <span className="lsec-spacer" />
        <span className="lsec-count num">{section.practiced} / {section.total}</span>
        <Meter className="lsec-meter" label={`${section.section.name}进度`} max={section.total} soft value={section.practiced} />
      </button>
      {expanded && (
        <ul className="lsec-list">
          {entries.map((entry) => (
            <EntryRow entry={entry} key={entry.item.slug} listId={listId} settings={settings} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function EntryRow({ entry, listId, settings }: {
  readonly entry: ProblemListEntry;
  readonly listId: BuiltinProblemListId;
  readonly settings: Pick<Settings, 'resetCodeOnReview'>;
}): React.ReactElement {
  const href = entryActionUrl(entry, listId, settings);
  const due = describeListEntryDue(entry);
  const actionLabel = entry.status === 'DUE' ? '去复习' : entry.status === 'TODO' ? '去刷题' : '再刷';
  return (
    <li className={cx('lrow', `is-${entry.status.toLowerCase()}`)}>
      <StatusDot status={entry.status} />
      <a className="lrow-link" href={href} rel="noreferrer" target="_blank">
        <span className="lrow-no num">{entry.item.frontendId}.</span>
        <b>{entry.item.title}</b>
        <Icon className="lrow-ext" name="external" size={12} />
      </a>
      <DifficultyBadge difficulty={entry.item.difficulty} />
      <span className={cx('lrow-due num', `tone-${due.tone}`)}>{due.text}</span>
      <a
        className={buttonClassName({
          className: 'lrow-act',
          size: 'sm',
          tone: entry.status === 'DUE' || entry.status === 'TODO' ? 'secondary' : 'ghost',
        })}
        href={href}
        rel="noreferrer"
        target="_blank"
      >
        {actionLabel}
      </a>
    </li>
  );
}

function StatusDot({ status }: { readonly status: ProblemListEntry['status'] }): React.ReactElement {
  if (status === 'DONE') {
    return <span aria-label="已刷" className="ldot is-done" title="已刷"><Icon name="check" size={11} /></span>;
  }
  if (status === 'DUE') {
    return <span aria-label="待复习" className="ldot is-due" title="待复习" />;
  }
  if (status === 'PENDING') {
    return <span aria-label="待评估" className="ldot is-pending" title="待评估" />;
  }
  if (status === 'PAUSED') {
    return <span aria-label="已暂停" className="ldot is-paused" title="已暂停"><Icon name="minus" size={11} /></span>;
  }
  return <span aria-label="未刷" className="ldot is-todo" title="未刷" />;
}
