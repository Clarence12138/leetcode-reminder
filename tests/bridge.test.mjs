import { Buffer } from 'node:buffer';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDecoder, encodeMessage } from '../bridge/framing.mjs';
import { buildLauncher, buildManifest, unpackedExtensionId } from '../bridge/install.mjs';
import { PROVIDERS } from '../bridge/providers.mjs';
import { parseRequest } from '../bridge/request.mjs';
import { listModels, runTurn } from '../bridge/runner.mjs';

const ASK = { version: 2, type: 'ask', provider: 'claude', effort: 'low', model: null, sessionId: null, system: '规则', prompt: '# 我的问题\n\n/help' };
const launch = (id, extra = {}) => PROVIDERS[id].launch({ ...parseRequest({ ...ASK, provider: id, ...extra }, PROVIDERS), newSessionId: 'new-id' });

function parseAll(id, events) {
  const emitted = [];
  const sent = [];
  const request = parseRequest({ ...ASK, provider: id }, PROVIDERS);
  const parse = PROVIDERS[id].createParser(request, { emit: (event) => emitted.push(event), send: (message) => sent.push(message) });
  events.forEach((event) => parse(event));
  return { emitted, sent };
}

describe('native messaging 编解码', () => {
  it('拆开的分片和连在一起的消息都能还原', () => {
    const received = [];
    const decode = createDecoder((message) => received.push(message));
    const bytes = Buffer.concat([encodeMessage({ text: '你好' }), encodeMessage({ n: 2 })]);
    for (const byte of bytes) decode(Buffer.from([byte]));
    decode(bytes);
    expect(received).toEqual([{ text: '你好' }, { n: 2 }, { text: '你好' }, { n: 2 }]);
  });

  it('拒绝声明过大的消息', () => {
    const header = Buffer.alloc(4);
    header.writeUInt32LE(0x7fffffff);
    expect(() => createDecoder(() => undefined)(header)).toThrow('消息过大');
  });
});

describe('请求校验', () => {
  it.each([
    [{ version: 1 }, '协议版本'],
    [{ provider: 'constructor' }, '未知的 agent'],
    [{ provider: 'rm' }, '未知的 agent'],
    [{ model: '--dangerously-skip-permissions' }, '模型名'],
    [{ effort: '--yolo' }, '推理等级'],
    [{ sessionId: '--last' }, '会话 ID'],
    [{ prompt: ' ' }, '不能为空'],
  ])('拒绝 %o', (patch, message) => {
    expect(() => parseRequest({ ...ASK, ...patch }, PROVIDERS)).toThrow(message);
  });
});

describe('启动参数', () => {
  it('claude 不带工具和用户设置，并显式指定模型', () => {
    const { args, input } = launch('claude', { sessionId: 'abc' });
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('');
    expect(args[args.indexOf('--model') + 1]).toBe('sonnet');
    expect(args[args.indexOf('--resume') + 1]).toBe('abc');
    expect(input).toContain('/help');
  });

  it('agy 首轮带上规则，续聊时不重复', () => {
    expect(launch('agy').args[0]).toMatch(/^-p=规则/u);
    expect(launch('agy', { sessionId: 'abc' }).args[0]).toMatch(/^-p=# 我的问题/u);
    expect(launch('agy').args).toContain('--sandbox');
  });

  it('pi 关闭工具，并沿用或新建会话', () => {
    expect(launch('pi').args).toContain('--no-tools');
    expect(launch('pi').args.at(-1)).toBe('new-id');
    expect(launch('pi', { sessionId: 'abc' }).args.at(-1)).toBe('abc');
  });
});

describe('模型和推理等级', () => {
  const readAll = (id, messages) => {
    const state = {};
    return messages.map((message) => PROVIDERS[id].catalog.read(message, state)).find(Boolean);
  };

  it('没有指定时不传参数；agy 把等级拼进模型名', () => {
    expect(launch('claude', { effort: null }).args).not.toContain('--effort');
    expect(launch('pi', { effort: 'xhigh' }).args).toContain('xhigh');
    const { args } = launch('agy', { model: 'gemini-4-neon', effort: 'high' });
    expect(args[args.indexOf('--model') + 1]).toBe('gemini-4-neon-high');
    expect(args).not.toContain('--effort');
  });

  it('claude 只取模型，不带出账号信息', () => {
    const catalog = readAll('claude', [{ type: 'control_response', response: { response: {
      account: { email: 'a@b.c' },
      models: [
        { value: 'default', displayName: 'Default', supportsEffort: true, supportedEffortLevels: ['low'] },
        { value: 'opus', displayName: 'Opus', description: 'Opus 5.6 · 复杂任务', supportsEffort: true, supportedEffortLevels: ['low', 'max'] },
        { value: 'sonnet', displayName: 'Sonnet 5.6', description: 'Most efficient for simpler tasks', supportsEffort: false },
        { value: 'mini', displayName: 'Mini', supportsEffort: false },
      ],
    } } }]);
    expect(catalog).toEqual({ defaultModel: 'sonnet', models: [
      { id: 'opus', label: 'Opus 5.6', efforts: ['low', 'max'], defaultEffort: null },
      { id: 'sonnet', label: 'Sonnet 5.6', efforts: [], defaultEffort: null },
      { id: 'mini', label: 'Mini', efforts: [], defaultEffort: null },
    ] });
  });

  it('codex 等模型和配置都到齐；读不到配置也能列出', () => {
    const list = { id: 2, result: { data: [
      { model: 'a', displayName: 'A', hidden: false, supportedReasoningEfforts: [{ reasoningEffort: 'ultra' }], defaultReasoningEffort: 'ultra' },
      { model: 'b', hidden: true, supportedReasoningEfforts: [] },
    ] } };
    const models = [{ id: 'a', label: 'A', efforts: ['ultra'], defaultEffort: 'ultra' }];
    expect(readAll('codex', [{ id: 3, result: { config: { model: 'a' } } }, list])).toEqual({ defaultModel: 'a', models });
    expect(readAll('codex', [list])).toBeUndefined();
    expect(readAll('codex', [list, { id: 3, error: { message: 'x' } }])).toEqual({ defaultModel: null, models });
  });

  it('pi 按自己的规则换算等级', () => {
    const model = (extra) => ({ id: 'x', name: 'X', provider: 'p', reasoning: true, ...extra });
    const catalog = readAll('pi', [
      { type: 'response', id: 'models', success: true, data: { models: [
        model({ thinkingLevelMap: { off: null, minimal: null, max: 'max' } }), model({ reasoning: false }), model({ type: 'image' }),
      ] } },
      { type: 'response', id: 'state', data: { model: { id: 'x', provider: 'p' } } },
    ]);
    expect(catalog.defaultModel).toBe('p/x');
    expect(catalog.models.map(({ efforts }) => efforts)).toEqual([['low', 'medium', 'high', 'max'], []]);
  });

  it('agy 把同一模型的不同等级归并', () => {
    const { models } = PROVIDERS.agy.catalog.parse('Fetching available models...\nneon-high\tNeon (High)\nneon-low\tNeon (Low)\norch\tOrchestrator (Neon)\n');
    expect(models).toEqual([
      { id: 'neon', label: 'Neon', efforts: ['low', 'high'], defaultEffort: 'low' },
      { id: 'orch', label: 'Orchestrator (Neon)', efforts: [], defaultEffort: null },
    ]);
    expect(() => PROVIDERS.agy.catalog.parse('请先登录')).toThrow('请先登录');
  });
});

describe('输出解析', () => {
  const done = (id) => [{ type: 'session', sessionId: id }, { type: 'delta', text: '好' }, { type: 'done' }];

  it('claude', () => {
    expect(parseAll('claude', [
      { type: 'system', subtype: 'init', session_id: 's' },
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: '好' } } },
      { type: 'result', is_error: false, result: '好' },
    ]).emitted).toEqual(done('s'));
    expect(parseAll('claude', [{ type: 'result', is_error: true, result: '额度不足' }]).emitted)
      .toEqual([{ type: 'error', code: 'CLI_FAILED', message: '额度不足' }]);
  });

  it('agy', () => {
    expect(parseAll('agy', [
      { event: 'init', conversation_id: 's' },
      { event: 'step_update', step_update: { step_type: 'user_input', state: 'DONE' } },
      { event: 'step_update', step_update: { step_type: 'agent_response', text_delta: '好' } },
      { event: 'result', result: { status: 'SUCCESS' } },
    ]).emitted).toEqual(done('s'));
  });

  it('pi 重试成功后不算失败', () => {
    const message = (stopReason) => ({ type: 'message_end', message: { role: 'assistant', stopReason, errorMessage: '超载' } });
    expect(parseAll('pi', [
      { type: 'session', id: 's' }, message('error'),
      { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: '好' } },
      message('stop'), { type: 'agent_settled' },
    ]).emitted).toEqual(done('s'));
    expect(parseAll('pi', [message('error'), { type: 'agent_settled' }]).emitted[0]).toMatchObject({ type: 'error', message: '超载' });
  });

  it('codex 依次握手、建会话、提问，并拒绝授权请求', () => {
    const { emitted, sent } = parseAll('codex', [
      { id: 1, result: {} },
      { id: 2, result: { thread: { id: 's' } } },
      { id: 3, result: {} },
      { id: 9, method: 'item/commandExecution/requestApproval', params: {} },
      { method: 'item/agentMessage/delta', params: { itemId: 'a', delta: '好' } },
      { method: 'turn/completed', params: { turn: { status: 'completed' } } },
    ]);
    expect(emitted).toEqual(done('s'));
    expect(sent.map(({ method }) => method)).toEqual(['initialize', 'initialized', 'thread/start', 'turn/start', undefined]);
    expect(sent[2].params).toMatchObject({ sandbox: 'read-only', approvalPolicy: 'never' });
    expect(sent[4]).toMatchObject({ id: 9, error: { code: -32601 } });
  });
});

describe('运行 CLI', () => {
  const originalPath = process.env.PATH;
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'xsj-bridge-'));
    process.env.PATH = `${dir}:${originalPath}`;
  });
  afterEach(() => {
    process.env.PATH = originalPath;
    rmSync(dir, { recursive: true, force: true });
  });

  const provider = {
    bin: 'fake-agent',
    launch: ({ prompt }) => ({ args: [], input: prompt }),
    createParser: (_request, { emit }) => emit,
  };
  const fake = (script) => {
    writeFileSync(join(dir, 'fake-agent'), `#!/bin/sh\n${script}\n`);
    chmodSync(join(dir, 'fake-agent'), 0o755);
  };
  const collect = (options = {}) => new Promise((resolve) => {
    const events = [];
    runTurn({
      provider, request: { prompt: '题目' }, ...options,
      onEvent: (event) => {
        events.push(event);
        if (event.type === 'done' || event.type === 'error') resolve(events);
      },
    });
  });

  it('经 stdin 传问题，忽略非 JSON 输出，结束事件只有一次', async () => {
    fake('read line; echo 日志; echo "{\\"type\\":\\"delta\\",\\"text\\":\\"$line\\"}"; echo \'{"type":"done"}\'; echo \'{"type":"done"}\'');
    expect(await collect()).toEqual([{ type: 'delta', text: '题目' }, { type: 'done' }]);
  });

  it('提前退出时带上 stderr', async () => {
    fake('echo 未登录 >&2; exit 3');
    expect(await collect()).toEqual([{ type: 'error', code: 'CLI_FAILED', message: '未登录' }]);
  });

  it('读取文本形式的模型清单', async () => {
    fake("printf 'a\\tA\\n'");
    const catalog = { args: [], parse: (stdout) => ({ models: stdout.trim().split('\t') }) };
    const event = await new Promise((resolve) => { listModels({ provider: { bin: 'fake-agent', catalog }, onEvent: resolve }); });
    expect(event).toEqual({ type: 'models', models: ['a', 'A'] });
  });

  it('没有安装时直接说明', async () => {
    expect((await collect())[0]).toMatchObject({ code: 'CLI_MISSING' });
  });

  it('超时后报错', async () => {
    fake('sleep 30');
    expect(await collect({ timeoutMs: 200 })).toEqual([expect.objectContaining({ code: 'TIMEOUT' })]);
  });

  it('取消时结束整个进程组，之后不再有事件', async () => {
    fake('sleep 30 & echo "{\\"type\\":\\"delta\\",\\"text\\":\\"$!\\"}"; wait');
    const events = [];
    const stop = runTurn({ provider, request: { prompt: '题目' }, onEvent: (event) => events.push(event) });
    await expect.poll(() => events.length).toBe(1);
    stop();
    const alive = () => { try { return process.kill(Number(events[0].text), 0); } catch { return false; } };
    await expect.poll(alive).toBe(false);
    expect(events).toHaveLength(1);
  });
});

describe('安装', () => {
  it('按加载路径算出未打包扩展的 ID', () => {
    expect(unpackedExtensionId('/tmp/chrome-mv3')).toBe('diecnfegpbepjpmaakagfpepniidaaoa');
  });

  it('清单只放行指定扩展，启动脚本能处理带引号的路径', () => {
    expect(buildManifest('/x/run.sh', ['a', 'a']).allowed_origins).toEqual(['chrome-extension://a/']);
    expect(buildLauncher({ host: "/it's/host.mjs", node: '/n', path: '/bin' })).toContain("exec '/n' '/it'\\''s/host.mjs'");
  });
});
