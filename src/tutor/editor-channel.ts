/**
 * 读取编辑器代码。Monaco 实例挂在页面自己的 window 上，内容脚本的隔离环境看不到，
 * 所以由一个 MAIN world 脚本应答，两边用 DOM 事件通信。事件同步派发，请求返回前就有结果。
 */
const REQUEST_EVENT = 'xiaoshuaji:editor-request';
const RESPONSE_EVENT = 'xiaoshuaji:editor-response';

export interface EditorSnapshot {
  readonly language: string;
  readonly code: string;
}

interface MonacoModel {
  getLanguageId(): string;
  getValue(): string;
}

interface MonacoEditor {
  getModel(): MonacoModel | null;
  getDomNode?(): HTMLElement | null;
  getRawOptions?(): { readonly readOnly?: boolean };
}

export interface MonacoLike {
  readonly editor?: {
    getEditors?(): readonly MonacoEditor[];
    getModels?(): readonly MonacoModel[];
  };
}

/** 隔离环境一侧：没有应答（编辑器还没加载）时返回 null。 */
export function requestEditorSnapshot(doc: Document = document): EditorSnapshot | null {
  let snapshot: EditorSnapshot | null = null;
  const onResponse = (event: Event): void => {
    snapshot = parseSnapshot((event as CustomEvent<unknown>).detail);
  };
  doc.addEventListener(RESPONSE_EVENT, onResponse, { once: true });
  doc.dispatchEvent(new CustomEvent(REQUEST_EVENT));
  doc.removeEventListener(RESPONSE_EVENT, onResponse);
  return snapshot;
}

/** 页面环境一侧。 */
export function answerEditorRequests(getMonaco: () => MonacoLike | undefined, doc: Document = document): void {
  doc.addEventListener(REQUEST_EVENT, () => {
    const model = pickModel(getMonaco());
    if (!model) return;
    const detail = JSON.stringify({ language: model.getLanguageId(), code: model.getValue() });
    doc.dispatchEvent(new CustomEvent(RESPONSE_EVENT, { detail }));
  });
}

/** 优先取可见、可编辑的代码编辑器；测试用例输入框是 plaintext，要排除。 */
function pickModel(monaco: MonacoLike | undefined): MonacoModel | null {
  const api = monaco?.editor;
  if (!api) return null;
  const editors = (api.getEditors?.() ?? []).filter((editor) => isCode(editor.getModel()));
  const visible = editors.filter(isVisible);
  const candidates = [visible.find(isEditable), ...visible, ...editors].map((editor) => editor?.getModel());
  return [...candidates, ...(api.getModels?.() ?? [])].find(isCode) ?? null;
}

function isVisible(editor: MonacoEditor): boolean {
  return (editor.getDomNode?.()?.getClientRects().length ?? 0) > 0;
}

function isEditable(editor: MonacoEditor): boolean {
  return editor.getRawOptions?.().readOnly !== true;
}

function isCode(model: MonacoModel | null | undefined): model is MonacoModel {
  return model !== null && model !== undefined && model.getLanguageId() !== 'plaintext';
}

function parseSnapshot(detail: unknown): EditorSnapshot | null {
  if (typeof detail !== 'string') return null;
  const value: unknown = JSON.parse(detail);
  if (typeof value !== 'object' || value === null) return null;
  const language: unknown = Reflect.get(value, 'language');
  const code: unknown = Reflect.get(value, 'code');
  return typeof language === 'string' && typeof code === 'string' ? { language, code } : null;
}
