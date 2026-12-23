import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TutorSection } from '../entrypoints/dashboard/views/settings/TutorSection';
import { DEFAULT_TUTOR_CONFIG } from '../src/tutor/config';
import { TutorController } from '../src/tutor/controller';
import { cardShift, DEFAULT_LAYOUT, dragPanel, normalizeLayout, resolvePanel, snapLauncher } from '../src/tutor/layout';
import { closeInline, Markdown, parseBlocks } from '../src/tutor/markdown';
import type { HostEventListener } from '../src/tutor/protocol';
import { createPacer } from '../src/tutor/smooth-text';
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
    expect((await screen.findByText('哈希表')).tagName).toBe('STRONG');
    emit({ type: 'done' });
    expect(screen.getByRole('button', { name: '发送' })).toBeInTheDocument();
  });

  it('一次到一大段时逐步放出，点停止立即显示全部', async () => {
    const { emit } = await renderDock();
    fireEvent.click(screen.getByRole('button', { name: '打开 AI 答疑' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '给点提示' })); });
    const list = document.querySelector('.xsj-tutor-list') as HTMLElement;
    const text = '好'.repeat(5_000);
    const shown = () => /好+/u.exec(list.textContent ?? '')?.[0].length ?? 0;
    emit({ type: 'delta', text });
    await waitFor(() => expect(shown()).toBeGreaterThan(0));
    expect(shown()).toBeLessThan(text.length);
    expect(list).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(screen.getByRole('button', { name: '停止' }));
    expect(shown()).toBe(text.length);
    expect(list).toHaveAttribute('aria-busy', 'false');
  });

  it('吐字时跟到底部，往上滚一点就不再跟，滚回底部继续跟', async () => {
    const { emit } = await renderDock();
    fireEvent.click(screen.getByRole('button', { name: '打开 AI 答疑' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '给点提示' })); });
    const list = document.querySelector('.xsj-tutor-list') as HTMLElement;
    let height = 1_000;
    Object.defineProperties(list, { clientHeight: { value: 200 }, scrollHeight: { get: () => height } });
    const grow = async (text: string): Promise<void> => {
      height += 100;
      emit({ type: 'delta', text });
      await screen.findByText(new RegExp(`${text}$`, 'u'));
    };
    const scrollTo = (top: number): void => { list.scrollTop = top; fireEvent.scroll(list); };
    await grow('甲');
    expect(list.scrollTop).toBe(1_100);
    scrollTo(895);
    await grow('乙');
    expect(list.scrollTop).toBe(895);
    scrollTo(1_000);
    await grow('丙');
    expect(list.scrollTop).toBe(1_300);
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

describe('匀速吐字', () => {
  it('一阵文字分到多帧放出，隔很久才有一帧时一次补齐', () => {
    const pace = createPacer();
    let backlog = 100;
    const steps = Array.from({ length: 60 }, () => {
      const step = pace(backlog, 1_000 / 60);
      backlog -= step;
      return step;
    });
    expect(Math.max(...steps)).toBeLessThan(6);
    expect(backlog).toBeLessThan(5);
    expect(createPacer()(5_000, 2_000)).toBe(5_000);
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

  it.each([
    ['用 **哈希', '用 **哈希**'],
    ['用 **哈希*', '用 **哈希**'],
    ['用 *', '用 '],
    ['用 **', '用 '],
    ['调 `a ** b', '调 `a ** b`'],
    ['是 $O(n', '是 $O(n$'],
    ['**完** 整 *斜*', '**完** 整 *斜*'],
    ['2 ** 3', '2 ** 3'],
    ['**上一行\n下一行', '**上一行\n下一行'],
  ])('吐字途中补上没写完的行内标记：%s', (text, expected) => {
    expect(closeInline(text)).toBe(expected);
  });

  it('吐字途中不显示孤立的标记，也不改动代码块里的内容', () => {
    const shown = (text: string) => render(<Markdown streaming text={text} />).container.textContent;
    expect(['说明\n##', '说明\n1.', '说明\n``', '说明\n--'].map(shown)).toEqual(['说明', '说明', '说明', '说明']);
    expect(shown('```py\nx = a ** b')).toContain('x = a ** b');
    expect(shown('```py\nx = a ** b')).not.toContain('b**');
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

  it('默认 agent 是 Claude Code 时有默认收起的风险提示，换成别的就不显示', async () => {
    await act(async () => { render(<TutorSection />); });
    expect(screen.getByText('使用 Claude Code 的风险提示').closest('details')).not.toHaveAttribute('open');
    fireEvent.click(screen.getByRole('combobox', { name: '默认 agent' }));
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: 'Codex' })); });
    expect(screen.queryByText('使用 Claude Code 的风险提示')).toBeNull();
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
