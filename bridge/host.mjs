#!/usr/bin/env node
// 小刷记桥接程序：浏览器按需拉起，一次连接处理一个请求，连接断开即取消并退出。
import process from 'node:process';
import { createDecoder, encodeMessage } from './framing.mjs';
import { PROVIDERS } from './providers.mjs';
import { parseRequest, PROTOCOL_VERSION } from './request.mjs';
import { findExecutable, listModels, runTurn } from './runner.mjs';

let cancel = () => undefined;
let received = false;

function send(message) {
  process.stdout.write(encodeMessage(message));
}

function handle(raw) {
  if (received) return;
  received = true;
  let request;
  try {
    request = parseRequest(raw, PROVIDERS);
  } catch (error) {
    send({ type: 'error', code: 'BAD_REQUEST', message: error.message });
    return;
  }
  if (request.type === 'probe') {
    const providers = Object.entries(PROVIDERS).map(([id, { bin }]) => ({ id, available: findExecutable(bin) !== null }));
    send({ type: 'probe', version: PROTOCOL_VERSION, providers });
    return;
  }
  const provider = PROVIDERS[request.provider];
  cancel = request.type === 'models'
    ? listModels({ provider, onEvent: send })
    : runTurn({ provider, request, onEvent: send });
}

const decode = createDecoder(handle);
process.stdin.on('data', (chunk) => {
  try {
    decode(chunk);
  } catch (error) {
    send({ type: 'error', code: 'BAD_REQUEST', message: error.message });
    process.stdin.destroy();
  }
});
// 浏览器断开连接：结束 CLI。子进程退出后事件循环清空，本进程自然退出。
process.stdin.on('close', () => cancel());
process.stdout.on('error', () => cancel());
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  process.on(signal, () => {
    cancel();
    process.stdin.destroy();
  });
}
