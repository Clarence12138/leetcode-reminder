import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { relayTutorPort } from '../src/background/tutor-relay';
import { LeetCodeCnClient } from '../src/leetcode/api-client';
import { askThroughBackground } from '../src/tutor/ask-client';
import { DEFAULT_TUTOR_CONFIG, normalizeTutorConfig, type TutorConfig } from '../src/tutor/config';
import { TutorController } from '../src/tutor/controller';
import { answerEditorRequests, requestEditorSnapshot } from '../src/tutor/editor-channel';
import { hostDisconnectReason, openHost } from '../src/tutor/host-client';
import { problemHtmlToText } from '../src/tutor/problem-text';
import type { TutorContext } from '../src/tutor/prompt';
import type { AskRequest, HostEvent, HostEventListener } from '../src/tutor/protocol';
import { loadVerdict } from '../src/tutor/verdict';

const CONTEXT: TutorContext = {
  title: '1. 两数之和（简单）',
  statement: '给定数组 nums',
  editor: { language: 'python', code: 'return []' },
  verdict: '结果：解答错误',
  review: null,
};

function setup(initial: Partial<TutorConfig> = {}) {
  const state = { config: { ...DEFAULT_TUTOR_CONFIG, ...initial }, context: CONTEXT };
  const calls: { request: AskRequest; emit: HostEventListener; cancel: ReturnType<typeof vi.fn> }[] = [];
  const loadContext = vi.fn(async () => state.context);
  const controller = new TutorController({
    getConfig: () => state.config,
    loadContext,
    ask: (request, emit) => {
      const cancel = vi.fn();
      calls.push({ request, emit, cancel });
      return cancel;
    },
  });
  controller.updateRoute({ slug: 'two-sum', submissionId: null });
  const reply = (text: string, sessionId = 's1'): void => {
    const call = calls.at(-1);
    call?.emit({ type: 'session', sessionId });
    call?.emit({ type: 'delta', text });
    call?.emit({ type: 'done' });
  };
  return { calls, controller, loadContext, reply, state };
}

describe('TutorController', () => {
  it('首轮带完整上下文，续聊只带变化的部分', async () => {
    const { calls, controller, reply, state } = setup();
    await controller.ask('完整问题', '短标题');
    expect(calls[0]?.request).toMatchObject({ provider: 'claude', model: null, effort: null, sessionId: null });
    expect(calls[0]?.request.prompt).toContain('给定数组 nums');
    reply('用哈希表');
    expect(controller.getSnapshot().messages.map(({ state: s, text }) => [text, s])).toEqual([['短标题', 'done'], ['用哈希表', 'done']]);

    await controller.ask('为什么');
    expect(calls[1]?.request.sessionId).toBe('s1');
    expect(calls[1]?.request.prompt).toBe('# 我的问题\n\n为什么');
    reply('因为快');

    state.context = { ...CONTEXT, editor: { language: 'python', code: 'return [0, 1]' } };
    await controller.ask('改好了吗');
    expect(calls[2]?.request.prompt).toContain('我更新后的代码');
    expect(calls[2]?.request.prompt).not.toContain('给定数组 nums');
  });

  it('换 agent 后开新会话，并附上之前的对话', async () => {
    const { calls, controller, reply, state } = setup();
    await controller.ask('问题一');
    reply('回答一');
    state.config = { ...state.config, provider: 'codex', choices: { ...state.config.choices, codex: { model: 'gpt-x', label: 'X', effort: 'ultra' } } };
    await controller.ask('问题二');
    expect(calls[1]?.request).toMatchObject({ provider: 'codex', model: 'gpt-x', effort: 'ultra', sessionId: null });
    expect(calls[1]?.request.prompt).toContain('你：回答一');
    expect(calls[1]?.request.prompt).toContain('给定数组 nums');
  });

  it('停止后保留已有内容、忽略迟到的事件，下次不再续用会话', async () => {
    const { calls, controller } = setup();
    await controller.ask('问题');
    calls[0]?.emit({ type: 'session', sessionId: 's1' });
    calls[0]?.emit({ type: 'delta', text: '一半' });
    controller.stop();
    calls[0]?.emit({ type: 'delta', text: '迟到' });
    expect(calls[0]?.cancel).toHaveBeenCalled();
    expect(controller.getSnapshot()).toMatchObject({ busy: false, messages: [{}, { text: '一半', state: 'stopped' }] });
    await controller.ask('继续');
    expect(calls[1]?.request.sessionId).toBeNull();
  });

  it('读取上下文期间停止，不会再发出提问', async () => {
    const { calls, controller } = setup();
    const pending = controller.ask('问题');
    controller.stop();
    await pending;
    expect(calls).toHaveLength(0);
    expect(controller.getSnapshot().messages.at(-1)?.state).toBe('stopped');
  });

  it('切题会停止回答，两题的对话互不影响', async () => {
    const { calls, controller } = setup();
    await controller.ask('问题');
    controller.updateRoute({ slug: 'lru-cache', submissionId: null });
    expect(calls[0]?.cancel).toHaveBeenCalled();
    expect(controller.getSnapshot().messages).toEqual([]);
    controller.updateRoute({ slug: 'two-sum', submissionId: null });
    expect(controller.getSnapshot().messages).toHaveLength(2);
  });

  it('记住本题最近一次提交，回到题面页后仍会带上', async () => {
    const { controller, loadContext } = setup();
    controller.updateRoute({ slug: 'two-sum', submissionId: '42' });
    controller.updateRoute({ slug: 'two-sum', submissionId: null });
    await controller.ask('哪里错了');
    expect(loadContext).toHaveBeenCalledWith('two-sum', '42', expect.anything());
  });

  it('出错和空回答都显示原因', async () => {
    const { calls, controller } = setup();
    await controller.ask('问题');
    calls[0]?.emit({ type: 'error', code: 'HOST_MISSING', message: 'not found' });
    expect(controller.getSnapshot().messages.at(-1)).toMatchObject({ state: 'failed', error: expect.stringContaining('没有找到桥接程序') });
    await controller.ask('问题');
    calls[1]?.emit({ type: 'done' });
    expect(controller.getSnapshot().messages.at(-1)?.state).toBe('failed');
  });
});

function fakePort(name = 'xiaoshuaji-tutor', url = 'https://leetcode.cn/problems/two-sum/') {
  const message: ((value: unknown) => void)[] = [];
  const disconnect: (() => void)[] = [];
  return {
    name,
    sender: { url },
    postMessage: vi.fn(),
    disconnect: vi.fn(),
    onMessage: { addListener: (listener: (value: unknown) => void) => message.push(listener) },
    onDisconnect: { addListener: (listener: () => void) => disconnect.push(listener) },
    receive: (value: unknown) => message.forEach((listener) => listener(value)),
    drop: () => disconnect.forEach((listener) => listener()),
  };
}
type FakePort = ReturnType<typeof fakePort>;
const asPort = (port: FakePort) => port as unknown as chrome.runtime.Port;
const REQUEST: AskRequest = { type: 'ask', provider: 'pi', effort: 'low', model: null, sessionId: null, system: 's', prompt: 'p' };

describe('后台转发', () => {
  it('转发提问和事件，页面断开时取消', () => {
    const port = fakePort();
    const cancel = vi.fn();
    let emit: HostEventListener = () => undefined;
    const open = vi.fn((_request: unknown, onEvent: HostEventListener) => { emit = onEvent; return cancel; });
    relayTutorPort(asPort(port), open);
    port.receive(REQUEST);
    port.receive(REQUEST);
    expect(open).toHaveBeenCalledTimes(1);
    emit({ type: 'delta', text: 'a' });
    port.drop();
    emit({ type: 'delta', text: 'b' });
    expect(port.postMessage.mock.calls).toEqual([[{ type: 'delta', text: 'a' }]]);
    expect(cancel).toHaveBeenCalled();
  });

  it('拒绝其他页面和格式不对的请求', () => {
    const open = vi.fn(() => () => undefined);
    const other = fakePort('xiaoshuaji-tutor', 'https://evil.example/');
    relayTutorPort(asPort(other), open);
    expect(other.disconnect).toHaveBeenCalled();
    const port = fakePort();
    relayTutorPort(asPort(port), open);
    port.receive({ ...REQUEST, command: 'rm' });
    expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ code: 'BAD_REQUEST' }));
    expect(open).not.toHaveBeenCalled();
  });
});

describe('桥接连接', () => {
  const original = globalThis.chrome;
  afterEach(() => { globalThis.chrome = original; });

  it.each([[false, 'PERMISSION'], [true, 'PERMISSION_PENDING']])('接口不存在时区分没授权和还没生效：%s', async (granted, code) => {
    globalThis.chrome = { runtime: {}, permissions: { contains: async () => granted } } as unknown as typeof chrome;
    const events: HostEvent[] = [];
    openHost({ type: 'probe' }, (event) => events.push(event));
    await vi.waitFor(() => expect(events).toMatchObject([{ type: 'error', code }]));
  });

  it('刚授权时等后台重启后自动重试一次；停止后不再重试', () => {
    vi.useFakeTimers();
    const ports: FakePort[] = [];
    const connect = () => { const port = fakePort(); ports.push(port); return port; };
    globalThis.chrome = { runtime: { connect } } as unknown as typeof chrome;
    const events: HostEvent[] = [];
    const pending = { type: 'error', code: 'PERMISSION_PENDING', message: '' };
    askThroughBackground(REQUEST, (event) => events.push(event));
    ports[0]?.receive(pending);
    expect(events).toMatchObject([{ type: 'status' }]);
    vi.advanceTimersByTime(40_000);
    ports[1]?.receive(pending);
    expect(events.at(-1)).toEqual(pending);

    const stop = askThroughBackground(REQUEST, () => undefined);
    ports[2]?.receive(pending);
    stop();
    vi.advanceTimersByTime(40_000);
    expect(ports).toHaveLength(3);
    vi.useRealTimers();
  });

  it('结束事件之后的断开不再报错；中途断开会说明原因', () => {
    const port = fakePort();
    const runtime = { connectNative: () => port, lastError: { message: 'Specified native messaging host not found.' } };
    globalThis.chrome = { runtime } as unknown as typeof chrome;
    const events: HostEvent[] = [];
    openHost(REQUEST, (event) => events.push(event));
    port.receive({ type: 'done' });
    port.drop();
    expect(events).toEqual([{ type: 'done' }]);
    expect(port.disconnect).toHaveBeenCalled();

    const broken = fakePort();
    runtime.connectNative = () => broken;
    openHost(REQUEST, (event) => events.push(event));
    broken.drop();
    expect(events.at(-1)).toMatchObject({ type: 'error', code: 'HOST_MISSING' });
    expect(hostDisconnectReason('Access to the specified native messaging host is forbidden.').code).toBe('HOST_FORBIDDEN');
  });
});

describe('上下文', () => {
  it('题面 HTML 转文本，保留指数、列表和示例', () => {
    const html = '<p>给定&nbsp;<code>nums</code>，长度 <code>10<sup>4</sup></code></p><ul>\n<li>只有一个答案</li>\n</ul><pre><strong>输入：</strong>nums = [2,7]\n<strong>输出：</strong>[0,1]</pre>';
    expect(problemHtmlToText(html)).toBe('给定 `nums`，长度 `10^4`\n\n- 只有一个答案\n\n```\n输入：nums = [2,7]\n输出：[0,1]\n```');
  });

  it('提交详情按出现的字段描述，变形字段忽略；读不到时如实说明', async () => {
    const read = (submissionDetail: unknown) => loadVerdict(new LeetCodeCnClient({
      fetcher: async () => Response.json({ data: { submissionDetail } }),
    }), '42', new AbortController().signal);
    const outputDetail = { lastTestcase: '[3,3]\n6', codeOutput: '[0,0]', expectedOutput: '[0,1]', compileError: '', runtimeError: 5 };
    expect(await read({ statusDisplay: 'Wrong Answer', passedTestCaseCnt: 3, totalTestCaseCnt: 63, outputDetail }))
      .toBe('结果：Wrong Answer\n通过用例：3 / 63\n失败用例的输入：\n```\n[3,3]\n6\n```\n我的输出：[0,0]\n预期输出：[0,1]');
    expect(await read({ statusDisplay: 'Accepted', passedTestCaseCnt: 63, totalTestCaseCnt: 63, outputDetail: null })).toBe('结果：Accepted\n通过用例：63 / 63');
    expect(await read(null)).toContain('没能读到判题结果');
  });

  it('设置损坏时回到默认值，且默认关闭', () => {
    expect(normalizeTutorConfig('x')).toEqual(DEFAULT_TUTOR_CONFIG);
    expect(normalizeTutorConfig({ enabled: 1, provider: 'x', choices: { pi: { model: '--bad', label: 'x', effort: '-x' }, codex: 3 } })).toEqual(DEFAULT_TUTOR_CONFIG);
  });
});

describe('编辑器通道', () => {
  let doc: Document;
  beforeEach(() => { doc = document.implementation.createHTMLDocument(); });
  const model = (language: string, code: string) => ({ getLanguageId: () => language, getValue: () => code });
  const editor = (language: string, code: string, options: { readOnly?: boolean; visible?: boolean } = {}) => ({
    getModel: () => model(language, code),
    getRawOptions: () => ({ readOnly: options.readOnly ?? false }),
    getDomNode: () => ({ getClientRects: () => (options.visible === false ? [] : [1]) }) as unknown as HTMLElement,
  });

  it('没有应答时返回 null', () => {
    expect(requestEditorSnapshot(doc)).toBeNull();
    answerEditorRequests(() => undefined, doc);
    expect(requestEditorSnapshot(doc)).toBeNull();
  });

  it('选可见、可编辑的代码，跳过测试用例和提交记录', () => {
    answerEditorRequests(() => ({
      editor: {
        getEditors: () => [
          editor('plaintext', '[1]'), editor('java', '旧提交', { readOnly: true }),
          editor('java', '隐藏', { visible: false }), editor('java', 'class Solution {}'),
        ],
      },
    }), doc);
    expect(requestEditorSnapshot(doc)).toEqual({ language: 'java', code: 'class Solution {}' });
  });
});
