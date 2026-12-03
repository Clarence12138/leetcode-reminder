import { practiceProblemUrl, type ProblemListProgress } from '../../../../src/domain/practice-plan';
import { Button, buttonClassName, Card, Meter } from '../../../../src/ui/components';
import { Icon } from '../../../../src/ui/Icon';
import type { RouteKey } from '../../navigation';

export function PracticeCard({ onNavigate, progress }: {
  readonly onNavigate: (route: RouteKey) => void;
  readonly progress: ProblemListProgress;
}): React.ReactElement {
  const { list, nextTodo, nextTodoSection, practiced, total } = progress;
  const pct = total > 0 ? Math.round((practiced / total) * 100) : 0;
  return (
    <Card
      aside={<Button onClick={() => onNavigate('lists')} size="sm" tone="ghost">查看题单</Button>}
      className="ov-practice"
      title="主刷题单"
    >
      <div className="ov-practice-head">
        <b>{list.name}</b>
        <span className="num">{practiced} / {total}（{pct}%）</span>
      </div>
      <Meter label={`${list.name}进度`} max={total} value={practiced} />
      {nextTodo ? (
        <div className="ov-practice-next">
          <div className="ov-practice-meta">
            <small>{nextTodoSection ? `下一题 · ${nextTodoSection}` : '下一题'}</small>
            <strong>{nextTodo.frontendId}. {nextTodo.title}</strong>
          </div>
          <a
            className={buttonClassName({ size: 'sm', tone: 'primary' })}
            href={practiceProblemUrl(nextTodo, list.id)}
            rel="noreferrer"
            target="_blank"
          >
            <Icon name="play" size={13} />去刷题
          </a>
        </div>
      ) : (
        <p className="ov-ok">该题单已全部刷完，去题单页换一个继续吧。</p>
      )}
    </Card>
  );
}
