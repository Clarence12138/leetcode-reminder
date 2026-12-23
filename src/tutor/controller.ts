import type { TutorConfig } from './config';
import { describeTutorError } from './errors';
import { buildPrompt, knownFrom, SYSTEM_PROMPT, type KnownContext, type TranscriptEntry, type TutorContext } from './prompt';
import type { AskRequest, HostEvent, HostEventListener, ProviderId } from './protocol';

export interface TutorMessage {
  readonly id: number;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly state: 'streaming' | 'done' | 'stopped' | 'failed';
  readonly error?: string;
}

export interface TutorSnapshot {
  readonly slug: string | null;
  readonly open: boolean;
  readonly messages: readonly TutorMessage[];
  readonly busy: boolean;
  /** 还没有正文时显示的进度。 */
  readonly status: string | null;
}

export interface TutorDeps {
  readonly loadContext: (slug: string, submissionId: string | null, signal: AbortSignal) => Promise<TutorContext>;
  readonly ask: (request: AskRequest, onEvent: HostEventListener) => () => void;
  readonly getConfig: () => TutorConfig;
}

/** CLI 里可续聊的会话。停止、出错或换 agent 后作废，下次提问改为附上文字记录。 */
interface Session {
  readonly provider: ProviderId;
  readonly id: string;
  readonly known: KnownContext;
}

interface Conversation {
  messages: readonly TutorMessage[];
  session: Session | null;
  submissionId: string | null;
}

interface Run {
  readonly conversation: Conversation;
  readonly question: string;
  readonly provider: ProviderId;
  readonly abort: AbortController;
  known: KnownContext | null;
  sessionId: string | null;
  cancel: () => void;
}

/** 题目页的答疑状态。对话按题目分开，只放在内存里，刷新页面即清空。 */
export class TutorController {
  private readonly conversations = new Map<string, Conversation>();
  private readonly listeners = new Set<() => void>();
  private slug: string | null = null;
  private open = false;
  private status: string | null = null;
  private run: Run | null = null;
  private nextId = 1;
  private snapshot: TutorSnapshot = { slug: null, open: false, messages: [], busy: false, status: null };

  constructor(private readonly deps: TutorDeps) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): TutorSnapshot => this.snapshot;

  updateRoute(route: { readonly slug: string | null; readonly submissionId: string | null }): void {
    if (route.slug !== this.slug) {
      this.stop();
      this.slug = route.slug;
    }
    const conversation = this.current();
    if (conversation && route.submissionId) conversation.submissionId = route.submissionId;
    this.publish();
  }

  setOpen(open: boolean): void {
    this.open = open;
    this.publish();
  }

  /** 清空当前题的对话，重新开始。 */
  reset(): void {
    this.stop();
    const conversation = this.current();
    if (conversation) {
      conversation.messages = [];
      conversation.session = null;
    }
    this.publish();
  }

  /** label 是对话里显示的文字（快捷按钮用短标题），question 是真正发出去的问题。 */
  async ask(question: string, label = question): Promise<void> {
    const conversation = this.current();
    if (this.run || !this.slug || !conversation || !question.trim()) return;
    const history = toTranscript(conversation.messages);
    const run: Run = {
      conversation,
      question,
      provider: this.deps.getConfig().provider,
      abort: new AbortController(),
      known: null,
      sessionId: null,
      cancel: () => undefined,
    };
    this.run = run;
    this.append(conversation, { role: 'user', text: label, state: 'done' });
    this.append(conversation, { role: 'assistant', text: '', state: 'streaming' });
    this.setStatus('正在读取题目和代码…');
    try {
      const context = await this.deps.loadContext(this.slug, conversation.submissionId, run.abort.signal);
      if (this.run !== run) return;
      this.send(run, context, history);
    } catch (error) {
      if (this.run === run) this.fail(run, error instanceof Error ? error.message : String(error));
    }
  }

  /** 停止回答，保留已经收到的内容。 */
  stop(): void {
    const { run } = this;
    if (!run) return;
    run.abort.abort();
    run.cancel();
    this.finish(run, { state: 'stopped' }, null);
  }

  private send(run: Run, context: TutorContext, history: readonly TranscriptEntry[]): void {
    const choice = this.deps.getConfig().choices[run.provider];
    const { session } = run.conversation;
    const resumed = session?.provider === run.provider ? session : null;
    run.known = knownFrom(context);
    this.setStatus('等待回答…');
    run.cancel = this.deps.ask({
      type: 'ask',
      provider: run.provider,
      effort: choice.effort || null,
      model: choice.model || null,
      sessionId: resumed?.id ?? null,
      system: SYSTEM_PROMPT,
      prompt: buildPrompt({
        context,
        question: run.question,
        known: resumed?.known ?? null,
        transcript: resumed ? [] : history,
      }),
    }, (event) => { if (this.run === run) this.handle(run, event); });
  }

  private handle(run: Run, event: HostEvent): void {
    switch (event.type) {
      case 'session':
        run.sessionId = event.sessionId;
        break;
      case 'status':
        this.setStatus(event.text);
        break;
      case 'delta':
        this.patchLast(run.conversation, (message) => ({ ...message, text: message.text + event.text }));
        this.publish();
        break;
      case 'error':
        this.fail(run, describeTutorError(event.code, event.message));
        break;
      case 'done':
        this.complete(run);
        break;
      case 'probe':
      case 'models':
        break;
    }
  }

  private complete(run: Run): void {
    if (!run.conversation.messages.at(-1)?.text.trim()) {
      this.fail(run, 'agent 结束了，但没有返回内容。');
      return;
    }
    const { known, provider, sessionId } = run;
    this.finish(run, { state: 'done' }, sessionId && known ? { provider, id: sessionId, known } : null);
  }

  private fail(run: Run, error: string): void {
    this.finish(run, { state: 'failed', error }, null);
  }

  private finish(run: Run, patch: Partial<TutorMessage>, session: Session | null): void {
    this.run = null;
    this.status = null;
    run.conversation.session = session;
    this.patchLast(run.conversation, (message) => ({ ...message, ...patch }));
    this.publish();
  }

  private current(): Conversation | null {
    if (!this.slug) return null;
    const existing = this.conversations.get(this.slug);
    if (existing) return existing;
    const created: Conversation = { messages: [], session: null, submissionId: null };
    this.conversations.set(this.slug, created);
    return created;
  }

  private append(conversation: Conversation, message: Omit<TutorMessage, 'id'>): void {
    conversation.messages = [...conversation.messages, { ...message, id: this.nextId }];
    this.nextId += 1;
  }

  private patchLast(conversation: Conversation, update: (message: TutorMessage) => TutorMessage): void {
    conversation.messages = conversation.messages.map((message, index, all) => (
      index === all.length - 1 ? update(message) : message
    ));
  }

  private setStatus(status: string): void {
    this.status = status;
    this.publish();
  }

  private publish(): void {
    this.snapshot = {
      slug: this.slug,
      open: this.open,
      messages: this.current()?.messages ?? [],
      busy: this.run !== null,
      status: this.status,
    };
    for (const listener of this.listeners) listener();
  }
}

function toTranscript(messages: readonly TutorMessage[]): TranscriptEntry[] {
  return messages.filter(({ text }) => text.trim()).map(({ role, text }) => ({ role, text }));
}
