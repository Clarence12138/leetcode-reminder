import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TutorSection } from '../entrypoints/dashboard/views/settings/TutorSection';
import { DEFAULT_TUTOR_CONFIG } from '../src/tutor/config';
import { TutorController } from '../src/tutor/controller';
import { cardShift, DEFAULT_LAYOUT, dragPanel, normalizeLayout, resolvePanel, snapLauncher } from '../src/tutor/layout';
import { Markdown, parseBlocks } from '../src/tutor/markdown';
import type { HostEventListener } from '../src/tutor/protocol';
import { TutorDock } from '../src/tutor/TutorDock';

let stored: Record<string, unknown>;
const request = vi.fn();
beforeEach(() => {
  sessionStorage.clear();
  stored = { tutor: { ...DEFAULT_TUTOR_CONFIG, enabled: true } };
  request.mockReset().mockResolvedValue(true);
  globalThis.chrome = {
    permissions: { request, contains: async () => true },
    runtime: { id: 'abc' },
    storage: {
      local: {
        get: async () => stored,
        set: async (items: Record<string, unknown>) => { stored = { ...stored, ...items }; },
      },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  } as unknown as typeof chrome;
});
afterEach(() => { cleanup(); globalThis.chrome = {} as typeof chrome; });

async function renderDock() {
  let emit: HostEventListener = () => undefined;
  const ask = vi.fn((_request: unknown, onEvent: HostEventListener) => { emit = onEvent; return () => undefined; });
  const controller = new TutorController({
    ask,
    getConfig: () => DEFAULT_TUTOR_CONFIG,
    loadContext: async () => ({ title: '1. 两数之和', statement: null, editor: null, verdict: null, review: null }),
  });
  controller.updateRoute({ slug: 'two-sum', submissionId: null });
  await act(async () => { render(<TutorDock controller={controller} />); });
  return { ask, emit: (event: Parameters<HostEventListener>[0]) => act(() => emit(event)) };
}

describe('TutorDock', () => {
  it('没有开启时不显示入口', async () => {
    stored = {};
    await renderDock();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('点快捷按钮提问，流式显示回答，结束后可以再问', async () => {
    const { ask, emit } = await renderDock();
    fireEvent.click(screen.getByRole('button', { name: '打开 AI 答疑' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '给点提示' })); });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '停止' })).toBeInTheDocument();
    emit({ type: 'delta', text: '想想 **哈希表**' });
    expect(screen.getByText('哈希表').tagName).toBe('STRONG');
    emit({ type: 'done' });
    expect(screen.getByRole('button', { name: '发送' })).toBeInTheDocument();
  });

  it('输入法选词的回车不发送，普通回车才发送', async () => {
    const { ask } = await renderDock();
    fireEvent.click(screen.getByRole('button', { name: '打开 AI 答疑' }));
    const input = screen.getByRole('textbox', { name: '向 AI 提问' });
    fireEvent.change(input, { target: { value: '为什么' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(ask).not.toHaveBeenCalled();
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue('');
  });
});

describe('面板布局', () => {
  const drag = (element: HTMLElement, from: readonly [number, number], to: readonly [number, number]): void => {
    fireEvent.pointerDown(element, { button: 0, clientX: from[0], clientY: from[1] });
    fireEvent.pointerMove(element, { clientX: to[0], clientY: to[1] });
    fireEvent.pointerUp(element, { clientX: to[0], clientY: to[1] });
  };

  it('拖动入口会换吸附位置并保存，且不会顺带打开面板', async () => {
    await renderDock();
    const tab = screen.getByRole('button', { name: '打开 AI 答疑' });
    drag(tab, [1000, 300], [512, 760]);
    fireEvent.click(tab);
    expect(tab).toHaveClass('is-bottom');
    expect(stored['tutor-layout']).toMatchObject({ launcher: { edge: 'bottom', along: 0.5 } });
    drag(tab, [512, 760], [512, 384]);
    expect(tab).toHaveClass('is-float');
    fireEvent.keyDown(tab, { key: 'ArrowLeft' });
    expect(tab).toHaveClass('is-left');
    fireEvent.pointerDown(tab, { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerUp(tab, { clientX: 1, clientY: 0 });
    fireEvent.click(tab);
    expect(screen.getByRole('complementary', { name: 'AI 答疑' })).toBeInTheDocument();
  });

  it('拖边框只动那条边，双击标题栏恢复默认', async () => {
    await renderDock();
    fireEvent.click(screen.getByRole('button', { name: '打开 AI 答疑' }));
    const panel = screen.getByRole('complementary', { name: 'AI 答疑' });
    const before = { left: panel.style.left, width: panel.style.width };
    drag(panel.querySelector('.is-left') as HTMLElement, [592, 300], [492, 300]);
    expect(panel.style.left).toBe(`${parseInt(before.left) - 100}px`);
    expect(panel.style.width).toBe(`${parseInt(before.width) + 100}px`);
    expect(stored['tutor-layout']).toMatchObject({ panel: { width: parseInt(before.width) + 100 } });
    fireEvent.doubleClick(panel.querySelector('header') as HTMLElement);
    expect(panel.style.width).toBe(before.width);
  });

  it('下拉框弹层挂在面板所在的层里，能切换 agent', async () => {
    await renderDock();
    fireEvent.click(screen.getByRole('button', { name: '打开 AI 答疑' }));
    fireEvent.click(screen.getByRole('combobox', { name: '选择 agent' }));
    expect(screen.getByRole('listbox').closest('.xsj-tutor-layer')).not.toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: /Codex/ })); });
    expect(stored.tutor).toMatchObject({ provider: 'codex' });
  });
});

describe('布局计算', () => {
  const view = { width: 1000, height: 800 };
  it('靠近边缘才吸附，角落取更近的一边', () => {
    expect(snapLauncher({ x: 10, y: 400 }, view)).toEqual({ edge: 'left', along: 0.5 });
    expect(snapLauncher({ x: 30, y: 5 }, view)).toEqual({ edge: 'top', along: 0.03 });
    expect(snapLauncher({ x: 500, y: 200 }, view)).toEqual({ edge: 'float', x: 0.5, y: 0.25 });
  });

  it('缩到最小或拖出窗口时，对边不动、面板不越界', () => {
    const rect = { left: 500, top: 100, width: 400, height: 500 };
    expect(dragPanel(rect, { handle: ['left', 'top'], dx: 900, dy: 900 }, view)).toEqual({ left: 580, top: 300, width: 320, height: 300 });
    expect(dragPanel(rect, { handle: ['right', 'bottom'], dx: 900, dy: 900 }, view)).toEqual({ left: 500, top: 100, width: 500, height: 700 });
    expect(dragPanel(rect, { handle: 'move', dx: -900, dy: 900 }, view)).toEqual({ left: 0, top: 300, width: 400, height: 500 });
  });

  it('面板挡住右下角才让评分卡挪开；窗口变小后收回可见范围', () => {
    expect(cardShift({ left: 568, top: 56, width: 420, height: 732 }, view)).toBe(444);
    expect(cardShift({ left: 12, top: 56, width: 420, height: 732 }, view)).toBeNull();
    expect(resolvePanel({ launcher: { edge: 'right', along: 0.5 }, panel: { left: 900, top: 700, width: 600, height: 600 } }, view)).toEqual({ left: 400, top: 200, width: 600, height: 600 });
    expect(normalizeLayout({ launcher: { edge: 'left', along: 9 }, panel: { left: 'x' } })).toEqual(DEFAULT_LAYOUT);
  });
});

describe('Markdown', () => {
  it('没写完的代码块也按代码显示，列表里的代码去掉缩进', () => {
    expect(parseBlocks('1. 做法\n   ```py\n   a = 1\n     b\n   ```\n- 二\n```js\nx')).toEqual([
      { kind: 'list', items: [{ marker: '1.', depth: 0, text: '做法' }] },
      { kind: 'code', language: 'py', code: 'a = 1\n  b' },
      { kind: 'list', items: [{ marker: '-', depth: 0, text: '二' }] },
      { kind: 'code', language: 'js', code: 'x' },
    ]);
  });

  it('不执行 HTML，不生成危险链接，数学式显示成文字', () => {
    const { container } = render(<Markdown text={'<img src=x onerror=alert(1)> [点](javascript:alert(1)) [文档](https://a.cn) $O(n \\times m)$ a*b'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelectorAll('a')).toHaveLength(1);
    expect(container.textContent).toContain('O(n ×m) a*b');
  });
});

describe('TutorSection', () => {
  it('开启时先要权限；拒绝则保持关闭', async () => {
    stored = {};
    request.mockResolvedValue(false);
    const reload = vi.fn();
    await act(async () => { render(<TutorSection reload={reload} />); });
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: '启用 AI 答疑' })); });
    expect(request).toHaveBeenCalledWith({ permissions: ['nativeMessaging'] });
    expect(stored.tutor).toBeUndefined();
    expect(reload).not.toHaveBeenCalled();
    request.mockResolvedValue(true);
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: '启用 AI 答疑' })); });
    expect(stored.tutor).toMatchObject({ enabled: true });
    expect(screen.getByRole('button', { name: '测试连接' })).toBeInTheDocument();
    // 这个页面在授权前打开，没有 connectNative，要刷新一次。
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('模型来自 CLI；推理等级随模型变化，换模型后回到它的默认等级', async () => {
    const catalog = {
      type: 'models', defaultModel: 'b',
      models: [
        { id: 'a', label: '甲', efforts: ['low', 'ultra'], defaultEffort: 'low' },
        { id: 'b', label: '乙', efforts: [], defaultEffort: null },
      ],
    };
    const listeners: ((value: unknown) => void)[] = [];
    const port = {
      postMessage: vi.fn(), disconnect: vi.fn(), onDisconnect: { addListener: vi.fn() },
      onMessage: { addListener: (listener: (value: unknown) => void) => listeners.push(listener) },
    };
    Object.assign(chrome.runtime, { connectNative: () => port });
    await act(async () => { render(<TutorSection />); });
    expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'models', provider: 'claude' }));
    act(() => listeners.forEach((listener) => listener(catalog)));
    const effort = screen.getByRole('combobox', { name: '推理等级' });
    expect(effort).toHaveTextContent('不支持调整');
    expect(effort).toBeDisabled();
    fireEvent.click(screen.getByRole('combobox', { name: 'Claude Code 的模型' }));
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: '甲' })); });
    expect(stored.tutor).toMatchObject({ choices: { claude: { model: 'a', label: '甲', effort: 'low' } } });
    fireEvent.click(effort);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['low低', 'ultra']);
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: 'ultra' })); });
    expect(stored.tutor).toMatchObject({ choices: { claude: { effort: 'ultra' } } });
    // 下次打开设置时 CLI 换了叫法：保存的名称跟着更新，等级不动
    cleanup();
    await act(async () => { render(<TutorSection />); });
    const renamed = { ...catalog, models: [{ ...catalog.models[0], label: '甲 2' }] };
    await act(async () => { listeners.forEach((listener) => listener(renamed)); });
    expect(stored.tutor).toMatchObject({ choices: { claude: { model: 'a', label: '甲 2', effort: 'ultra' } } });
  });
});
