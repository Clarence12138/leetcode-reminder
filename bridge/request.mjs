// 校验浏览器发来的请求。扩展只能选 provider 和填文本，不能指定命令或参数。
export const PROTOCOL_VERSION = 2;

// 各模型的等级不同，这里只管格式，取值由 CLI 自己校验。
const EFFORT = /^[a-z]{1,20}$/u;
// 不允许以 - 开头，避免被 CLI 当成参数。
const MODEL = /^[A-Za-z0-9][\w./:@[\]-]{0,99}$/u;
const SESSION = /^[A-Za-z0-9][\w-]{0,127}$/u;
const MAX_TEXT = 400_000;

export function parseRequest(raw, providers) {
  if (typeof raw !== 'object' || raw === null) throw new Error('请求不是对象');
  if (raw.version !== PROTOCOL_VERSION) throw new Error(`协议版本不一致：桥接程序是 ${PROTOCOL_VERSION}，扩展是 ${String(raw.version)}`);
  if (raw.type === 'probe') return { type: 'probe' };
  if (raw.type !== 'ask' && raw.type !== 'models') throw new Error(`未知请求：${String(raw.type)}`);
  if (typeof raw.provider !== 'string' || !Object.hasOwn(providers, raw.provider)) throw new Error('未知的 agent');
  if (raw.type === 'models') return { type: 'models', provider: raw.provider };
  return {
    type: 'ask',
    provider: raw.provider,
    system: text(raw.system, 'system'),
    prompt: text(raw.prompt, 'prompt'),
    effort: optional(raw.effort, EFFORT, '推理等级'),
    model: optional(raw.model, MODEL, '模型名'),
    sessionId: optional(raw.sessionId, SESSION, '会话 ID'),
  };
}

function text(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} 不能为空`);
  if (value.length > MAX_TEXT) throw new Error(`${name} 过长`);
  return value;
}

function optional(value, pattern, name) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error(`${name}格式不正确`);
  return value;
}
