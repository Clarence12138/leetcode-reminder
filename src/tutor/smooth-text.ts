import { useEffect, useRef, useState } from 'react';

/** 积压的文字大约用这么久放完。实测各家 CLI 每 0.2~0.3 秒才到一阵，再长只会更滞后，不会更顺。 */
const CATCH_UP_MS = 300;
/** 速度变化的平滑时间，避免一阵文字刚到时突然加速。 */
const SMOOTHING_MS = 150;

/** 返回一个函数：给出积压字数和距上一帧的毫秒数，算出这一帧放出多少字（可以是小数）。 */
export function createPacer(): (backlog: number, elapsed: number) => number {
  let speed = 0;
  return (backlog, elapsed) => {
    speed += (backlog / CATCH_UP_MS - speed) * (1 - Math.exp(-elapsed / SMOOTHING_MS));
    return Math.min(backlog, speed * elapsed);
  };
}

/**
 * 把一阵一阵到达的文字匀速放出，返回当前该显示的部分。
 * 挂载时已有的内容直接显示；immediate 为 true 时不再等待，显示全部。
 * 标签页在后台时没有动画帧，切回来的第一帧间隔很长，会一次补齐。
 */
export function useSmoothText(text: string, immediate: boolean): string {
  const [shown, setShown] = useState(text.length);
  const position = useRef(text.length);
  const target = useRef(text.length);
  const behind = !immediate && shown < text.length;
  useEffect(() => { target.current = text.length; }, [text]);
  useEffect(() => {
    if (!behind) return undefined;
    const pace = createPacer();
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      position.current += pace(target.current - position.current, Math.max(0, now - last));
      last = now;
      setShown(Math.ceil(position.current));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [behind]);
  return immediate ? text : text.slice(0, wholeCharacterEnd(text, shown));
}

/** 不把 emoji 这类占两个编码单元的字切成两半。 */
function wholeCharacterEnd(text: string, end: number): number {
  const code = text.charCodeAt(end - 1);
  return end < text.length && code >= 0xd800 && code <= 0xdbff ? end - 1 : end;
}
