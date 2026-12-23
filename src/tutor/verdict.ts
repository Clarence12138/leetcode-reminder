import { z } from 'zod';
import type { LeetCodeCnClient } from '../leetcode/api-client';
import { clip } from './prompt';

/** 判题轮询接口过几分钟就只返回 PENDING，这里用提交详情页的查询，历史提交也能读到。 */
const SUBMISSION_QUERY = `
  query submissionDetails($submissionId: ID!) {
    submissionDetail(submissionId: $submissionId) {
      statusDisplay
      passedTestCaseCnt
      totalTestCaseCnt
      ... on GeneralSubmissionNode {
        outputDetail { codeOutput expectedOutput input compileError runtimeError lastTestcase }
      }
    }
  }
`;

const textSchema = z.string().nullish().catch(undefined);
const countSchema = z.number().nullish().catch(undefined);

const submissionSchema = z.object({
  data: z.object({
    submissionDetail: z.object({
      statusDisplay: textSchema,
      passedTestCaseCnt: countSchema,
      totalTestCaseCnt: countSchema,
      outputDetail: z.object({
        codeOutput: textSchema,
        expectedOutput: textSchema,
        input: textSchema,
        compileError: textSchema,
        runtimeError: textSchema,
        lastTestcase: textSchema,
      }).nullish().catch(undefined),
    }).nullable(),
  }),
});

type SubmissionDetail = NonNullable<z.output<typeof submissionSchema>['data']['submissionDetail']>;

const MAX_FIELD = 2_000;

/** 读取一次提交的结果，只用来拼提示词，不落盘。 */
export async function loadVerdict(
  client: Pick<LeetCodeCnClient, 'graphql'>,
  submissionId: string,
  signal: AbortSignal,
): Promise<string> {
  try {
    const { data } = await client.graphql({
      query: SUBMISSION_QUERY,
      variables: { submissionId },
      schema: submissionSchema,
      label: '提交详情',
    }, signal);
    if (data.submissionDetail?.statusDisplay) return describeVerdict(data.submissionDetail);
  } catch (error) {
    if (signal.aborted) throw error;
  }
  return '有一次提交，但没能读到判题结果。需要时请让我把报错或失败用例贴给你。';
}

function describeVerdict({ outputDetail, passedTestCaseCnt, statusDisplay, totalTestCaseCnt }: SubmissionDetail): string {
  const hasCounts = typeof passedTestCaseCnt === 'number' && typeof totalTestCaseCnt === 'number';
  const rows: readonly (readonly [string, string | null | undefined])[] = [
    ['结果', statusDisplay],
    ['通过用例', hasCounts ? `${passedTestCaseCnt} / ${totalTestCaseCnt}` : null],
    ...failureRows(outputDetail),
  ];
  return rows.flatMap(([label, value]) => {
    if (!value) return [];
    const text = clip(value, MAX_FIELD);
    return [text.includes('\n') ? `${label}：\n\`\`\`\n${text}\n\`\`\`` : `${label}：${text}`];
  }).join('\n');
}

function failureRows(output: SubmissionDetail['outputDetail']): (readonly [string, string | null | undefined])[] {
  if (!output) return [];
  return [
    ['报错', output.compileError || output.runtimeError],
    ['失败用例的输入', output.lastTestcase || output.input],
    ['我的输出', output.codeOutput],
    ['预期输出', output.expectedOutput],
  ];
}
