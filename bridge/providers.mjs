// 各家 CLI 的启动参数和输出解析。只启动官方程序，不读取任何登录凭证。
// 每个 provider：
//   launch(request)        → { args, input }，input 写进 stdin 后关闭；为 undefined 时 stdin 保持打开
//   catalog                → 怎样读取模型清单，见 catalog.mjs
//   createParser(request, ctx) → 处理每行 JSON；ctx.emit 发事件，ctx.send 往 stdin 写一行 JSON
import { agyCatalog, claudeCatalog, codexCatalog, piCatalog } from './catalog.mjs';
import { createCodexParser, codexArgs } from './codex.mjs';

const THINKING = '正在思考…';

const claude = {
  label: 'Claude Code',
  bin: 'claude',
  catalog: claudeCatalog,
  launch: ({ effort, model, prompt, sessionId, system }) => ({
    args: [
      '-p',
      '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      // 不给工具，不加载用户的 hooks、MCP 和项目设置：只做纯问答。
      '--tools', '', '--strict-mcp-config', '--setting-sources', '',
      '--system-prompt', system,
      // 不读用户设置时 CLI 的默认模型可能需要额外付费额度，所以总是显式指定。
      '--model', model ?? 'sonnet',
      ...(effort ? ['--effort', effort] : []),
      ...(sessionId ? ['--resume', sessionId] : []),
    ],
    input: prompt,
  }),
  createParser: (_request, { emit }) => (event) => {
    if (event.type === 'system' && event.subtype === 'init') emit({ type: 'session', sessionId: event.session_id });
    if (event.type === 'stream_event') parseClaudeStream(event.event, emit);
    if (event.type !== 'result') return;
    if (event.is_error) emit({ type: 'error', code: 'CLI_FAILED', message: String(event.result ?? event.errors?.join('\n') ?? '') });
    else emit({ type: 'done' });
  },
};

function parseClaudeStream(event, emit) {
  if (event?.type === 'content_block_start' && event.content_block?.type === 'thinking') {
    emit({ type: 'status', text: THINKING });
  }
  if (event?.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
    emit({ type: 'delta', text: event.delta.text });
  }
}

const agy = {
  label: 'Antigravity',
  bin: 'agy',
  catalog: agyCatalog,
  launch: ({ effort, model, prompt, sessionId, system }) => ({
    args: [
      // agy 没有系统提示词参数，首轮把它拼在最前面；-p= 的写法避免把后面的参数当成提问。
      `-p=${sessionId ? prompt : `${system}\n\n${prompt}`}`,
      '--output-format', 'stream-json', '--sandbox', '--disable-slash-commands',
      // 等级是模型名的后缀（gemini-4-neon-high），不走 --effort。
      ...(model ? ['--model', effort ? `${model}-${effort}` : model] : []),
      ...(sessionId ? ['--conversation', sessionId] : []),
    ],
    input: '',
  }),
  createParser: (_request, { emit }) => (event) => {
    if (event.event === 'init') emit({ type: 'session', sessionId: event.conversation_id });
    if (event.event === 'step_update') parseAgyStep(event.step_update, emit);
    if (event.event !== 'result') return;
    const { result } = event;
    if (result?.status === 'SUCCESS') emit({ type: 'done' });
    else emit({ type: 'error', code: 'CLI_FAILED', message: String(result?.error ?? result?.status ?? '') });
  },
};

function parseAgyStep(step, emit) {
  if (step?.step_type === 'agent_response' && step.text_delta) emit({ type: 'delta', text: step.text_delta });
  if (step?.step_type === 'tool' && step.state === 'ACTIVE') {
    emit({ type: 'status', text: `正在使用工具：${step.tool_name ?? '未知'}` });
  }
}

const codex = {
  label: 'Codex',
  bin: 'codex',
  catalog: codexCatalog,
  launch: () => ({ args: codexArgs(), input: undefined }),
  createParser: createCodexParser,
};

const pi = {
  label: 'pi',
  bin: 'pi',
  catalog: piCatalog,
  launch: ({ effort, model, newSessionId, prompt, sessionId, system }) => ({
    args: [
      '-p', '--mode', 'json',
      '--no-tools', '--no-extensions', '--no-mcp', '--no-skills', '--no-context-files', '--no-prompt-templates',
      '--system-prompt', system,
      ...(effort ? ['--thinking', effort] : []),
      ...(model ? ['--model', model] : []),
      '--session-id', sessionId ?? newSessionId,
    ],
    input: prompt,
  }),
  createParser: (_request, { emit }) => {
    let failure = null;
    return (event) => {
      if (event.type === 'session') emit({ type: 'session', sessionId: event.id });
      if (event.type === 'message_update') parsePiUpdate(event.assistantMessageEvent, emit);
      if (event.type === 'message_end' && event.message?.role === 'assistant') {
        failure = event.message.stopReason === 'error' ? String(event.message.errorMessage ?? '模型返回错误') : null;
      }
      // pi 会自动重试，等整轮彻底结束后再下结论。
      if (event.type !== 'agent_settled') return;
      if (failure === null) emit({ type: 'done' });
      else emit({ type: 'error', code: 'CLI_FAILED', message: failure });
    };
  },
};

function parsePiUpdate(update, emit) {
  if (update?.type === 'thinking_start') emit({ type: 'status', text: THINKING });
  if (update?.type === 'text_delta') emit({ type: 'delta', text: update.delta });
}

export const PROVIDERS = Object.freeze({ claude, agy, codex, pi });
