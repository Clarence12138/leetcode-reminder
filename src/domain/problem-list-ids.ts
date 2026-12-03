export const BUILTIN_PROBLEM_LIST_IDS = [
  'hot-100',
  'top-interview-150',
  'codetop-100',
  'lcof-75',
] as const;

export type BuiltinProblemListId = (typeof BUILTIN_PROBLEM_LIST_IDS)[number];

const ID_SET: ReadonlySet<string> = new Set(BUILTIN_PROBLEM_LIST_IDS);

export function isBuiltinProblemListId(value: string | null | undefined): value is BuiltinProblemListId {
  return typeof value === 'string' && ID_SET.has(value);
}
