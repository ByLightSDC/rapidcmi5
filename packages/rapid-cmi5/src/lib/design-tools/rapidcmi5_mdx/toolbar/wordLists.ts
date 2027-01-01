interface Item {
  paragraph: Element;
  marker: Element;
  depth: number;
  label: string;
}

const roman = 'i ii iii iv v vi vii viii ix x xi xii'.split(' ');

/** Word uses paragraphs with hidden list metadata and a visible marker span. */
function findLists(doc: Document): Item[][] {
  const lists: Item[][] = [];
  let sequence = '';
  for (const paragraph of Array.from(doc.querySelectorAll('p[style]'))) {
    const match = /mso-list:\s*l\d+\s+level([1-9])\s+(lfo\d+)/i.exec(
      paragraph.getAttribute('style') ?? '',
    );
    const marker = paragraph.querySelector('span[style*="mso-list" i]');
    // A table cell holds no lists, so its markers stay as text.
    if (
      !match ||
      !/mso-list:\s*ignore/i.test(marker?.getAttribute('style') ?? '') ||
      !marker ||
      paragraph.closest('td, th')
    )
      continue;
    const item = {
      paragraph,
      marker,
      depth: Number(match[1]),
      label: marker.textContent?.trim() ?? '',
    };
    const last = lists.at(-1);
    if (
      last &&
      sequence === match[2] &&
      paragraph.previousElementSibling === last.at(-1)?.paragraph
    )
      last.push(item);
    else lists.push([item]);
    sequence = match[2];
  }
  return lists;
}

const isBullet = ({ label }: Item) => /^\D$/.test(label);

/**
 * Markdown counts each list from one. Another label stays as text, because the slide
 * may refer to it. Letters are accepted only for the steps below a numbered one.
 */
function countsFromOne(list: Item[]) {
  const counts: number[] = [];
  return list.every((item) => {
    const { depth } = item;
    counts.length = Math.min(counts.length, depth + 1);
    if (isBullet(item)) {
      counts[depth] = 0;
      return true;
    }
    const count = (counts[depth] ?? 0) + 1;
    counts[depth] = count;
    const [, name] = /^(\w+)[.)]$/.exec(item.label.toLowerCase()) ?? [];
    if (name === String(count)) return true;
    const isBelow = depth > list[0].depth;
    return (
      isBelow &&
      (name === String.fromCharCode(96 + count) || name === roman[count - 1])
    );
  });
}

function convert(doc: Document, items: Item[]) {
  const levels: { depth: number; list: HTMLElement }[] = [];
  for (const item of items) {
    const { paragraph, marker, depth } = item;
    const tag = isBullet(item) ? 'ul' : 'ol';
    while (levels.length && levels[levels.length - 1].depth > depth)
      levels.pop();
    if (levels.at(-1)?.depth === depth && levels.at(-1)?.list.localName !== tag)
      levels.pop();
    if (levels.at(-1)?.depth !== depth) {
      const list = doc.createElement(tag);
      const parent = levels.at(-1)?.list.lastElementChild;
      if (parent) parent.append(list);
      else paragraph.before(list);
      levels.push({ depth, list });
    }
    marker.remove();
    const entry = doc.createElement('li');
    entry.append(...Array.from(paragraph.childNodes));
    levels.at(-1)?.list.append(entry);
    paragraph.remove();
  }
}

/** Gives the lists of a paste from Word as lists, or nothing when it has none. */
export function wordLists(html: string) {
  if (!/mso-list\s*:/i.test(html)) return;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const lists = findLists(doc).filter(countsFromOne);
  if (!lists.length) return;
  lists.forEach((list) => convert(doc, list));
  return doc.body.innerHTML;
}
