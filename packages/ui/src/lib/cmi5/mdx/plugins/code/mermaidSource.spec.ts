import { looksLikeMermaid } from './mermaidSource';

it.each([
  'graph TD; A-->B',
  'graph\nA-->B',
  'flowchart\nA-->B',
  '  %% Notes\n\n  flowchart-elk LR',
  '---\ntitle: Map\n---\n%% Notes\nsequenceDiagram',
  '%%{init: {\n"theme": "dark"\n}}%%\nclassDiagram-v2',
  'C4Deployment',
  'gitGraph:',
  'info',
  'swimlane-beta',
  'railroad-ebnf-beta',
  'architecture-beta',
  'xychart',
  'treeView-beta',
  'stateDiagram-v2',
])('offers the diagram view for %s', (code) => {
  expect(looksLikeMermaid(code)).toBe(true);
});

it.each([
  '',
  '%% graph TD',
  '---\ngraph LR',
  'graphical()',
  'info("title")',
  'info: server started',
  'info item',
  'graph = {}',
  'graph analysis',
  'flowchart = []',
  'sequenceDiagram: warning',
  'print("graph")\ngraph LR',
])('keeps ordinary code in the code view for %s', (code) => {
  expect(looksLikeMermaid(code)).toBe(false);
});
