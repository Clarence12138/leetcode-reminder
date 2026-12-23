// codex exec 只在结束时给整段回答，要逐字输出得走 app-server（stdio 上的 JSON-RPC）。
import process from 'node:process';

const INITIALIZE = 1;
const THREAD = 2;
const TURN = 3;

/** 关掉答疑用不到的能力：用户的 hooks、插件、浏览器和电脑控制、命令行工具。 */
export const DISABLED_FEATURES = ['hooks', 'plugins', 'apps', 'browser_use', 'computer_use', 'shell_tool'];

export function codexArgs() {
  return ['app-server', ...DISABLED_FEATURES.flatMap((name) => ['--disable', name])];
}

export function createCodexParser(request, { emit, send }) {
  const session = { request, emit, send, threadId: null, itemId: null };
  send({
    id: INITIALIZE,
    method: 'initialize',
    params: { clientInfo: { name: 'xiaoshuaji-bridge', title: 'xiaoshuaji-bridge', version: '1' } },
  });
  return (message) => {
    if (message.method && message.id !== undefined) {
      // 服务端发来的请求（授权确认等）一律拒绝：答疑不需要执行任何操作。
      send({ id: message.id, error: { code: -32601, message: 'not supported' } });
    } else if (message.method) {
      handleNotification(session, message);
    } else {
      handleResponse(session, message);
    }
  };
}

function handleResponse(session, { error, id, result }) {
  const { emit, request, send } = session;
  if (error) {
    emit({ type: 'error', code: 'CLI_FAILED', message: String(error.message ?? 'codex 返回错误') });
  } else if (id === INITIALIZE) {
    send({ method: 'initialized' });
    send({ id: THREAD, method: request.sessionId ? 'thread/resume' : 'thread/start', params: threadParams(request) });
  } else if (id === THREAD) {
    session.threadId = result.thread.id;
    emit({ type: 'session', sessionId: session.threadId });
    send({
      id: TURN,
      method: 'turn/start',
      params: { threadId: session.threadId, ...(request.effort ? { effort: request.effort } : {}), input: [{ type: 'text', text: request.prompt }] },
    });
  }
}

function threadParams({ model, sessionId, system }) {
  return {
    cwd: process.cwd(),
    sandbox: 'read-only',
    approvalPolicy: 'never',
    developerInstructions: system,
    ...(model ? { model } : {}),
    ...(sessionId ? { threadId: sessionId, excludeTurns: true } : {}),
  };
}

function handleNotification(session, { method, params }) {
  const { emit } = session;
  if (method === 'item/agentMessage/delta') {
    // 一轮里可能有多段回答，中间补空行，避免粘在一起。
    if (session.itemId && session.itemId !== params.itemId) emit({ type: 'delta', text: '\n\n' });
    session.itemId = params.itemId;
    emit({ type: 'delta', text: params.delta });
  } else if (method === 'item/started' && params.item?.type === 'reasoning') {
    emit({ type: 'status', text: '正在思考…' });
  } else if (method === 'turn/completed') {
    const { error, status } = params.turn;
    if (status === 'completed') emit({ type: 'done' });
    else emit({ type: 'error', code: 'CLI_FAILED', message: String(error?.message ?? `本轮状态：${status}`) });
  }
}
