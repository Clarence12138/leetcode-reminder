import { z } from 'zod';
import type { ReviewContext } from '../domain/types';
import type { LeetCodeCnClient } from '../leetcode/api-client';
import { buildProblemId } from '../leetcode/url';
import { sendExtensionRequest } from '../shared/messaging';
import { difficultyLabel, formatInDisplayZone, ratingLabel } from '../ui/format';
import { requestEditorSnapshot } from './editor-channel';
import { problemHtmlToText } from './problem-text';
import type { TutorContext } from './prompt';
import { loadVerdict } from './verdict';

const STATEMENT_QUERY = `
  query questionStatement($titleSlug: String!) {
    question(titleSlug: $titleSlug) {
      questionFrontendId
      title
      translatedTitle
      difficulty
      content
      translatedContent
    }
  }
`;

const statementSchema = z.object({
  data: z.object({
    question: z.object({
      questionFrontendId: z.string(),
      title: z.string(),
      translatedTitle: z.string().nullish(),
      difficulty: z.string(),
      content: z.string().nullish(),
      translatedContent: z.string().nullish(),
    }),
  }),
});

interface Statement {
  readonly title: string;
  readonly text: string | null;
}

const RECENT_REVIEWS = 5;

/** 收集一次提问要用的上下文。除题名外都允许缺失，读不到就不带。 */
export class TutorContextLoader {
  private readonly statements = new Map<string, Statement>();

  constructor(private readonly client: Pick<LeetCodeCnClient, 'graphql'>) {}

  async load(slug: string, submissionId: string | null, signal: AbortSignal): Promise<TutorContext> {
    const editor = requestEditorSnapshot();
    const [statement, verdict, review] = await Promise.all([
      this.loadStatement(slug, signal),
      submissionId ? loadVerdict(this.client, submissionId, signal) : null,
      loadReview(slug),
    ]);
    return { title: statement.title, statement: statement.text, editor, verdict, review };
  }

  private async loadStatement(slug: string, signal: AbortSignal): Promise<Statement> {
    const cached = this.statements.get(slug);
    if (cached) return cached;
    try {
      const { data } = await this.client.graphql({
        query: STATEMENT_QUERY,
        variables: { titleSlug: slug },
        schema: statementSchema,
        label: '题面',
      }, signal);
      const statement = toStatement(data.question);
      this.statements.set(slug, statement);
      return statement;
    } catch (error) {
      if (signal.aborted) throw error;
      return { title: slug, text: null };
    }
  }
}

function toStatement(question: z.output<typeof statementSchema>['data']['question']): Statement {
  const html = question.translatedContent || question.content;
  const difficulty = difficultyLabel[question.difficulty.toUpperCase() as keyof typeof difficultyLabel] ?? question.difficulty;
  return {
    title: `${question.questionFrontendId}. ${question.translatedTitle || question.title}（${difficulty}）`,
    text: html ? problemHtmlToText(html) : null,
  };
}

async function loadReview(slug: string): Promise<string | null> {
  try {
    return describeReview(await sendExtensionRequest({ type: 'review.context', payload: { problemId: buildProblemId(slug) } }));
  } catch {
    return null;
  }
}

export function describeReview({ history }: Pick<ReviewContext, 'history'>): string | null {
  if (history.length === 0) return null;
  const recent = history.slice(-RECENT_REVIEWS).map(({ acceptedAt, rating }) => (
    `${formatInDisplayZone(acceptedAt, { year: 'numeric', month: 'numeric', day: 'numeric' })} 评为「${ratingLabel[rating]}」`
  ));
  return `共通过并评分 ${history.length} 次，最近：${recent.join('；')}`;
}
