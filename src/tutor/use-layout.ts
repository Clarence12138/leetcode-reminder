import { useEffect, useState, type PointerEvent } from 'react';
import { DEFAULT_LAYOUT, layoutStore, type Point, type Size, type TutorLayout } from './layout';

/** 布局：拖动时只改内存（preview），松手才保存（save）；其他标签页会同步。 */
export function useTutorLayout() {
  const [layout, setLayout] = useState<TutorLayout>(DEFAULT_LAYOUT);
  useEffect(() => {
    let active = true;
    const stop = layoutStore.subscribe(setLayout);
    layoutStore.read().then((value) => { if (active) setLayout(value); }, () => undefined);
    return () => { active = false; stop(); };
  }, []);
  const save = (next: TutorLayout): void => {
    setLayout(next);
    // 存不下只影响下次打开的位置，不打扰用户。
    layoutStore.write(next).catch(() => undefined);
  };
  return { layout, preview: setLayout, save };
}

export function useViewport(): Size {
  const [view, setView] = useState<Size>(readViewport);
  useEffect(() => {
    const update = (): void => setView(readViewport());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return view;
}

function readViewport(): Size {
  return { width: window.innerWidth, height: window.innerHeight };
}

interface DragHandlers {
  readonly onMove: (delta: Point, pointer: Point) => void;
  /** moved 为 false 表示只是点了一下。 */
  readonly onEnd: (delta: Point, pointer: Point, moved: boolean) => void;
  /** 系统打断拖动（如切换窗口）时恢复原状。 */
  readonly onCancel: () => void;
}

const DRAG_THRESHOLD = 4;

/** 从 pointerdown 开始跟踪一次拖动；指针被捕获，移出元素也不会丢。 */
export function startDrag(event: PointerEvent<HTMLElement>, { onCancel, onEnd, onMove }: DragHandlers): void {
  if (event.button !== 0) return;
  const target = event.currentTarget;
  const start = { x: event.clientX, y: event.clientY };
  let moved = false;
  target.setPointerCapture?.(event.pointerId);
  const measure = (next: globalThis.PointerEvent): readonly [Point, Point] => (
    [{ x: next.clientX - start.x, y: next.clientY - start.y }, { x: next.clientX, y: next.clientY }]
  );
  const move = (next: globalThis.PointerEvent): void => {
    const [delta, pointer] = measure(next);
    moved ||= Math.hypot(delta.x, delta.y) >= DRAG_THRESHOLD;
    if (moved) onMove(delta, pointer);
  };
  const end = (next: globalThis.PointerEvent): void => {
    stop();
    onEnd(...measure(next), moved);
  };
  const cancel = (): void => { stop(); onCancel(); };
  const stop = (): void => {
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', end);
    target.removeEventListener('pointercancel', cancel);
  };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', end);
  target.addEventListener('pointercancel', cancel);
}
