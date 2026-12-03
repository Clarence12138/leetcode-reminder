import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ListsView } from '../entrypoints/dashboard/views/ListsView';
import { computeListProgress, pickNextPracticeProblem } from '../src/domain/practice-plan';
import type { DailySummary, ProblemRecord, Settings } from '../src/domain/types';
import {
  capturePracticeListIntent,
  clearPracticeListIntent,
  readPracticeListIntent,
  withPracticeListIntent,
} from '../src/leetcode/url';
import { ToastProvider } from '../src/ui/components';
import { installChromeMock, makeProblem, settings } from './ui-fixtures';

const NOW = Date.now();
const DAY = 86_400_000;

function makeRecord(slug: string, frontendId: string, title: string, nextReviewAt: number | null): ProblemRecord {
  const base = makeProblem(frontendId, title, 'EASY', ['数组']);
  return {
    ...base,
    problemId: `leetcode-cn:${slug}`,
    slug,
    url: `https://leetcode.cn/problems/${slug}/`,
    nextReviewAt,
  };
}

describe('按预设题单刷题 · 领域与 URL 意图', () => {
  it('统计题单进度并按顺序选出下一道未刷题', () => {
    const practiced = [
      makeRecord('ti-huan-kong-ge-lcof', 'LCR 122', '路径加密', NOW + 3 * DAY),
      makeRecord('zuo-xuan-zhuan-zi-fu-chuan-lcof', 'LCR 182', '动态口令', NOW - DAY),
    ];
    const progress = computeListProgress('lcof-75', practiced, { now: NOW });
    expect(progress.total).toBe(75);
    expect(progress.practiced).toBe(2);
    expect(progress.todo).toBe(73);
    expect(progress.due).toBe(1);
    expect(progress.nextTodo?.slug).toBe('biao-shi-shu-zhi-de-zi-fu-chuan-lcof');
    expect(progress.firstDue?.slug).toBe('zuo-xuan-zhuan-zi-fu-chuan-lcof');

    const next = pickNextPracticeProblem('lcof-75', practiced, {
      now: NOW,
      excludeSlug: 'biao-shi-shu-zhi-de-zi-fu-chuan-lcof',
    });
    expect(next?.problem.slug).toBe('ba-zi-fu-chuan-zhuan-huan-cheng-zheng-shu-lcof');
    expect(next?.url).toBe('https://leetcode.cn/problems/ba-zi-fu-chuan-zhuan-huan-cheng-zheng-shu-lcof/?xiaoshuaji_list=lcof-75');
  });

  it('捕获并清理 URL 里的题单来源参数，写入 sessionStorage 后可读取和清除', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    };
    const replaceState = vi.fn();
    const url = withPracticeListIntent('https://leetcode.cn/problems/two-sum/', 'hot-100');
    expect(url).toBe('https://leetcode.cn/problems/two-sum/?xiaoshuaji_list=hot-100');

    const captured = capturePracticeListIntent(url, storage, { replaceState, state: null });
    expect(captured).toBe('hot-100');
    expect(replaceState).toHaveBeenCalledWith(null, '', '/problems/two-sum/');
    expect(readPracticeListIntent('two-sum', storage)).toBe('hot-100');

    clearPracticeListIntent('two-sum', storage);
    expect(readPracticeListIntent('two-sum', storage)).toBeNull();
  });
});

describe('面板 · 预设题单页', () => {
  let sendMessage: ReturnType<typeof vi.fn>;
  const practicedTwoSum = makeRecord('two-sum', '1', '两数之和', NOW + 5 * DAY);
  const dueGroupAnagrams = makeRecord('group-anagrams', '49', '字母异位词分组', NOW - DAY);
  const listSummary: DailySummary = {
    problems: [practicedTwoSum, dueGroupAnagrams],
    dueProblems: [dueGroupAnagrams],
    pendingReviews: [],
    recentReviews: [],
    issues: [],
  };

  beforeEach(() => {
    sendMessage = vi.fn().mockResolvedValue({ ok: true, data: settings });
    installChromeMock(sendMessage);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  function renderLists(config: Settings = settings, refresh = vi.fn().mockResolvedValue(undefined)) {
    render(
      <ToastProvider>
        <ListsView refresh={refresh} settings={config} summary={listSummary} />
      </ToastProvider>,
    );
    return { refresh };
  }

  it('展示 4 个内置题单（含剑指 Offer 75），可切换题单并按章节浏览', () => {
    renderLists();
    const tablist = within(screen.getByRole('tablist', { name: '预设题单列表' }));
    expect(tablist.getByRole('tab', { name: /力扣 Hot 100/ })).toBeInTheDocument();
    expect(tablist.getByRole('tab', { name: /面试经典 150/ })).toBeInTheDocument();
    expect(tablist.getByRole('tab', { name: /CodeTop 高频 100/ })).toBeInTheDocument();
    const offerTab = tablist.getByRole('tab', { name: /剑指 Offer 75/ });
    expect(offerTab).toBeInTheDocument();

    // Hot 100 中前两题已刷，主 CTA 指向第 3 题「最长连续序列」
    const hero = within(document.querySelector<HTMLElement>('.lhero')!);
    expect(hero.getByRole('link', { name: /继续刷 · 128\. 最长连续序列/ })).toHaveAttribute(
      'href',
      'https://leetcode.cn/problems/longest-consecutive-sequence/?xiaoshuaji_list=hot-100',
    );

    // 切到剑指 Offer 75，查看章节与题目
    fireEvent.click(offerTab);
    expect(hero.getByRole('heading', { level: 2, name: '剑指 Offer 75' })).toBeInTheDocument();
    expect(hero.getByRole('link', { name: /开始刷 · LCR 122\. 路径加密/ })).toHaveAttribute(
      'href',
      'https://leetcode.cn/problems/ti-huan-kong-ge-lcof/?xiaoshuaji_list=lcof-75',
    );
  });

  it('支持按章节折叠展开、按状态筛选和关键词搜索', () => {
    renderLists();
    const firstSection = within(document.querySelector<HTMLElement>('.lsec')!);
    const hashSectionBtn = firstSection.getByRole('button', { name: /哈希/ });
    expect(hashSectionBtn).toHaveAttribute('aria-expanded', 'true');
    expect(firstSection.getByText('两数之和')).toBeInTheDocument();

    fireEvent.click(hashSectionBtn);
    expect(hashSectionBtn).toHaveAttribute('aria-expanded', 'false');
    expect(firstSection.queryByText('两数之和')).not.toBeInTheDocument();

    const filterBar = within(document.querySelector<HTMLElement>('.lfilters')!);
    // 搜索关键词会自动展开匹配章节
    fireEvent.change(filterBar.getByRole('searchbox', { name: '搜索题单题目' }), { target: { value: '两数之和' } });
    expect(screen.getByText('两数之和')).toBeInTheDocument();
    fireEvent.click(filterBar.getByRole('button', { name: '清除筛选' }));

    // 切到「待复习」只展示到期的字母异位词分组
    fireEvent.click(filterBar.getByRole('radio', { name: /待复习/ }));
    expect(screen.getByText('字母异位词分组')).toBeInTheDocument();
    expect(screen.queryByText('两数之和')).not.toBeInTheDocument();
  });

  it('支持设为/取消当前主刷题单，并调用 settings.update', async () => {
    const { refresh } = renderLists();
    const tablist = within(screen.getByRole('tablist', { name: '预设题单列表' }));
    fireEvent.click(tablist.getByRole('tab', { name: /剑指 Offer 75/ }));
    const hero = within(document.querySelector<HTMLElement>('.lhero')!);
    fireEvent.click(hero.getByRole('button', { name: '设为当前主刷' }));
    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith({
      type: 'settings.update',
      payload: { activePracticeListId: 'lcof-75' },
    }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());

    cleanup();
    const { refresh: refresh2 } = renderLists({ ...settings, activePracticeListId: 'lcof-75' });
    const hero2 = within(document.querySelector<HTMLElement>('.lhero')!);
    fireEvent.click(hero2.getByRole('button', { name: '取消主刷题单' }));
    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith({
      type: 'settings.update',
      payload: { activePracticeListId: null },
    }));
    await waitFor(() => expect(refresh2).toHaveBeenCalledOnce());
  });
});
