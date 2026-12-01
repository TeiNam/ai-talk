/**
 * AI가 쓴 평가 글(마크다운)을 안전하게 그리기 위한 아주 작은 해석기.
 * 제목(##), 목록(- *), 굵게(**)만 알아듣고 나머지는 글자 그대로 둔다. HTML은 만들지 않는다.
 */
export type Inline = { text: string; isBold: boolean };
export type Block =
  | { kind: 'heading'; inlines: Inline[] }
  | { kind: 'list'; items: Inline[][] }
  | { kind: 'paragraph'; inlines: Inline[] };

export function parseInline(text: string): Inline[] {
  return text
    .split('**')
    .map((part, index) => ({ text: part, isBold: index % 2 === 1 }))
    .filter(inline => inline.text !== '');
}

export function parseMarkdown(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    const last = blocks.at(-1);
    if (heading) blocks.push({ kind: 'heading', inlines: parseInline(heading[1] ?? '') });
    else if (item && last?.kind === 'list') last.items.push(parseInline(item[1] ?? ''));
    else if (item) blocks.push({ kind: 'list', items: [parseInline(item[1] ?? '')] });
    else blocks.push({ kind: 'paragraph', inlines: parseInline(line) });
  }
  return blocks;
}

const inlineNodes = (inlines: Inline[]): Node[] =>
  inlines.map(({ text, isBold }) => {
    if (!isBold) return document.createTextNode(text);
    const strong = document.createElement('strong');
    strong.textContent = text;
    return strong;
  });

/** 해석한 글을 element 안에 그린다. 글자는 모두 textContent로 넣는다. */
export function renderMarkdown(element: HTMLElement, text: string): void {
  element.replaceChildren(
    ...parseMarkdown(text).map(block => {
      if (block.kind === 'heading') {
        const heading = document.createElement('h3');
        heading.append(...inlineNodes(block.inlines));
        return heading;
      }
      if (block.kind === 'list') {
        const list = document.createElement('ul');
        list.append(...block.items.map(item => {
          const li = document.createElement('li');
          li.append(...inlineNodes(item));
          return li;
        }));
        return list;
      }
      const paragraph = document.createElement('p');
      paragraph.append(...inlineNodes(block.inlines));
      return paragraph;
    }),
  );
}
