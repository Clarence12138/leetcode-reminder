import { runPortSession } from './port-session';
import { TUTOR_PORT_NAME, type AskRequest, type HostEventListener } from './protocol';

/** 后台闲置 30 秒才会退出，多留一点余量。 */
const BACKGROUND_RESTART_MS = 33_000;

/**
 * 内容脚本侧：经后台把问题转给桥接程序。
 * 刚授权时，正在运行的后台还没有本机通信接口，要等它闲置退出、下次启动才有，所以等一会儿自动重试一次。
 */
export function askThroughBackground(request: AskRequest, onEvent: HostEventListener): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel = connect(request, (event) => {
    if (event.type !== 'error' || event.code !== 'PERMISSION_PENDING') {
      onEvent(event);
      return;
    }
    onEvent({ type: 'status', text: '权限刚授予，正在等浏览器后台生效，约半分钟…' });
    timer = setTimeout(() => { cancel = connect(request, onEvent); }, BACKGROUND_RESTART_MS);
  });
  return () => {
    clearTimeout(timer);
    cancel();
  };
}

function connect(request: AskRequest, onEvent: HostEventListener): () => void {
  let port: chrome.runtime.Port;
  try {
    port = chrome.runtime.connect({ name: TUTOR_PORT_NAME });
  } catch (error) {
    // 扩展更新或重新加载后，旧页面里的脚本会失去连接。
    onEvent({ type: 'error', code: 'DISCONNECTED', message: error instanceof Error ? error.message : String(error) });
    return () => undefined;
  }
  const cancel = runPortSession(port, onEvent, () => ({
    code: 'DISCONNECTED',
    message: chrome.runtime.lastError?.message ?? '',
  }));
  port.postMessage(request);
  return cancel;
}
