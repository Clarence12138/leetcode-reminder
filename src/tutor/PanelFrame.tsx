import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { cardShift, dragPanel, resolvePanel, type Edge, type PanelDrag, type Rect, type TutorLayout } from './layout';
import { startDrag, useViewport } from './use-layout';

const HANDLES: readonly (readonly Edge[])[] = [
  ['top'], ['right'], ['bottom'], ['left'],
  ['top', 'left'], ['top', 'right'], ['bottom', 'left'], ['bottom', 'right'],
];
const SHIFT_VARIABLE = '--xsj-card-shift';

interface Props {
  readonly children: ReactNode;
  readonly header: ReactNode;
  readonly layout: TutorLayout;
  readonly onPreview: (layout: TutorLayout) => void;
  readonly onSave: (layout: TutorLayout) => void;
}

/** 面板外框：拖标题栏移动，拖任意边或角调整大小，双击标题栏恢复默认。 */
export function PanelFrame({ children, header, layout, onPreview, onSave }: Props): React.ReactElement {
  const view = useViewport();
  const rect = resolvePanel(layout, view);
  const ref = useRef<HTMLElement>(null);
  useCardShift(ref, cardShift(rect, view));

  const drag = (event: PointerEvent<HTMLElement>, handle: PanelDrag['handle']): void => {
    const next = (delta: { readonly x: number; readonly y: number }): TutorLayout => (
      { ...layout, panel: dragPanel(rect, { handle, dx: delta.x, dy: delta.y }, view) }
    );
    startDrag(event, {
      onCancel: () => onPreview(layout),
      onMove: (delta) => onPreview(next(delta)),
      onEnd: (delta, _pointer, moved) => { if (moved) onSave(next(delta)); },
    });
  };
  return (
    <aside aria-label="AI 答疑" className="xsj-tutor" ref={ref} style={toStyle(rect)}>
      <div className="xsj-tutor-body">
        <header
          className="xsj-tutor-head"
          onDoubleClick={(event) => { if (!isControl(event.target)) onSave({ ...layout, panel: null }); }}
          onPointerDown={(event) => { if (!isControl(event.target)) drag(event, 'move'); }}
        >
          {header}
        </header>
        {children}
      </div>
      {HANDLES.map((edges) => (
        <div aria-hidden="true" className={`xsj-tutor-grip is-${edges.join('-')}`} key={edges.join('-')} onPointerDown={(event) => drag(event, edges)} />
      ))}
    </aside>
  );
}

function isControl(target: EventTarget): boolean {
  return target instanceof Element && target.closest('button') !== null;
}

function toStyle({ height, left, top, width }: Rect): React.CSSProperties {
  return { height: `${height}px`, left: `${left}px`, top: `${top}px`, width: `${width}px` };
}

/** 评分卡在 React 树的另一处，通过根节点上的变量告诉它让出多少。 */
function useCardShift(ref: React.RefObject<HTMLElement | null>, shift: number | null): void {
  useEffect(() => {
    const root = ref.current?.closest<HTMLElement>('.xsj-root');
    if (!root || shift === null) return undefined;
    root.style.setProperty(SHIFT_VARIABLE, `${shift}px`);
    return () => { root.style.removeProperty(SHIFT_VARIABLE); };
  }, [ref, shift]);
}
