import { useEffect, useState } from 'react';
import { Button, InlineNotice, Select, Switch } from '../../../../src/ui/components';
import { DEFAULT_TUTOR_CONFIG, readTutorConfig, updateTutorConfig, type TutorConfig } from '../../../../src/tutor/config';
import { describeTutorError } from '../../../../src/tutor/errors';
import { hasNativeMessagingApi, openHost } from '../../../../src/tutor/host-client';
import { PROVIDER_IDS, PROVIDER_LABEL } from '../../../../src/tutor/protocol';
import { ClaudeRiskNote } from './ClaudeRiskNote';
import { SettingRow, Section } from './parts';
import { useMarkSaved } from './saved';
import { TutorModelSettings } from './TutorModelSettings';
import { toErrorNotice, type Notice } from './use-saver';

const SECTION_ID = 'settings-tutor';
const RETURN_KEY = 'xsj-tutor-return';
const reloadPage = (): void => window.location.reload();

export function TutorSection({ reload = reloadPage }: { readonly reload?: () => void }): React.ReactElement {
  const { config, notice, save, setNotice } = useTutorSettings();
  useReturnToSection();
  const toggle = async (enabled: boolean): Promise<void> => {
    setNotice(null);
    try {
      // 权限请求必须是点击后的第一个异步调用，否则浏览器不认这次用户操作。
      if (enabled && !(await chrome.permissions.request({ permissions: ['nativeMessaging'] }))) {
        setNotice({ tone: 'error', text: '没有授予本机通信权限，AI 答疑无法使用。' });
        return;
      }
      await save({ enabled });
      // 授权前打开的页面拿不到新接口，刷新后才能连接；刷新完回到这个区块。
      if (enabled && !hasNativeMessagingApi()) {
        sessionStorage.setItem(RETURN_KEY, '1');
        reload();
      }
    } catch (cause) {
      setNotice(toErrorNotice(cause, '开启失败'));
    }
  };
  return (
    <Section
      description="在题目页直接向本机已登录的 AI 编程助手提问。扩展只负责启动官方命令行程序，不接触你的账号和凭证。"
      id={SECTION_ID}
      title="AI 答疑"
    >
      <SettingRow description="开启后，题目页右侧会出现「AI 答疑」入口。提问时，题面、你的代码、提交结果和复习记录会交给所选的 agent，并由它发给对应的模型服务。" label="启用 AI 答疑">
        <Switch checked={config.enabled} label="启用 AI 答疑" onChange={(next) => void toggle(next)} />
      </SettingRow>
      {config.enabled && <TutorOptions config={config} save={save} setNotice={setNotice} />}
      {notice && <InlineNotice tone={notice.tone}>{notice.text}</InlineNotice>}
    </Section>
  );
}

function useReturnToSection(): void {
  useEffect(() => {
    if (sessionStorage.getItem(RETURN_KEY) === null) return;
    sessionStorage.removeItem(RETURN_KEY);
    document.getElementById(SECTION_ID)?.scrollIntoView({ block: 'start' });
  }, []);
}

type Save = (patch: Partial<TutorConfig>) => Promise<void>;

function useTutorSettings() {
  const markSaved = useMarkSaved();
  const [config, setConfig] = useState(DEFAULT_TUTOR_CONFIG);
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    let active = true;
    readTutorConfig().then(
      (stored) => { if (active) setConfig(stored); },
      (cause: unknown) => { if (active) setNotice(toErrorNotice(cause, 'AI 答疑设置读取失败')); },
    );
    return () => { active = false; };
  }, []);
  const save: Save = async (patch) => {
    try {
      setConfig(await updateTutorConfig(patch));
      markSaved();
    } catch (cause) {
      setNotice(toErrorNotice(cause, 'AI 答疑设置保存失败'));
    }
  };
  return { config, notice, save, setNotice };
}

function TutorOptions({ config, save, setNotice }: {
  readonly config: TutorConfig;
  readonly save: Save;
  readonly setNotice: (notice: Notice | null) => void;
}): React.ReactElement {
  const { provider } = config;
  return (
    <>
      <SettingRow description="在题目页的面板里也能随时切换。" label="默认 agent">
        <Select ariaLabel="默认 agent" onChange={(next) => void save({ provider: next })} options={PROVIDER_IDS.map((id) => ({ value: id, label: PROVIDER_LABEL[id] }))} value={provider} />
      </SettingRow>
      {provider === 'claude' && <ClaudeRiskNote />}
      <TutorModelSettings
        choice={config.choices[provider]}
        key={provider}
        onChange={(choice) => void save({ choices: { ...config.choices, [provider]: choice } })}
        provider={provider}
      />
      <SettingRow
        description={<>首次使用，或升级小刷记、Node，新装 agent 之后，在小刷记仓库目录运行：<br /><code>node bridge/install.mjs --extension-id {chrome.runtime.id}</code></>}
        label="桥接程序"
      >
        <ProbeButton setNotice={setNotice} />
      </SettingRow>
    </>
  );
}

function ProbeButton({ setNotice }: { readonly setNotice: (notice: Notice | null) => void }): React.ReactElement {
  const [probing, setProbing] = useState(false);
  const probe = (): void => {
    setProbing(true);
    setNotice(null);
    openHost({ type: 'probe' }, (event) => {
      if (event.type === 'error') setNotice({ tone: 'error', text: describeTutorError(event.code, event.message) });
      if (event.type === 'probe') {
        const found = PROVIDER_IDS.filter((id) => event.providers.some((item) => item.id === id && item.available));
        setNotice(found.length > 0
          ? { tone: 'success', text: `连接正常，本机可用：${found.map((id) => PROVIDER_LABEL[id]).join('、')}` }
          : { tone: 'error', text: '桥接程序连接正常，但没有找到可用的 agent。' });
      }
      setProbing(false);
    });
  };
  return <Button loading={probing} onClick={probe} size="sm">测试连接</Button>;
}
