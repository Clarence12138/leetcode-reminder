import { useEffect, useRef, useState } from 'react';
import { Select, type SelectOption } from '../../../../src/ui/components';
import { SearchableSelect } from '../../../../src/ui/searchable-select';
import { DEFAULT_CHOICE, type ModelChoice } from '../../../../src/tutor/config';
import { describeTutorError } from '../../../../src/tutor/errors';
import { openHost } from '../../../../src/tutor/host-client';
import { PROVIDER_LABEL, type ModelCatalog, type ProviderId, type TutorModel } from '../../../../src/tutor/protocol';
import { SettingRow } from './parts';

/** 模型多到一屏放不下时换成带搜索的下拉框。 */
const SEARCH_THRESHOLD = 10;
/** 等级按 CLI 的原始名称显示，常见的附上中文。 */
const EFFORT_HINT: Readonly<Record<string, string>> = {
  none: '不思考', off: '不思考', minimal: '极少', low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高',
};

interface Props {
  readonly choice: ModelChoice;
  readonly onChange: (choice: ModelChoice) => void;
  readonly provider: ProviderId;
}

/** 模型和推理等级：选项都由对应的 CLI 报出，等级随模型变化。 */
export function TutorModelSettings({ choice, onChange, provider }: Props): React.ReactElement {
  const { catalog, error } = useCatalog(provider);
  const name = PROVIDER_LABEL[provider];
  const models = toModelOptions(catalog, choice);
  useLabelSync(findModel(catalog, choice.model)?.label, choice, onChange);
  const pickModel = (id: string): void => {
    const model = catalog?.models.find((item) => item.id === id);
    // 等级不通用，换模型后回到新模型的默认等级。
    onChange(model ? { model: id, label: model.label, effort: model.defaultEffort ?? '' } : DEFAULT_CHOICE);
  };
  const common = { ariaLabel: `${name} 的模型`, disabled: !catalog, onChange: pickModel, options: models, value: choice.model, align: 'right' as const };
  return (
    <>
      <SettingRow description={error ?? (catalog ? `选项来自本机的 ${name}` : `正在读取 ${name} 的模型…`)} label="模型">
        {models.length > SEARCH_THRESHOLD ? <SearchableSelect {...common} searchPlaceholder="搜索模型" /> : <Select {...common} />}
      </SettingRow>
      <EffortSetting catalog={catalog} choice={choice} onChange={(effort) => onChange({ ...choice, effort })} />
    </>
  );
}

/** 题目页显示的是保存下来的名称，CLI 改了叫法就跟着更新；同一名称只存一次，保存失败也不反复重试。 */
function useLabelSync(label: string | undefined, choice: ModelChoice, onChange: Props['onChange']): void {
  const synced = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!label || label === choice.label || label === synced.current) return;
    synced.current = label;
    onChange({ ...choice, label });
  }, [choice, label, onChange]);
}

function EffortSetting({ catalog, choice, onChange }: {
  readonly catalog: ModelCatalog | null;
  readonly choice: ModelChoice;
  readonly onChange: (effort: string) => void;
}): React.ReactElement {
  const model = findModel(catalog, choice.model || (catalog?.defaultModel ?? ''));
  const options = toEffortOptions(model, choice);
  return (
    <SettingRow description="等级由所选模型决定。越高回答越慢，消耗的额度也越多。" label="推理等级">
      <Select align="right" ariaLabel="推理等级" disabled={options.length < 2} onChange={onChange} options={options} value={choice.effort} />
    </SettingRow>
  );
}

function findModel(catalog: ModelCatalog | null, id: string): TutorModel | undefined {
  return catalog?.models.find((item) => item.id === id);
}

function toModelOptions(catalog: ModelCatalog | null, choice: ModelChoice): SelectOption[] {
  const fallback = catalog?.defaultModel ? findModel(catalog, catalog.defaultModel)?.label ?? catalog.defaultModel : undefined;
  const options: SelectOption[] = [
    { value: '', label: '默认', hint: fallback },
    ...(catalog?.models ?? []).map(({ hint, id, label }) => ({ value: id, label, hint })),
  ];
  // 清单还没读到，或保存的模型已经下线，也要如实显示当前的选择。
  if (options.some(({ value }) => value === choice.model)) return options;
  return [...options, { value: choice.model, label: choice.label || choice.model, hint: catalog ? '已不可用' : undefined }];
}

function toEffortOptions(model: TutorModel | undefined, { effort, model: chosen }: ModelChoice): SelectOption[] {
  const levels = model?.efforts ?? [];
  const options = levels.map((level): SelectOption => ({ value: level, label: level, hint: EFFORT_HINT[level] }));
  // 模型自带默认等级时直接选中它；否则（以及用默认模型时）可以不指定。
  const optional = !chosen || !model?.defaultEffort;
  if (optional) options.unshift({ value: '', label: model && levels.length === 0 ? '不支持调整' : '默认' });
  if (!options.some(({ value }) => value === effort)) options.push({ value: effort, label: effort || '默认' });
  return options;
}

type CatalogState = { readonly provider: ProviderId; readonly catalog: ModelCatalog | null; readonly error: string | null };

function useCatalog(provider: ProviderId): Pick<CatalogState, 'catalog' | 'error'> {
  const [state, setState] = useState<CatalogState | null>(null);
  useEffect(() => openHost({ type: 'models', provider }, (event) => {
    if (event.type === 'models') setState({ provider, catalog: event, error: null });
    if (event.type === 'error') setState({ provider, catalog: null, error: describeTutorError(event.code, event.message) });
  }), [provider]);
  // 切换 agent 后，旧清单不能套在新 agent 上。
  return state?.provider === provider ? state : { catalog: null, error: null };
}
