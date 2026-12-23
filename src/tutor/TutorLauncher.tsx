import { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../ui/Icon';
import { launcherPoint, snapLauncher, type Edge, type LauncherSpot, type Point, type Size } from './layout';
import { startDrag, useViewport } from './use-layout';

const ARROW_EDGE: Readonly<Record<string, Edge>> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' };

interface Props {
  readonly onMove: (spot: LauncherSpot) => void;
  readonly onOpen: () => void;
  readonly spot: LauncherSpot;
}

/** 答疑入口：点击打开；拖动可吸附到四条边或悬浮；聚焦时按方向键也能换边。 */
export function TutorLauncher({ onMove, onOpen, spot }: Props): React.ReactElement {
  const view = useViewport();
  const ref = useRef<HTMLButtonElement>(null);
  const [pointer, setPointer] = useState<Point | null>(null);
  // 拖动结束后浏览器还会补一次 click，不能当作打开。
  const suppressClick = useRef(false);
  const target = pointer ? snapLauncher(pointer, view) : spot;
  const shape = pointer ? 'float' : spot.edge;
  const size = useElementSize(ref, shape);
  const position = pointer ?? launcherPoint(spot, view, size);

  return (
    <>
      {pointer && target.edge !== 'float' && <div aria-hidden="true" className={`xsj-tutor-snap is-${target.edge}`} />}
      <button
        aria-label="打开 AI 答疑"
        className={`xsj-tutor-tab is-${shape}${pointer ? ' is-dragging' : ''}`}
        onClick={() => { if (!suppressClick.current) onOpen(); }}
        onKeyDown={(event) => {
          const edge = ARROW_EDGE[event.key];
          if (!edge) return;
          event.preventDefault();
          onMove({ edge, along: 0.45 });
        }}
        onPointerDown={(event) => {
          suppressClick.current = false;
          startDrag(event, {
            onCancel: () => setPointer(null),
            onMove: (_delta, next) => setPointer(next),
            onEnd: (_delta, next, moved) => {
              setPointer(null);
              suppressClick.current = moved;
              if (moved) onMove(snapLauncher(next, view));
            },
          });
        }}
        ref={ref}
        style={{ left: `${position.x}px`, top: `${position.y}px` }}
        title="点击打开，拖动可换位置"
        type="button"
      >
        <Icon name="sparkle" size={16} /><span>AI 答疑</span>
      </button>
    </>
  );
}

/** 竖排和横排的按钮尺寸不同，换形状后重新测量，贴边才准确。 */
function useElementSize(ref: React.RefObject<HTMLElement | null>, shape: string): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (element) setSize({ width: element.offsetWidth, height: element.offsetHeight });
  }, [ref, shape]);
  return size;
}
