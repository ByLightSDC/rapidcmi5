// Match the opening keywords in Mermaid's diagram detectors without loading
// its renderer or parsing unfinished code on every keystroke.
const keywords = new Set(
  [
    'graph flowchart flowchart-elk sequenceDiagram classDiagram classDiagram-v2',
    'stateDiagram stateDiagram-v2 erDiagram journey gantt pie info gitGraph',
    'C4Context C4Container C4Component C4Dynamic C4Deployment',
    'quadrantChart requirement requirementDiagram mindmap timeline kanban',
    'sankey sankey-beta xychart xychart-beta packet packet-beta block block-beta',
    'architecture architecture-beta radar-beta treeView-beta swimlane-beta',
    'eventmodeling ishikawa ishikawa-beta venn-beta treemap treemap-beta',
    'wardley-beta cynefin-beta railroad-beta railroad-ebnf-beta',
    'railroad-abnf-beta railroad-peg-beta',
  ]
    .join(' ')
    .split(' '),
);

// Mermaid counts lines after removing front matter, comments and directives.
// Keep their original numbers so a parser hint points into the author's text.
function* diagramLines(code: string) {
  let frontMatter = false;
  let directive = false;
  let started = false;
  let number = 0;
  let blanks = 0;
  for (const [line] of code.matchAll(/^.*$/gm)) {
    number++;
    const text = line.trim();
    if (!text) {
      if (started) blanks++;
      continue;
    }
    if (!started && text === '---') {
      frontMatter = !frontMatter;
      continue;
    }
    if (frontMatter) continue;
    if (directive || text.startsWith('%%{')) {
      directive = !text.includes('}%%');
      continue;
    }
    if (text.startsWith('%%')) {
      blanks = 0;
      continue;
    }
    started = true;
    while (blanks > 0) {
      yield { number: number - blanks, text: '' };
      blanks--;
    }
    yield { number, text };
  }
}

export function looksLikeMermaid(code: string, language = '') {
  if (language && language !== 'text' && language !== 'mermaid') return false;
  const first = diagramLines(code).next().value;
  if (!first) return false;
  const keyword = first.text.split(/[\s;]/, 1)[0];
  if (keyword === 'info') return first.text === 'info';
  if (first.text === 'graph' || first.text === 'flowchart') return true;
  if (
    keyword === 'graph' ||
    keyword === 'flowchart' ||
    keyword === 'flowchart-elk'
  )
    return /^\S+\s+(?:TB|TD|BT|LR|RL)(?:[\s;]|$)/.test(first.text);
  if (keyword === 'gitGraph:') return true;
  return keywords.has(keyword) || keywords.has(keyword.toLowerCase());
}

export function mermaidErrorLocation(code: string, message: string) {
  const reported = Number(/\bline\s+(\d+)/i.exec(message)?.[1]);
  const lines = Array.from(diagramLines(code));
  const line = lines[Math.min(reported, lines.length) - 1];
  const details = message.split('\n');
  const pointer = details.findIndex((part) => /^-+\^/.test(part));
  return {
    number: line?.number,
    text: pointer > 0 ? details[pointer - 1] : line?.text,
  };
}
