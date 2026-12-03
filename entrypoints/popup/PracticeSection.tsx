import { practiceProblemUrl, type ProblemListProgress } from '../../src/domain/practice-plan';
import { Button, Card, Meter } from '../../src/ui/components';
import { Icon } from '../../src/ui/Icon';
import { openDashboard } from '../../src/ui/runtime';
import { openInNewTab } from './popup-data';

export function PracticeSection({ hasReviewTask, practice }: {
  readonly hasReviewTask: boolean;
  readonly practice: ProblemListProgress | null;
}): React.ReactElement | null {
  if (!practice) return null;
  const { list, nextTodo, nextTodoSection, practiced, total } = practice;
  const pct = total > 0 ? Math.round((practiced / total) * 100) : 0;
  const verb = practiced > 0 ? '继续刷' : '开始刷';
  return (
    <section aria-labelledby="pop-practice-title" className="pop-sec">
      <div className="pop-sec-h">
        <h2 id="pop-practice-title">主刷题单</h2>
        <button className="pop-link" onClick={() => openDashboard('#lists')} type="button">
          查看题单<Icon name="chevron" size={13} />
        </button>
      </div>
      <Card className="pop-practice" padded={false}>
        <div className="pop-practice-top">
          <b>{list.name}</b>
          <small className="num">{practiced} / {total}（{pct}%）</small>
        </div>
        <Meter label={`${list.name}进度`} max={total} value={practiced} />
        {nextTodo ? (
          <>
            {nextTodoSection && <span className="pop-practice-sec">下一题 · {nextTodoSection}</span>}
            <Button
              block
              className="pop-start"
              icon="play"
              onClick={() => void openInNewTab(practiceProblemUrl(nextTodo, list.id))}
              size={hasReviewTask ? 'sm' : 'md'}
              tone={hasReviewTask ? 'secondary' : 'primary'}
            >
              {verb} · <span className="pop-start-title">{nextTodo.frontendId}. {nextTodo.title}</span>
            </Button>
          </>
        ) : (
          <div className="pop-practice-done">
            <span>已全部刷完</span>
            <button className="pop-link" onClick={() => openDashboard('#lists')} type="button">换一个题单</button>
          </div>
        )}
      </Card>
    </section>
  );
}
