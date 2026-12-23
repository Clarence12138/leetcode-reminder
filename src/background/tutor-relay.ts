import type { OpenHost } from '../tutor/host-client';
import { isFinalEvent, parseAskRequest, TUTOR_PORT_NAME, type HostEvent } from '../tutor/protocol';

const ALLOWED_PAGE = 'https://leetcode.cn/problems/';

/**
 * 把题目页的提问转给桥接程序。一个端口对应一次提问：页面断开（停止、关页、跳转）就取消。
 * 本机端口打开期间浏览器会保持 service worker 存活，不需要额外心跳。
 */
export function relayTutorPort(port: chrome.runtime.Port, openHost: OpenHost): void {
  if (port.name !== TUTOR_PORT_NAME) return;
  if (!port.sender?.url?.startsWith(ALLOWED_PAGE)) {
    port.disconnect();
    return;
  }
  let cancel: (() => void) | null = null;
  let open = true;
  const forward = (event: HostEvent): void => {
    if (!open) return;
    port.postMessage(event);
    if (isFinalEvent(event)) open = false;
  };
  port.onMessage.addListener((raw: unknown) => {
    if (cancel) return;
    const request = parseAskRequest(raw);
    if (!request) {
      forward({ type: 'error', code: 'BAD_REQUEST', message: '提问格式不正确' });
      return;
    }
    cancel = openHost(request, forward);
  });
  port.onDisconnect.addListener(() => {
    open = false;
    cancel?.();
  });
}
