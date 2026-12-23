import { runPortSession } from './port-session';
import { HOST_NAME, PROTOCOL_VERSION, type HostEventListener, type HostRequest } from './protocol';

export type OpenHost = (request: HostRequest, onEvent: HostEventListener) => () => void;

/** 连接本机桥接程序。只能在后台或扩展页面里用；内容脚本要经后台转发。 */
export const openHost: OpenHost = (request, onEvent) => {
  if (!hasNativeMessagingApi()) return reportMissingApi(onEvent);
  let port: chrome.runtime.Port;
  try {
    port = chrome.runtime.connectNative(HOST_NAME);
  } catch (error) {
    onEvent({ type: 'error', code: 'PERMISSION', message: error instanceof Error ? error.message : String(error) });
    return () => undefined;
  }
  const cancel = runPortSession(port, onEvent, () => hostDisconnectReason(chrome.runtime.lastError?.message));
  port.postMessage({ version: PROTOCOL_VERSION, ...request });
  return cancel;
};

/** 没有权限时这个 API 不存在；授权之前就已打开的页面和后台，授权后也要重新加载才会有。 */
export function hasNativeMessagingApi(): boolean {
  return typeof chrome.runtime.connectNative === 'function';
}

function reportMissingApi(onEvent: HostEventListener): () => void {
  let active = true;
  const report = (granted: boolean): void => {
    if (active) onEvent({ type: 'error', code: granted ? 'PERMISSION_PENDING' : 'PERMISSION', message: '' });
  };
  chrome.permissions.contains({ permissions: ['nativeMessaging'] }).then(report, () => report(false));
  return () => { active = false; };
}

export function hostDisconnectReason(message = ''): { readonly code: string; readonly message: string } {
  if (/not found/iu.test(message)) return { code: 'HOST_MISSING', message };
  if (/forbidden/iu.test(message)) return { code: 'HOST_FORBIDDEN', message };
  return { code: 'HOST_EXITED', message };
}
