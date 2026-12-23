/** 把力扣题面 HTML 转成纯文本，保留代码块、列表和上下标的含义。 */
export function problemHtmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return renderChildren(doc.body, false)
    .replace(/\u00a0/gu, ' ')
    .replace(/[ \t]+\n/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

const BLOCKS = new Set(['P', 'DIV', 'UL', 'OL', 'TABLE', 'TR', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE']);
const CONTAINERS = new Set(['BODY', 'DIV', 'UL', 'OL', 'TABLE', 'THEAD', 'TBODY', 'TR']);
const TRIMMED = new Set(['PRE', 'LI']);
const VOID_TEXT: Readonly<Record<string, string>> = { BR: '\n', IMG: '（此处有图片，无法显示）' };
const WRAPPERS: Readonly<Record<string, readonly [string, string]>> = {
  SUP: ['^', ''],
  SUB: ['_', ''],
  LI: ['- ', '\n'],
  PRE: ['\n```\n', '\n```\n'],
  TD: ['', ' | '],
  TH: ['', ' | '],
};

function renderChildren(parent: Node, inPre: boolean): string {
  return Array.from(parent.childNodes, (node) => renderNode(node, inPre)).join('');
}

function renderNode(node: Node, inPre: boolean): string {
  if (node.nodeType === Node.TEXT_NODE) return isLayoutGap(node) ? '' : renderText(node.textContent ?? '', inPre);
  if (!(node instanceof Element)) return '';
  return VOID_TEXT[node.tagName] ?? renderElement(node, inPre);
}

/** 列表、表格等容器里标签之间的换行缩进，不是正文。 */
function isLayoutGap(node: Node): boolean {
  return CONTAINERS.has(node.parentNode?.nodeName ?? '') && !/[^ \t\r\n]/u.test(node.textContent ?? '');
}

function renderElement(node: Element, inPre: boolean): string {
  const { tagName } = node;
  const pre = inPre || tagName === 'PRE';
  const inner = renderChildren(node, pre);
  if (tagName === 'CODE' && !pre) return `\`${inner}\``;
  const wrapper = WRAPPERS[tagName];
  if (wrapper) return `${wrapper[0]}${TRIMMED.has(tagName) ? inner.trim() : inner}${wrapper[1]}`;
  return BLOCKS.has(tagName) ? `\n${inner}\n` : inner;
}

function renderText(text: string, inPre: boolean): string {
  return inPre ? text : text.replace(/\s+/gu, (space) => (space.includes('\u00a0') ? '\u00a0' : ' '));
}
