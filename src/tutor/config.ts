import { EFFORT_PATTERN, MODEL_PATTERN, PROVIDER_IDS, type ProviderId } from './protocol';
import { createStoredValue } from './stored-value';

export const TUTOR_STORAGE_KEY = 'tutor';

/** 某个 agent 选用的模型；空字符串表示用默认值。 */
export interface ModelChoice {
  readonly model: string;
  /** 模型的显示名，随选择一起存，题目页不用再读一次清单。 */
  readonly label: string;
  readonly effort: string;
}

/** AI 答疑的本机设置；与复习设置分开存，不进备份。 */
export interface TutorConfig {
  readonly enabled: boolean;
  readonly provider: ProviderId;
  readonly choices: Readonly<Record<ProviderId, ModelChoice>>;
}

export const DEFAULT_CHOICE: ModelChoice = { model: '', label: '', effort: '' };
export const DEFAULT_TUTOR_CONFIG: TutorConfig = {
  enabled: false,
  provider: 'claude',
  choices: { claude: DEFAULT_CHOICE, agy: DEFAULT_CHOICE, codex: DEFAULT_CHOICE, pi: DEFAULT_CHOICE },
};

const MAX_LABEL = 100;

export function normalizeTutorConfig(value: unknown): TutorConfig {
  const raw = toRecord(value);
  const choices = toRecord(raw.choices);
  return {
    enabled: raw.enabled === true,
    provider: PROVIDER_IDS.find((id) => id === raw.provider) ?? DEFAULT_TUTOR_CONFIG.provider,
    choices: Object.fromEntries(PROVIDER_IDS.map((id) => [id, normalizeChoice(choices[id])])) as Record<ProviderId, ModelChoice>,
  };
}

function normalizeChoice(value: unknown): ModelChoice {
  const raw = toRecord(value);
  const model = matching(raw.model, MODEL_PATTERN);
  return {
    model,
    label: model && typeof raw.label === 'string' ? raw.label.slice(0, MAX_LABEL) : '',
    effort: matching(raw.effort, EFFORT_PATTERN),
  };
}

function matching(value: unknown, pattern: RegExp): string {
  return typeof value === 'string' && pattern.test(value) ? value : '';
}

function toRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

const stored = createStoredValue(TUTOR_STORAGE_KEY, normalizeTutorConfig);
export const readTutorConfig = stored.read;
export const subscribeTutorConfig = stored.subscribe;

export async function updateTutorConfig(patch: Partial<TutorConfig>): Promise<TutorConfig> {
  const next = { ...await stored.read(), ...patch };
  await stored.write(next);
  return next;
}

/** 下拉框里的补充说明，如 "Sonnet 5.6 · medium"。 */
export function describeChoice({ effort, label, model }: ModelChoice): string {
  return [model ? label || model : '默认模型', effort].filter(Boolean).join(' · ');
}
