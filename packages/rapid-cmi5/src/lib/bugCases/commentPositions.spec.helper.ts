/** Each example marks one place inside the construct where a comment can occur. */
const examples: [string, string][] = [
  ['paragraph', 'one @ two'],
  ['hard break', 'one\\\n@ two'],
  ['heading', '## Head @ here'],
  ['setext', 'Head @ here\n==='],
  ['bullet list', '* one @ here\n* two'],
  ['numbered list', '1. one @ here\n2. two'],
  ['task list', '* [ ] one @ here\n* [x] two'],
  ['quote', '> one @ here'],
  ['table', '| A |\n| --- |\n| one @ here |'],
  [
    'HTML table',
    '<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>one @ here</td></tr></tbody></table>',
  ],
  ['code fence', '```js\none @ here\n```'],
  ['tilde fence', '~~~js\none @ here\n~~~'],
  ['indented code', '    one @ here'],
  ['math block', '$$\nx @ + y\n$$'],
  ['inline math', '$x @ + y$'],
  ['rule', '-@--'],
  ['image', '![a@](x.png)'],
  ['link', '[one @ here](/x)'],
  ['tip', ':::tip\none @ here\n:::'],
  ['layout', ':::layout\none @ here\n:::'],
  ['image text', ':::imageText\none @ here\n:::'],
  ['image label', ':::imageLabel\none @ here\n:::'],
  ['animation', ':::anim\none @ here\n:::'],
  [
    'quiz',
    ':::quiz\n@```json\n{"title":"Birds","cmi5QuizId":"birds","passingScore":80,"questions":[{"type":"trueFalse","question":"Birds fly.","cmi5QuestionId":"bird","typeAttributes":{"correctAnswer":"True","grading":"exact"}}]}\n```\n:::',
  ],
  ['leaf', '::youtube[one @ here]{#abc}'],
  ['effect', ':fx[one @ here]{type="shake"}'],
  ['inline animation', ':anim[one @ here]{#x}'],
  ['JSX', '<span lang="fr">one @ here</span>'],
  ['block JSX', '<div>\n\none @ here\n\n</div>'],
  ['second comment', '<!-- other @ -->'],
  ['footnote', '[^1]: one @ here'],
  ['footnote reference', 'See [^1@]'],
  ['definition', '[a@]: /x'],
  ['bold', '**one @ here**'],
  ['italic', '*one @ here*'],
  ['strike', '~~one @ here~~'],
  ['underline', '<u>one @ here</u>'],
  ['inline code', '`one @ here`'],
  ['second comment before tip', '<!-- other --> :::tip\none @ here\n:::'],
];
for (const [parent, section] of [
  ['tabs', 'tabContent{title="Bay"}'],
  ['steps', 'stepContent{title="Bay"}'],
  ['accordion', 'accordionContent{title="Bay"}'],
  ['quotes', 'quoteContent{author="Sam"}'],
  ['statements', 'statement'],
  ['gridContainer', 'grid'],
]) {
  examples.push([
    parent,
    `::::${parent}\n:::${section}\none @ here\n:::\n::::`,
  ]);
}

export const note = '<!-- c -->';
export const commentPositions = examples.flatMap(([name, pattern]) => {
  const body = pattern.replace('@', '');
  return [
    [name, 'line before', `${note}\n${body}`],
    [name, 'before', `${note} ${body}`],
    [name, 'after', `${body} ${note}`],
    [name, 'inside', pattern.replace('@', name === 'quiz' ? note + ' ' : note)],
  ];
});

const fields = {
  slide: (body: string) => body,
  tip: (body: string) => `:::tip\n${body}\n:::`,
  tab: (body: string) =>
    `::::tabs\n:::tabContent{title="Bay"}\n${body}\n:::\n::::`,
  cell: (body: string) => `| Bay |\n| --- |\n| ${body} |`,
};

export const fieldPositions = Object.entries(fields).flatMap(([name, wrap]) => {
  const positions = [
    ['before', `${note} one`],
    ['between', `one ${note} two`],
    ['after', `one ${note}`],
    ['bold italics', `***one ${note} two***`],
  ];
  if (name !== 'cell') {
    positions.push(
      ['hard break', `one\\\n${note} two`],
      ['soft break', `one\n${note} two`],
      ['adjacent comments', `one\\\n${note} ${note} two`],
    );
  }
  return positions.map(([place, text]) => [
    name,
    place,
    wrap(text),
    name === 'cell' && place === 'bold italics'
      ? '<em><strong>one <!-- c --> two</strong></em>'
      : text,
  ]);
});
