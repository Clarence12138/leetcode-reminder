import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from '../ui/Icon';
import { PopContainerContext } from '../ui/pop-container';
import { Select } from '../ui/select';
import { DEFAULT_TUTOR_CONFIG, describeChoice, readTutorConfig, subscribeTutorConfig, updateTutorConfig, type TutorConfig } from './config';
import type { TutorController, TutorMessage, TutorSnapshot } from './controller';
import { Markdown } from './markdown';
import { PanelFrame } from './PanelFrame';
import { QUICK_ACTIONS } from './prompt';
import { PROVIDER_IDS, PROVIDER_LABEL, type ProviderId } from './protocol';
import { useSmoothText } from './smooth-text';
import { TutorLauncher } from './TutorLauncher';
import { useTutorLayout } from './use-layout';

interface Props {
  readonly controller: TutorController;
}

/** 题目页的答疑入口和面板；没在设置里开启时什么都不显示。 */
export function TutorDock({ controller }: Props): React.ReactElement | null {
  const config = useTutorConfig();
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const { layout, preview, save } = useTutorLayout();
  if (!config.enabled || !snapshot.slug) return null;
  return (
    <div className="xsj-tutor-layer" ref={setLayer}>
      <PopContainerContext value={layer}>
        {snapshot.open ? (
          <PanelFrame header={<PanelHeader config={config} controller={controller} snapshot={snapshot} />} layout={layout} onPreview={preview} onSave={save}>
            <PanelBody config={config} controller={controller} snapshot={snapshot} />
          </PanelFrame>
        ) : (
          // 换了位置后，面板重新按入口所在的一侧摆放。
          <TutorLauncher onMove={(launcher) => save({ launcher, panel: null })} onOpen={() => controller.setOpen(true)} spot={layout.launcher} />
        )}
      </PopContainerContext>
    </div>
  );
}

function useTutorConfig(): TutorConfig {
  const [config, setConfig] = useState(DEFAULT_TUTOR_CONFIG);
  useEffect(() => {
    let active = true;
    const stop = subscribeTutorConfig(setConfig);
    readTutorConfig().then((value) => { if (active) setConfig(value); }, () => undefined);
    return () => { active = false; stop(); };
  }, []);
  return config;
}

type PanelProps = Props & { readonly config: TutorConfig; readonly snapshot: TutorSnapshot };

function PanelHeader({ config, controller, snapshot }: PanelProps): React.ReactElement {
  return (
    <>
      <Icon name="sparkle" size={16} />
      <strong title="拖动可移动，双击恢复默认大小">AI 答疑</strong>
      <Select
        align="right"
        ariaLabel="选择 agent"
        className="xsj-tutor-agent"
        disabled={snapshot.busy}
        onChange={(provider) => void updateTutorConfig({ provider })}
        options={PROVIDER_IDS.map((id) => ({ value: id, label: PROVIDER_LABEL[id], hint: describeChoice(config.choices[id]) }))}
        size="sm"
        value={config.provider}
      />
      <button aria-label="清空对话" className="xsj-iconbtn" disabled={snapshot.messages.length === 0} onClick={() => controller.reset()} title="清空对话" type="button">
        <Icon name="trash" size={15} />
      </button>
      <button aria-label="收起 AI 答疑" className="xsj-iconbtn" onClick={() => controller.setOpen(false)} title="收起" type="button">
        <Icon name="close" size={16} />
      </button>
    </>
  );
}

function PanelBody({ config, controller, snapshot }: PanelProps): React.ReactElement {
  const { busy, messages, status } = snapshot;
  return (
    <>
      <MessageList busy={busy} messages={messages} provider={config.provider} status={status} />
      <div className="xsj-tutor-quick">
        {QUICK_ACTIONS.map((action) => (
          <button disabled={busy} key={action.id} onClick={() => void controller.ask(action.question, action.label)} type="button">{action.label}</button>
        ))}
      </div>
      <Composer busy={busy} onSend={(text) => void controller.ask(text)} onStop={() => controller.stop()} />
    </>
  );
}

const STICK_THRESHOLD = 40;

function MessageList({ busy, messages, provider, status }: {
  readonly busy: boolean;
  readonly messages: readonly TutorMessage[];
  readonly provider: ProviderId;
  readonly status: string | null;
}): React.ReactElement {
  const { follow, onScroll, ref } = useStickToBottom(messages.length);
  return (
    // 吐字时每帧都在变，等说完再让读屏软件朗读。
    <div aria-busy={busy} aria-live="polite" className="xsj-tutor-list" onScroll={onScroll} ref={ref}>
      {messages.length === 0 && (
        <p className="xsj-tutor-empty">
          提问时会把题面、编辑器里的代码、最近一次提交结果和复习记录，交给本机的 {PROVIDER_LABEL[provider]}。
        </p>
      )}
      {messages.map((message) => (
        <MessageView key={message.id} message={message} onGrow={follow} status={message.state === 'streaming' ? status : null} />
      ))}
    </div>
  );
}

/** 内容变长时跟到底部；用户往上翻看时不抢滚动条，发出新问题时回到底部。 */
function useStickToBottom(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastTop = useRef(0);
  const follow = useCallback((): void => {
    const list = ref.current;
    if (!list || !stick.current) return;
    list.scrollTop = list.scrollHeight;
    lastTop.current = list.scrollTop;
  }, []);
  useLayoutEffect(() => {
    stick.current = true;
    follow();
  }, [count, follow]);
  const onScroll = (): void => {
    const list = ref.current;
    if (!list) return;
    const distance = list.scrollHeight - list.scrollTop - list.clientHeight;
    // 吐字时每帧都会贴底，所以只要往上滚一点就得松开，不能等滚出一段距离。
    if (list.scrollTop < lastTop.current && distance > 1) stick.current = false;
    else if (distance < STICK_THRESHOLD) stick.current = true;
    lastTop.current = list.scrollTop;
  };
  return { follow, onScroll, ref };
}

interface MessageProps {
  readonly message: TutorMessage;
  readonly onGrow: () => void;
  readonly status: string | null;
}

const MessageView = memo(function MessageView({ message, onGrow, status }: MessageProps): React.ReactElement {
  if (message.role === 'user') return <div className="xsj-tutor-user">{message.text}</div>;
  return <Reply message={message} onGrow={onGrow} status={status} />;
});

function Reply({ message, onGrow, status }: MessageProps): React.ReactElement {
  const { error, state, text } = message;
  // 停止或出错时立即显示已收到的全部内容；正常结束则把剩下的匀速放完。
  const visible = useSmoothText(text, state === 'stopped' || state === 'failed');
  const streaming = state === 'streaming' || visible.length < text.length;
  useLayoutEffect(onGrow, [onGrow, state, status, visible]);
  return (
    <div className="xsj-tutor-reply">
      <Markdown streaming={streaming} text={visible} />
      {streaming && !visible && (
        <p className="xsj-tutor-status"><span aria-hidden="true" className="xsj-spinner" />{status}</p>
      )}
      {state === 'stopped' && <p className="xsj-tutor-status">已停止</p>}
      {state === 'failed' && <p className="xsj-tutor-error" role="alert">{error}</p>}
    </div>
  );
}

function Composer({ busy, onSend, onStop }: {
  readonly busy: boolean;
  readonly onSend: (text: string) => void;
  readonly onStop: () => void;
}): React.ReactElement {
  const [text, setText] = useState('');
  const send = (): void => {
    if (busy || !text.trim()) return;
    onSend(text.trim());
    setText('');
  };
  return (
    <form className="xsj-tutor-form" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <textarea
        aria-label="向 AI 提问"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          // 输入法选词时的回车不能当作发送；Shift + 回车留给换行。
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          send();
        }}
        placeholder="问点什么，回车发送，Shift + 回车换行"
        rows={2}
        value={text}
      />
      {busy
        ? <button className="xsj-btn xsj-btn--ghost" onClick={onStop} type="button">停止</button>
        : <button className="xsj-btn xsj-btn--primary" disabled={!text.trim()} type="submit">发送</button>}
    </form>
  );
}
