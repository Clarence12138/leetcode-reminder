import { createStoredValue } from './stored-value';

export type Edge = 'left' | 'right' | 'top' | 'bottom';

/** 入口按钮的位置：吸附在某条边上，或悬浮在页面任意处。都存比例，窗口变化后仍在原处附近。 */
export type LauncherSpot =
  | { readonly edge: Edge; readonly along: number }
  | { readonly edge: 'float'; readonly x: number; readonly y: number };

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface TutorLayout {
  readonly launcher: LauncherSpot;
  /** 用户调整过的面板位置和大小；null 表示按入口所在的一侧自动摆放。 */
  readonly panel: Rect | null;
}

export interface Size { readonly width: number; readonly height: number }
export interface Point { readonly x: number; readonly y: number }

export const DEFAULT_LAYOUT: TutorLayout = { launcher: { edge: 'right', along: 0.45 }, panel: null };
export const MIN_PANEL: Size = { width: 320, height: 300 };
const DEFAULT_WIDTH = 420;
const MARGIN = 12;
/** 力扣顶栏高度，默认位置要让开它。 */
const PAGE_HEADER = 56;
const SNAP_DISTANCE = 56;
const EDGES: readonly Edge[] = ['left', 'right', 'top', 'bottom'];

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));

/** 拖到离边缘足够近就吸附到最近的那条边，否则悬浮。 */
export function snapLauncher({ x, y }: Point, view: Size): LauncherSpot {
  const distance: Record<Edge, number> = { left: x, right: view.width - x, top: y, bottom: view.height - y };
  const edge = EDGES.reduce((best, item) => (distance[item] < distance[best] ? item : best));
  if (distance[edge] > SNAP_DISTANCE) return { edge: 'float', x: ratio(x, view.width), y: ratio(y, view.height) };
  return { edge, along: edge === 'left' || edge === 'right' ? ratio(y, view.height) : ratio(x, view.width) };
}

function ratio(value: number, total: number): number {
  return total > 0 ? clamp(value / total, 0, 1) : 0;
}

/** 按钮的中心点（吸附时是贴边一侧的中点），已保证按钮完整留在窗口内。 */
export function launcherPoint(spot: LauncherSpot, view: Size, size: Size): Point {
  const x = spot.edge === 'float' ? spot.x : spot.along;
  const y = spot.edge === 'float' ? spot.y : spot.along;
  const inside = {
    x: clamp(x * view.width, size.width / 2, view.width - size.width / 2),
    y: clamp(y * view.height, size.height / 2, view.height - size.height / 2),
  };
  switch (spot.edge) {
    case 'left': return { ...inside, x: size.width / 2 };
    case 'right': return { ...inside, x: view.width - size.width / 2 };
    case 'top': return { ...inside, y: size.height / 2 };
    case 'bottom': return { ...inside, y: view.height - size.height / 2 };
    case 'float': return inside;
  }
}

export function resolvePanel({ launcher, panel }: TutorLayout, view: Size): Rect {
  if (panel) return fitPanel(panel, view);
  const left = launcher.edge === 'left' || (launcher.edge !== 'right' && (launcher.edge === 'float' ? launcher.x : launcher.along) < 0.5);
  return fitPanel({
    left: left ? MARGIN : view.width - DEFAULT_WIDTH - MARGIN,
    top: PAGE_HEADER,
    width: DEFAULT_WIDTH,
    height: view.height - PAGE_HEADER - MARGIN,
  }, view);
}

/** 窗口变小后，把面板收回可见范围。 */
export function fitPanel(rect: Rect, view: Size): Rect {
  const width = clamp(rect.width, Math.min(MIN_PANEL.width, view.width), view.width);
  const height = clamp(rect.height, Math.min(MIN_PANEL.height, view.height), view.height);
  return { width, height, left: clamp(rect.left, 0, view.width - width), top: clamp(rect.top, 0, view.height - height) };
}

export interface PanelDrag {
  /** move 拖动整个面板；其余是被拖的边，角上同时包含两条边。 */
  readonly handle: 'move' | readonly Edge[];
  readonly dx: number;
  readonly dy: number;
}

export function dragPanel(rect: Rect, { dx, dy, handle }: PanelDrag, view: Size): Rect {
  if (handle === 'move') return fitPanel({ ...rect, left: rect.left + dx, top: rect.top + dy }, view);
  const right = rect.left + rect.width;
  const bottom = rect.top + rect.height;
  // 拖哪条边就只动哪条边，对边保持不动。
  const nextLeft = handle.includes('left') ? clamp(rect.left + dx, 0, right - MIN_PANEL.width) : rect.left;
  const nextTop = handle.includes('top') ? clamp(rect.top + dy, 0, bottom - MIN_PANEL.height) : rect.top;
  const nextRight = handle.includes('right') ? clamp(right + dx, rect.left + MIN_PANEL.width, view.width) : right;
  const nextBottom = handle.includes('bottom') ? clamp(bottom + dy, rect.top + MIN_PANEL.height, view.height) : bottom;
  return { left: nextLeft, top: nextTop, width: nextRight - nextLeft, height: nextBottom - nextTop };
}

const CARD: Size = { width: 400, height: 460 };

/** 评分卡固定在右下角；面板挡住那里时，返回评分卡要向左让出的距离。 */
export function cardShift(panel: Rect, view: Size): number | null {
  const coversCorner = panel.left + panel.width > view.width - CARD.width && panel.top + panel.height > view.height - CARD.height;
  return coversCorner && panel.left >= CARD.width ? view.width - panel.left + MARGIN : null;
}

export function normalizeLayout(value: unknown): TutorLayout {
  if (typeof value !== 'object' || value === null) return DEFAULT_LAYOUT;
  return {
    launcher: normalizeSpot(Reflect.get(value, 'launcher')) ?? DEFAULT_LAYOUT.launcher,
    panel: normalizeRect(Reflect.get(value, 'panel')),
  };
}

function normalizeSpot(value: unknown): LauncherSpot | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (raw.edge === 'float') return isRatio(raw.x) && isRatio(raw.y) ? { edge: 'float', x: raw.x, y: raw.y } : null;
  const edge = EDGES.find((item) => item === raw.edge);
  return edge && isRatio(raw.along) ? { edge, along: raw.along } : null;
}

function isRatio(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1;
}

function normalizeRect(value: unknown): Rect | null {
  if (typeof value !== 'object' || value === null) return null;
  const { height, left, top, width } = value as Record<string, unknown>;
  const numbers = [height, left, top, width];
  return numbers.every((item) => typeof item === 'number' && Number.isFinite(item)) ? { height, left, top, width } as Rect : null;
}

export const layoutStore = createStoredValue('tutor-layout', normalizeLayout);
