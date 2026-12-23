// 各家 CLI 自己报出的模型清单和推理等级，统一成：
//   { defaultModel: string | null, models: [{ id, label, hint?, efforts: string[], defaultEffort: string | null }] }
// 每个 catalog 二选一：
//   json：args + messages（逐行写进 stdin），read(message, state) 在信息齐全时返回结果
//   text：args，parse(stdout) 返回结果
import { DISABLED_FEATURES } from './codex.mjs';

export const claudeCatalog = {
  args: [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence',
  ],
  messages: [{ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } }],
  read: (message) => {
    if (message.type !== 'control_response') return undefined;
    // 响应里还有账号信息，只取模型。
    const models = message.response.response.models.filter(({ value }) => value !== 'default').map((model) => ({
      id: model.value,
      label: claudeLabel(model),
      efforts: model.supportsEffort ? model.supportedEffortLevels ?? [] : [],
      defaultEffort: null,
    }));
    return { defaultModel: 'sonnet', models };
  },
};

/**
 * 带版本号的名称有两种给法，随启动环境而变：
 * displayName "Sonnet" + 描述 "Sonnet 5.6 · Most efficient…"，或 displayName "Sonnet 5.6" + 描述 "Most efficient…"。
 */
function claudeLabel({ description = '', displayName, value }) {
  const [name, ...rest] = description.split(' · ');
  return (rest.length > 0 && name) || displayName || value;
}

export const codexCatalog = {
  args: ['app-server', ...DISABLED_FEATURES.flatMap((name) => ['--disable', name])],
  messages: [
    { id: 1, method: 'initialize', params: { clientInfo: { name: 'xiaoshuaji-bridge', title: 'xiaoshuaji-bridge', version: '1' } } },
    { method: 'initialized' },
    { id: 2, method: 'model/list', params: { limit: 200 } },
    { id: 3, method: 'config/read', params: {} },
  ],
  read: (message, state) => {
    if (message.id === 2) {
      if (message.error) throw new Error(message.error.message);
      state.models = message.result.data.filter(({ hidden }) => !hidden).map((model) => ({
        id: model.model,
        label: model.displayName || model.model,
        efforts: model.supportedReasoningEfforts.map(({ reasoningEffort }) => reasoningEffort),
        defaultEffort: model.defaultReasoningEffort ?? null,
      }));
    }
    // 读不到配置只影响“默认模型”的显示。
    if (message.id === 3) state.config = message.result?.config ?? {};
    if (!state.models || !state.config) return undefined;
    return { defaultModel: state.config.model ?? null, models: state.models };
  },
};

const PI_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/** 与 pi 自己的规则一致：映射为 null 表示不支持；xhigh、max 要显式声明才有。 */
function piLevels({ reasoning, thinkingLevelMap = {} }) {
  if (!reasoning) return [];
  return PI_LEVELS.filter((level) => (
    thinkingLevelMap[level] !== null && (!['xhigh', 'max'].includes(level) || thinkingLevelMap[level] !== undefined)
  ));
}

const piModelId = ({ id, provider }) => `${provider}/${id}`;

export const piCatalog = {
  args: ['--mode', 'rpc', '--no-tools', '--no-extensions', '--no-mcp', '--no-skills', '--no-session'],
  messages: [{ id: 'models', type: 'get_available_models' }, { id: 'state', type: 'get_state' }],
  read: (message, state) => {
    if (message.type !== 'response') return undefined;
    if (message.id === 'models') {
      if (!message.success) throw new Error(String(message.error ?? '读取模型失败'));
      state.models = message.data.models.filter(({ type = 'chat' }) => type === 'chat').map((model) => ({
        id: piModelId(model),
        label: model.name || model.id,
        hint: model.provider,
        efforts: piLevels(model),
        defaultEffort: null,
      }));
    }
    if (message.id === 'state') state.current = message.data?.model ? piModelId(message.data.model) : '';
    if (!state.models || state.current === undefined) return undefined;
    return { defaultModel: state.current || null, models: state.models };
  },
};

const AGY_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
const AGY_ID = new RegExp(`^(.+)-(${AGY_LEVELS.join('|')})$`, 'u');

/** agy 把推理等级写在模型名里（gemini-4-neon-high），按前缀归并成一个模型的多个等级。 */
export const agyCatalog = {
  args: ['models'],
  parse: (stdout) => {
    const models = new Map();
    for (const line of stdout.split('\n')) {
      const [id, name] = line.trim().split('\t');
      if (!id || !name) continue;
      const [, base = id, effort] = AGY_ID.exec(id) ?? [];
      const model = models.get(base) ?? { id: base, label: effort ? name.replace(/\s*\([^)]*\)$/u, '') : name, efforts: [], defaultEffort: null };
      if (effort) model.efforts.push(effort);
      models.set(base, model);
    }
    if (models.size === 0) throw new Error(stdout.trim() || '没有读到模型清单');
    for (const model of models.values()) {
      model.efforts.sort((left, right) => AGY_LEVELS.indexOf(left) - AGY_LEVELS.indexOf(right));
      // 等级是模型名的一部分，不能省略。
      model.defaultEffort = model.efforts.includes('medium') ? 'medium' : model.efforts[0] ?? null;
    }
    return { defaultModel: null, models: [...models.values()] };
  },
};
