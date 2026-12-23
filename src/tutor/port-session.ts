import { isFinalEvent, parseHostEvent, type HostEventListener } from './protocol';

/** 读取端口断开的原因；chrome.runtime.lastError 只在 onDisconnect 回调里有效。 */
export type DisconnectReason = () => { readonly code: string; readonly message: string };

/**
 * 一个端口只承载一次请求：转发事件，直到恰好一次结束事件，然后断开。
 * 返回取消函数；取消后不再有事件。
 */
export function runPortSession(
  port: chrome.runtime.Port,
  onEvent: HostEventListener,
  disconnectReason: DisconnectReason,
): () => void {
  let settled = false;
  port.onMessage.addListener((raw: unknown) => {
    if (settled) return;
    const event = parseHostEvent(raw);
    if (!event) return;
    if (isFinalEvent(event)) settled = true;
    onEvent(event);
    if (settled) port.disconnect();
  });
  port.onDisconnect.addListener(() => {
    const reason = disconnectReason();
    if (settled) return;
    settled = true;
    onEvent({ type: 'error', ...reason });
  });
  return () => {
    if (settled) return;
    settled = true;
    port.disconnect();
  };
}
