import { Fragment, memo, useState, type ReactNode } from 'react';

/**
 * 只覆盖答疑会用到的 Markdown：标题、列表、引用、代码块和行内样式。
 * 全程生成 React 节点，不拼 HTML，模型输出里的标签只会按文字显示。
 * 吐字时每帧渲染一次，所以各段都用 memo，只重画正在变的最后一段。
 */
export function Markdown({ streaming = false, text }: { readonly streaming?: boolean; readonly text: string }): React.ReactElement {
  const blocks = streaming ? closeLastBlock(parseBlocks(text.replace(LONE_MARKER, ''))) : parseBlocks(text);
  return <>{blocks.map((block, index) => <BlockView block={block} key={index} />)}</>;
}

export type Block =
  | { readonly kind: 'code'; readonly language: string; readonly code: string }
  | { readonly kind: 'heading' | 'paragraph' | 'quote'; readonly text: string }
  | { readonly kind: 'list'; readonly items: readonly ListItem[] }
  | { readonly kind: 'rule' };

interface TextBlock {
  readonly kind: 'quote' | 'paragraph';
  readonly text: string;
}

interface ListItem {
  readonly marker: string;
  readonly depth: number;
  readonly text: string;
}

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/u;
const HEADING = /^#{1,6}\s+(.*)$/u;
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/u;
const QUOTE = /^>\s?(.*)$/u;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/u;
const INDENT_PER_LEVEL = 2;
/** 最后一行只有标记、还没有内容：先不显示，否则会闪一下再变成标题、列表或代码块。 */
const LONE_MARKER = /(?<=^|\n)[ \t]*(?:#{1,6}|[-*_]{1,2}|[+>]|\d{1,3}[.)]?|`{1,2}|~{1,2})[ \t]*$/u;

export function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/gu, '\n').split('\n');
  const blocks: Block[] = [];
  let index = 0;
  while (index < lines.length) {
    const fence = FENCE.exec(lines[index] ?? '');
    if (fence) {
      const end = findFenceEnd(lines, index + 1, fence[1] ?? '```');
      blocks.push({ kind: 'code', language: fence[2] ?? '', code: dedent(lines.slice(index + 1, end)) });
      index = end + 1;
    } else {
      addLine(blocks, lines[index] ?? '', index > 0 && !(lines[index - 1] ?? '').trim());
      index += 1;
    }
  }
  return blocks;
}

/** 流式输出时结束标记可能还没到，此时剩下的都算代码。 */
function findFenceEnd(lines: readonly string[], from: number, fence: string): number {
  for (let index = from; index < lines.length; index += 1) {
    if ((lines[index] ?? '').trim() === fence) return index;
  }
  return lines.length;
}

/** 列表里的代码块带有整体缩进，去掉公共部分。 */
function dedent(lines: readonly string[]): string {
  const indents = lines.filter((line) => line.trim()).map((line) => line.length - line.trimStart().length);
  const common = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(common)).join('\n');
}

function addLine(blocks: Block[], line: string, afterBlank: boolean): void {
  if (!line.trim()) return;
  const heading = HEADING.exec(line);
  const item = ITEM.exec(line);
  if (RULE.test(line)) blocks.push({ kind: 'rule' });
  else if (heading) blocks.push({ kind: 'heading', text: heading[1] ?? '' });
  else if (item) addItem(blocks, toListItem(item));
  else addText(blocks, toTextBlock(line), afterBlank);
}

function toListItem([, indent = '', marker = '-', text = '']: RegExpExecArray): ListItem {
  return { depth: Math.floor(indent.length / INDENT_PER_LEVEL), marker, text };
}

function toTextBlock(line: string): TextBlock {
  const quote = QUOTE.exec(line);
  return quote ? { kind: 'quote', text: quote[1] ?? '' } : { kind: 'paragraph', text: line.trim() };
}

function addItem(blocks: Block[], item: ListItem): void {
  const last = blocks.at(-1);
  if (last?.kind === 'list') blocks[blocks.length - 1] = { kind: 'list', items: [...last.items, item] };
  else blocks.push({ kind: 'list', items: [item] });
}

function addText(blocks: Block[], block: TextBlock, afterBlank: boolean): void {
  const last = blocks.at(-1);
  if (!afterBlank && last?.kind === block.kind) {
    blocks[blocks.length - 1] = { kind: block.kind, text: `${last.text}\n${block.text}` };
  } else {
    blocks.push(block);
  }
}

function BlockView({ block }: { readonly block: Block }): React.ReactElement {
  switch (block.kind) {
    case 'code':
      return <CodeBlock code={block.code} language={block.language} />;
    case 'heading':
      return <h5 className="xsj-md-h"><Inline text={block.text} /></h5>;
    case 'quote':
      return <blockquote className="xsj-md-quote"><Inline text={block.text} /></blockquote>;
    case 'rule':
      return <hr className="xsj-md-rule" />;
    case 'list':
      return (
        <ul className="xsj-md-list">
          {block.items.map((item, index) => (
            <li key={index} style={{ marginLeft: `${item.depth * 16}px` }}>
              <span aria-hidden="true">{/^\d/u.test(item.marker) ? item.marker : '•'}</span>
              <div><Inline text={item.text} /></div>
            </li>
          ))}
        </ul>
      );
    case 'paragraph':
      return <p className="xsj-md-p"><Inline text={block.text} /></p>;
  }
}

const Inline = memo(function Inline({ text }: { readonly text: string }): React.ReactElement {
  return <>{renderInline(text)}</>;
});

const CodeBlock = memo(function CodeBlock({ code, language }: { readonly code: string; readonly language: string }): React.ReactElement {
  const [copied, setCopied] = useState(false);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="xsj-md-code">
      <header><span>{language || '代码'}</span><button onClick={() => void copy()} type="button">{copied ? '已复制' : '复制'}</button></header>
      <pre><code>{code}</code></pre>
    </div>
  );
});

// 依次匹配：行内代码、粗体、斜体、$数学式$、链接。
const INLINE = /(`+)(.+?)\1|\*\*(.+?)\*\*|\*([^*\s][^*]*?)\*|\$([^$\n]+)\$|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gu;

export function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    nodes.push(<Fragment key={match.index}>{renderMatch(match)}</Fragment>);
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function closeLastBlock(blocks: readonly Block[]): readonly Block[] {
  const last = blocks.at(-1);
  if (!last || last.kind === 'code' || last.kind === 'rule') return blocks;
  if (last.kind !== 'list') return [...blocks.slice(0, -1), { ...last, text: closeInline(last.text) }];
  const items = last.items.map((item, index, all) => (index === all.length - 1 ? { ...item, text: closeInline(item.text) } : item));
  return [...blocks.slice(0, -1), { kind: 'list', items }];
}

/** 吐字途中粗体、行内代码、数学式的结束标记还没到，先补上，免得闪出星号和反引号、写完又变样。 */
export function closeInline(text: string): string {
  // 结尾的单个星号可能是半个 **，判断时先去掉。
  const candidate = text.replace(/(?<!\*)\*$/u, '');
  const from = candidate.lastIndexOf('\n') + 1;
  const open = /`+|\*\*(?=\S|$)|\$(?=\S|$)/u.exec(maskInline(candidate.slice(from)));
  // 没有未闭合的标记时，结尾的星号要么是斜体的结束，要么刚开了个头。
  if (!open) return maskInline(text).endsWith('*') ? candidate : text;
  const start = from + open.index;
  const body = candidate.slice(start + open[0].length);
  return candidate.slice(0, start) + (body.trim() ? `${open[0]}${body}${open[0]}` : '');
}

/** 把已经写完整的行内标记换成等长空格，剩下的就是没闭合的。 */
function maskInline(text: string): string {
  return text.replace(INLINE, (match) => ' '.repeat(match.length));
}

function renderMatch(match: RegExpMatchArray): ReactNode {
  const [whole, , code, bold, italic, math, label, href] = match;
  if (code !== undefined) return <code>{code}</code>;
  if (bold !== undefined) return <strong>{renderInline(bold)}</strong>;
  if (italic !== undefined) return <em>{italic}</em>;
  if (math !== undefined) return <code>{plainMath(math)}</code>;
  if (label !== undefined) return <a href={href} rel="noreferrer" target="_blank">{label}</a>;
  return whole;
}

const MATH_SYMBOLS: Readonly<Record<string, string>> = { times: '×', cdot: '·', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠' };

/** 有的模型仍会写 LaTeX，把常见命令换成可读的文字。 */
function plainMath(math: string): string {
  return math.replace(/\\([a-z]+)\s?/giu, (_all, name: string) => MATH_SYMBOLS[name] ?? name).replace(/[{}]/gu, '');
}
