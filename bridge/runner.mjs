import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import { clearTimeout, setTimeout } from 'node:timers';

const KILL_GRACE_MS = 1_500;
const TURN_TIMEOUT_MS = 10 * 60 * 1000;
const CATALOG_TIMEOUT_MS = 20_000;
const STDERR_TAIL = 1_500;

export function findExecutable(name, path = process.env.PATH ?? '') {
  for (const dir of path.split(delimiter).filter(Boolean)) {
    const file = join(dir, name);
    try {
      accessSync(file, constants.X_OK);
      if (statSync(file).isFile()) return file;
    } catch {
      // 不在这个目录里，继续找。
    }
  }
  return null;
}

/**
 * 启动 CLI 并保证恰好一次结束事件（isFinal）；结束或取消时杀掉整个进程组。
 * attach 收到子进程和 emit，负责接上 stdin / stdout。
 */
function runProcess({ args, attach, bin, isFinal, onClose, onEvent, timeoutMs }) {
  const file = findExecutable(bin);
  if (!file) {
    onEvent({ type: 'error', code: 'CLI_MISSING', message: `没有找到 ${bin} 命令` });
    return () => undefined;
  }
  // 独立进程组，取消时连同 CLI 自己拉起的子进程一起结束。
  const child = spawn(file, args, { detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let settled = false;
  let stderr = '';
  const stop = () => {
    settled = true;
    clearTimeout(timer);
    killGroup(child);
  };
  const emit = (event) => {
    if (settled) return;
    if (event.type === 'error' || isFinal(event)) stop();
    onEvent(event);
  };
  const timer = setTimeout(() => emit({ type: 'error', code: 'TIMEOUT', message: '等待超时' }), timeoutMs);
  child.stdin.on('error', () => undefined);
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-STDERR_TAIL); });
  child.on('error', (error) => emit({ type: 'error', code: 'CLI_FAILED', message: error.message }));
  attach(child, emit);
  // close 在 stdout 读完之后才触发，不会丢掉最后几行。
  child.on('close', (code) => {
    onClose?.(code, emit);
    emit({ type: 'error', code: 'CLI_FAILED', message: stderr.trim() || `${bin} 提前退出（退出码 ${code}）` });
  });
  return stop;
}

const writeJson = (child, message) => child.stdin.write(`${JSON.stringify(message)}\n`);

/**
 * 跑一轮问答。onEvent 依次收到 session / status / delta，最后恰好一次 done 或 error。
 * 返回取消函数：结束整个进程组，之后不再有事件。
 */
export function runTurn({ onEvent, provider, request, timeoutMs = TURN_TIMEOUT_MS }) {
  const { args, input } = provider.launch({ ...request, newSessionId: randomUUID() });
  return runProcess({
    args,
    bin: provider.bin,
    onEvent,
    timeoutMs,
    isFinal: ({ type }) => type === 'done',
    attach: (child, emit) => {
      if (input !== undefined) child.stdin.end(input);
      const parse = provider.createParser(request, { emit, send: (message) => writeJson(child, message) });
      createInterface({ input: child.stdout }).on('line', (line) => handleLine(line, parse, emit));
    },
  });
}

/** 读取模型清单，结果是一次 models 或 error。 */
export function listModels({ onEvent, provider, timeoutMs = CATALOG_TIMEOUT_MS }) {
  const { args, messages = [], parse, read } = provider.catalog;
  let stdout = '';
  return runProcess({
    args,
    bin: provider.bin,
    onEvent,
    timeoutMs,
    isFinal: ({ type }) => type === 'models',
    attach: (child, emit) => {
      if (parse) {
        child.stdin.end();
        child.stdout.on('data', (chunk) => { stdout += chunk; });
        return;
      }
      const state = {};
      const handle = (message) => {
        const result = read(message, state);
        if (result) emit({ type: 'models', ...result });
      };
      createInterface({ input: child.stdout }).on('line', (line) => handleLine(line, handle, emit));
      messages.forEach((message) => writeJson(child, message));
    },
    onClose: (code, emit) => {
      if (!parse || code !== 0) return;
      try {
        emit({ type: 'models', ...parse(stdout) });
      } catch (error) {
        emit({ type: 'error', code: 'CLI_FAILED', message: error.message });
      }
    },
  });
}

function handleLine(line, parse, emit) {
  if (!line.startsWith('{')) return;
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return;
  }
  try {
    parse(event);
  } catch (error) {
    emit({ type: 'error', code: 'CLI_FAILED', message: `无法解析输出，CLI 版本可能不兼容：${error.message}` });
  }
}

function killGroup(child) {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  signalGroup(child.pid, 'SIGTERM');
  const timer = setTimeout(() => signalGroup(child.pid, 'SIGKILL'), KILL_GRACE_MS);
  child.once('exit', () => clearTimeout(timer));
}

function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
  } catch {
    // 进程组已经退出。
  }
}
