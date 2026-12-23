import { z } from 'zod';

/** 桥接程序在浏览器里登记的名字，与 bridge/install.mjs 一致。 */
export const HOST_NAME = 'com.xiaoshuaji.bridge';
/** 与 bridge/request.mjs 的 PROTOCOL_VERSION 一致。 */
export const PROTOCOL_VERSION = 2;
export const TUTOR_PORT_NAME = 'xiaoshuaji-tutor';

export const PROVIDER_IDS = ['claude', 'agy', 'codex', 'pi'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
export const PROVIDER_LABEL: Readonly<Record<ProviderId, string>> = {
  claude: 'Claude Code',
  agy: 'Antigravity',
  codex: 'Codex',
  pi: 'pi',
};

/** 模型名和推理等级的格式，与 bridge/request.mjs 一致；具体取值由各 CLI 报出。 */
export const MODEL_PATTERN = /^[A-Za-z0-9][\w./:@[\]-]{0,99}$/u;
export const EFFORT_PATTERN = /^[a-z]{1,20}$/u;

const askRequestSchema = z
  .object({
    type: z.literal('ask'),
    provider: z.enum(PROVIDER_IDS),
    /** 为 null 时用 CLI 或模型自己的默认值。 */
    effort: z.string().nullable(),
    model: z.string().nullable(),
    sessionId: z.string().nullable(),
    system: z.string().min(1),
    prompt: z.string().min(1),
  })
  .strict();

export type AskRequest = z.output<typeof askRequestSchema>;
export type HostRequest =
  | AskRequest
  | { readonly type: 'probe' }
  | { readonly type: 'models'; readonly provider: ProviderId };

const modelSchema = z.object({
  id: z.string(),
  label: z.string(),
  hint: z.string().optional(),
  /** 这个模型支持的推理等级，用 CLI 的原始名称；空数组表示不能调。 */
  efforts: z.array(z.string()),
  defaultEffort: z.string().nullable(),
});
export type TutorModel = z.output<typeof modelSchema>;

const hostEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('session'), sessionId: z.string() }),
  z.object({ type: z.literal('status'), text: z.string() }),
  z.object({ type: z.literal('delta'), text: z.string() }),
  z.object({ type: z.literal('done') }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
  z.object({
    type: z.literal('probe'),
    version: z.number(),
    providers: z.array(z.object({ id: z.string(), available: z.boolean() })),
  }),
  z.object({ type: z.literal('models'), defaultModel: z.string().nullable(), models: z.array(modelSchema) }),
]);

export type ModelCatalog = Pick<Extract<z.output<typeof hostEventSchema>, { type: 'models' }>, 'defaultModel' | 'models'>;
export type HostEvent = z.output<typeof hostEventSchema>;
export type HostEventListener = (event: HostEvent) => void;

export function parseAskRequest(value: unknown): AskRequest | null {
  const parsed = askRequestSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseHostEvent(value: unknown): HostEvent | null {
  const parsed = hostEventSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const FINAL_EVENTS: ReadonlySet<HostEvent['type']> = new Set(['done', 'error', 'probe', 'models']);

/** 收到后这次连接就结束了。 */
export function isFinalEvent(event: HostEvent): boolean {
  return FINAL_EVENTS.has(event.type);
}
