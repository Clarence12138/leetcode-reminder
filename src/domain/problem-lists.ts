import { buildProblemUrl } from '../leetcode/url';
import {
  BUILTIN_PROBLEM_LIST_IDS,
  isBuiltinProblemListId,
  type BuiltinProblemListId,
} from './problem-list-ids';
import rawData from './problem-lists-data.json';
import type { Difficulty } from './types';

export { BUILTIN_PROBLEM_LIST_IDS, isBuiltinProblemListId, type BuiltinProblemListId };

export interface BuiltinProblemItem {
  readonly slug: string;
  readonly frontendId: string;
  readonly title: string;
  readonly difficulty: Difficulty;
  readonly url: string;
}

export interface BuiltinProblemSection {
  readonly id: string;
  readonly name: string;
  readonly slugs: readonly string[];
  readonly items: readonly BuiltinProblemItem[];
}

export interface BuiltinProblemList {
  readonly id: BuiltinProblemListId;
  readonly name: string;
  readonly shortName: string;
  readonly description: string;
  readonly slugs: readonly string[];
  readonly sections: readonly BuiltinProblemSection[];
  readonly items: readonly BuiltinProblemItem[];
}

interface RawProblemMeta {
  readonly frontendId: string;
  readonly title: string;
  readonly difficulty: Difficulty;
}

interface RawSection {
  readonly id: string;
  readonly name: string;
  readonly slugs: readonly string[];
}

interface RawList {
  readonly id: BuiltinProblemListId;
  readonly name: string;
  readonly shortName: string;
  readonly description: string;
  readonly sections: readonly RawSection[];
}

interface RawDataset {
  readonly problems: Readonly<Record<string, RawProblemMeta>>;
  readonly lists: readonly RawList[];
}

const dataset = rawData as RawDataset;

function buildProblemItem(slug: string): BuiltinProblemItem {
  const meta = dataset.problems[slug];
  if (!meta) throw new Error(`内置题单缺少题目元数据：${slug}`);
  return {
    slug,
    frontendId: meta.frontendId,
    title: meta.title,
    difficulty: meta.difficulty,
    url: buildProblemUrl(slug),
  };
}

function buildSection(raw: RawSection): BuiltinProblemSection {
  return {
    id: raw.id,
    name: raw.name,
    slugs: raw.slugs,
    items: raw.slugs.map(buildProblemItem),
  };
}

function buildList(raw: RawList): BuiltinProblemList {
  const sections = raw.sections.map(buildSection);
  const items = sections.flatMap((section) => section.items);
  return {
    id: raw.id,
    name: raw.name,
    shortName: raw.shortName,
    description: raw.description,
    slugs: items.map((item) => item.slug),
    sections,
    items,
  };
}

export const BUILTIN_PROBLEM_LISTS: readonly BuiltinProblemList[] = dataset.lists.map(buildList);

const LIST_BY_ID = new Map<BuiltinProblemListId, BuiltinProblemList>(
  BUILTIN_PROBLEM_LISTS.map((list) => [list.id, list]),
);

const SLUG_SETS = new Map<BuiltinProblemListId, ReadonlySet<string>>(
  BUILTIN_PROBLEM_LISTS.map((list) => [list.id, new Set(list.slugs)]),
);

export function getBuiltinProblemList(id: BuiltinProblemListId): BuiltinProblemList {
  const list = LIST_BY_ID.get(id);
  if (!list) throw new Error(`未知题单：${id}`);
  return list;
}

export function isSlugInBuiltinList(slug: string, listId: BuiltinProblemListId): boolean {
  return SLUG_SETS.get(listId)?.has(slug) ?? false;
}

export function matchBuiltinListsForSlug(slug: string): readonly BuiltinProblemListId[] {
  return BUILTIN_PROBLEM_LISTS
    .filter((list) => SLUG_SETS.get(list.id)?.has(slug) ?? false)
    .map((list) => list.id);
}
