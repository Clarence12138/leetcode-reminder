import { practiceProblemUrl, type ProblemListProgress } from '../../../../src/domain/practice-plan';
import type { Settings } from '../../../../src/domain/types';
import { withReviewResetIntent } from '../../../../src/leetcode/url';
import { Button, buttonClassName, Card, Meter, Pill } from '../../../../src/ui/components';
import { Icon } from '../../../../src/ui/Icon';

export function ListHeroCard({ busy, isActivePractice, onToggleActive, progress, settings }: {
  readonly busy: boolean;
  readonly isActivePractice: boolean;
  readonly onToggleActive: () => void;
  readonly progress: ProblemListProgress;
  readonly settings: Pick<Settings, 'resetCodeOnReview'>;
}): React.ReactElement {
  const { due, list, practiced, todo, total } = progress;
  const pct = total > 0 ? Math.round((practiced / total) * 100) : 0;
  return (
    <Card className="lhero" padded={false}>
      <div className="lhero-main">
        <div className="lhero-title">
          <h2>{list.name}</h2>
          {isActivePractice && <Pill tone="brand">当前主刷</Pill>}
        </div>
        <p className="lhero-desc">{list.description}</p>
        <div className="lhero-stats num">
          <span>已刷 <b>{practiced}</b> / {total}（{pct}%）</span>
          <span>未刷 <b>{todo}</b></span>
          {due > 0 && <span className="is-due">待复习 <b>{due}</b></span>}
        </div>
        <Meter className="lhero-meter" label={`${list.name}整体进度`} max={total} value={practiced} />
      </div>
      <div className="lhero-acts">
        <HeroPrimaryAction progress={progress} settings={settings} />
        <Button
          disabled={busy}
          icon={isActivePractice ? 'check' : 'flame'}
          onClick={onToggleActive}
          size="md"
          tone="secondary"
        >
          {isActivePractice ? '取消主刷题单' : '设为当前主刷'}
        </Button>
      </div>
    </Card>
  );
}

function HeroPrimaryAction({ progress, settings }: {
  readonly progress: ProblemListProgress;
  readonly settings: Pick<Settings, 'resetCodeOnReview'>;
}): React.ReactElement {
  const { firstDue, list, nextTodo, practiced } = progress;
  if (nextTodo) {
    const verb = practiced > 0 ? '继续刷' : '开始刷';
    const href = practiceProblemUrl(nextTodo, list.id);
    return (
      <a className={buttonClassName({ className: 'lhero-go', size: 'md', tone: 'primary' })} href={href} rel="noreferrer" target="_blank">
        <Icon name="play" size={15} />
        <span>{verb} · {nextTodo.frontendId}. {nextTodo.title}</span>
      </a>
    );
  }
  if (firstDue) {
    const href = settings.resetCodeOnReview ? withReviewResetIntent(firstDue.url) : firstDue.url;
    return (
      <a className={buttonClassName({ className: 'lhero-go', size: 'md', tone: 'primary' })} href={href} rel="noreferrer" target="_blank">
        <Icon name="play" size={15} />
        <span>复习到期题 · {firstDue.frontendId}. {firstDue.title}</span>
      </a>
    );
  }
  return (
    <span className="lhero-done">
      <Icon name="check" size={15} />已全部刷完
    </span>
  );
}
