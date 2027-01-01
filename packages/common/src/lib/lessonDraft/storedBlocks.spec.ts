import { describe, expect, it } from 'vitest';
import { getStoredActivities } from '../codeValidators';
import type { QuizContent, ScenarioContent } from '../types/activities';
import { storeBlocks } from './storedBlocks';

const newId = () => 'one';
const store = (markdown: string) => storeBlocks(markdown, { newId });
const quizOf = (markdown: string) =>
  getStoredActivities(store(markdown).markdown)[0].data as QuizContent;
const asQuiz = (...lines: string[]) => [':::quiz', ...lines, ':::'].join('\n');

const problemsOf = (markdown: string) => store(markdown).problems.join(' ');
const lab = { uuid: 'a-uuid', name: 'Trace it' };

describe('a quiz in the short form', () => {
  it('keeps the text around it as it was', () => {
    const { markdown, problems } = store(
      `Before  *it*\n\n${asQuiz('### Is it?', 'Any answer')}\n\n+ After\n`,
    );
    expect(problems).toEqual([]);
    expect(markdown).toMatch(/^Before {2}\*it\*\n\n:::quiz\n/);
    expect(markdown).toMatch(/\n:::\n\n\+ After\n$/);
  });

  it('gives the quiz and its questions IDs that belong together', () => {
    const { cmi5QuizId, questions } = quizOf(
      asQuiz('### One?', 'Number: 1', '### Two?', 'Number: 2'),
    );
    expect(cmi5QuizId).toBe('quiz-one');
    expect(questions.map(({ cmi5QuestionId }) => cmi5QuestionId)).toEqual([
      'quiz-one_q1',
      'quiz-one_q2',
    ]);
  });

  it('keeps code and text that belong to the question', () => {
    const code = '```text\nport 22\n- [x] Not an answer\n```';
    const { questions } = quizOf(
      asQuiz(
        '### What does `ss` show?\n',
        `${code}\n`,
        'Look.\n',
        'Number: 22',
      ),
    );
    expect(questions[0].question).toBe(
      `What does \`ss\` show?\n\n${code}\n\nLook.`,
    );
  });

  // The kind comes from the first words of the line, never from the answer.
  it.each([
    ['Answer: open', 'freeResponse', 'open', 'exact'],
    ['Answer: `false`', 'freeResponse', 'false', 'exact'],
    ['Answer: 0x1F', 'freeResponse', '0x1F', 'exact'],
    ['Answer: 1.10', 'freeResponse', '1.10', 'exact'],
    [
      'Answer: docker pull nginx:latest',
      'freeResponse',
      'docker pull nginx:latest',
      'exact',
    ],
    ['Answer: __init__', 'freeResponse', '__init__', 'exact'],
    ['Number: -2.5', 'number', -2.5, 'exact'],
    ['True or false: False', 'trueFalse', 'false', 'exact'],
    ['Answer: `**bold**`', 'freeResponse', '**bold**', 'exact'],
    ['Answer: **`*`**', 'freeResponse', '*', 'exact'],
    ['Any answer', 'freeResponse', '', 'none'],
  ])('reads %s as it is written', (line, type, correctAnswer, grading) => {
    const [question] = quizOf(asQuiz('### Which?', line)).questions;
    expect(question).toMatchObject({
      type,
      typeAttributes: { correctAnswer, grading },
    });
  });

  // The player shows an answer as text, so only the signs around code go.
  it.each([
    ['nginx:latest', 'nginx:latest'],
    ['2*3*4', '2*3*4'],
    ['__init__', '__init__'],
    ['`<host>` or `a|b`', '<host> or a|b'],
    ['**Both** of `them`', '**Both** of them'],
    ['**Restart it**', 'Restart it'],
    ['C:\\temp', 'C:\\temp'],
    ['`C:\\temp\\*.log`', 'C:\\temp\\*.log'],
    ['`**bold**`', '**bold**'],
    ['**`**bold**`**', '**bold**'],
    ['**Use** and **do**', '**Use** and **do**'],
    ['`&amp;` and a && b', '&amp; and a && b'],
    ['`` ` ``', '`'],
  ])('keeps the answer %s', (written, text) => {
    const [question, pairs] = quizOf(
      asQuiz(
        '### Which?',
        `- [x] ${written}`,
        '- [ ] nginx:alpine',
        '### Match',
        `- ${written} -> \`p -> x\``,
        '- b -> c',
      ),
    ).questions;
    expect(question.typeAttributes.options?.[0].text).toBe(text);
    expect(pairs.typeAttributes.matching?.[0]).toEqual({
      option: text,
      response: 'p -> x',
    });
  });

  it.each([
    [1, 80],
    [3, 66],
    [4, 75],
    [5, 80],
  ])('of %i questions passes at %i percent', (count, score) => {
    const lines = Array.from({ length: count }, () => '### Q?\nNumber: 1\n');
    expect(quizOf(asQuiz(...lines)).passingScore).toBe(score);
  });

  it('takes its title and passing score from the first line', () => {
    const quiz = quizOf(
      ':::quiz{title="Try it" pass=50}\n### Q?\nNumber: 1\n:::',
    );
    expect(quiz).toMatchObject({ title: 'Try it', passingScore: 50 });
  });

  it.each([
    ['- [ ] a\n- [ ] b', 'has no right answer. Mark it with [x].'],
    ['- [x] a', 'needs at least two answers.'],
    ['- [x] a\n- [ ] a', 'has the same answer twice.'],
    ['- [x] a\n- [ ]', 'has an answer without a mark or without a text.'],
    ['- [x] a\n- b', 'has an answer without a mark or without a text.'],
    ['- [x] Yes\n  - It is.\n- [ ] No', 'longer than one line'],
    ['- [x] Yes\nIt is.\n- [ ] No', 'longer than one line'],
    ['- a\n- b', 'has a list that is neither answers'],
    ['- a -> b', 'needs at least two pairs.'],
    ['- a -> b\n- c ->', 'has a list that is neither answers'],
    ['- a -> b -> c\n- d -> e', 'has a list that is neither answers'],
    ['Only text', 'has no answer.'],
    ['', 'has no answer.'],
    ['- a -> b\n- a -> c', 'has two pairs that begin with the same text.'],
    ['- [x] ` `\n- [ ] a', 'has an answer that shows nothing.'],
    ['Answer: \\*', 'has "\\*" in an answer.'],
    ['- [x] snake\\_case\n- [ ] b', 'has "\\_" in an answer.'],
    ['- `\\*` -> a\n- b -> &lt;', 'has "&lt;" in an answer.'],
    ['Answer:', 'has nothing after "Answer:".'],
    ['Number: 0x1F', 'or "Answer: 0x1F" if'],
    ['Number: 12345678901234567890', 'Write a plain number'],
    ['Number: 1.10', 'Write a plain number'],
    ['True or false: yes', 'is answered with true or false'],
    ['True or false: false\nIt is a rule.', 'in a paragraph of its own'],
    ['- [ ] a\n- [x] b\n\nAnswer: b', 'has more than one answer part'],
    ['Answer: b\n\nAnswer: c', 'has more than one answer part'],
    [`Answer: ${'long '.repeat(9)}`, 'wants a long text'],
  ])('with the answer %j says what is wrong', (answer, problem) => {
    const { problems } = store(
      asQuiz('### First?', 'Number: 1', '### Second?', answer),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`Line 4: question 2 "Second?" `);
    expect(problems[0]).toContain(problem);
  });

  it.each([
    [asQuiz(), 'Line 1: the quiz has no question.'],
    [asQuiz('Hello', '### Q?', 'Number: 1'), 'Line 2: the quiz has text'],
    [asQuiz('```json', '{"questions": []}', '```'), 'is not written as JSON'],
    ...['""', 'high', '0.8', '101'].map((pass) => [
      `:::quiz{pass=${pass}}\n### Q?\nNumber: 1\n:::`,
      'Line 1: pass is a whole number',
    ]),
  ])('refuses %j', (markdown, problem) => {
    expect(problemsOf(markdown)).toContain(problem);
  });
});

describe('a slide', () => {
  const quiz = asQuiz('### Q?', '- [x] a', '- [ ] b');

  it.each([
    [quiz.replace(':::quiz', '::: quiz'), 'Line 1: these colons belong to no'],
    [`${quiz}\n\n:::`, 'Line 7: these colons belong to no block'],
    [`::::grid\n${quiz}\n::::`, 'Line 1: grid belongs in gridContainer'],
    [`::::tip\n${quiz}\n::::`, 'Line 2: a quiz cannot be inside another'],
    [asQuiz('### Q?', ':::tip', 'Text', ':::'), 'a tip cannot be inside'],
    [`${quiz}\n\n${quiz}`, 'Line 7: a slide has room for one quiz.'],
    [':::lab\n:::\n\n:::lab\n:::', 'Line 4: a slide has room for one lab.'],
    [
      ':::lab\n\nWrite down the port.',
      'Line 1: the lab has no text of its own',
    ],
    [':::tip\nText', 'Line 1: the tip that begins here is not closed.'],
    [':::scenario\n```json\n{}\n```\n:::', 'there is no block "scenario"'],
    [
      ':::steps\n:::stepContent\nA\n:::\n:::stepContent\nB\n:::\n:::',
      'four colons',
    ],
    ['::::steps\nText\n::::', 'steps holds only stepContent blocks'],
    [':::tip[Title]\nText\n:::', 'is written as {title="..."}'],
    [':::tip{onclick="a()"}\nText\n:::', 'tip cannot have "onclick"'],
    ['::youtube{#a}', '"::youtube" is not possible'],
    ['See :fx[this]{a=b}', '":fx" with brackets is not possible'],
    [
      ':::tip{title="A", collapse="closed"}\nText\n:::',
      'Line 1: the first line',
    ],
    [':::tip {title="A"}\nText\n:::', 'Line 1: the first line'],
    [':::tip{title="Say "hi""}\nText\n:::', 'Line 1: the first line'],
    [
      '::::steps\n:::stepContent{title="A",}\nB\n:::\n::::',
      'Line 2: the first',
    ],
    [':::tip{collapse="yes"}\nText\n:::', 'collapse of tip is "closed" or'],
    ['> Text\n> ::: quiz', 'these colons belong to no block'],
    [`\`\`\`bash\nls\n\n${quiz}`, 'Line 1: the code that begins here'],
    [':::tip\n```text\n:::\n```\n:::\n\nAfter', 'Line 2: the code that begins'],
    ['- ```text\n  a\n\nAfter', 'Line 1: the code that begins here'],
    ['Text\n\n```', 'Line 3: the code that begins here'],
    ['````text\n```', 'Line 1: the code that begins here'],
    ['```text\n> ```', 'Line 1: the code that begins here'],
    ['<iframe src="https://example.com"></iframe>', 'HTML such as <iframe>'],
    ['A <b onclick="a()">b</b>', 'HTML such as <b>'],
    ['[a](javascript:alert(1))', 'a link cannot go to'],
    ['[a][1]\n\n[1]: javascript:alert(1)', 'Line 3: a link cannot go to'],
    ['![a](https://example.com/a.png)', 'only a picture that the course'],
    ['![a][1]\n\n[1]: https://example.com', '"imageReference" is not possible'],
    ['---\ntitle: a\n---\n\nText', '"yaml" is not possible'],
    ['One\n\nType <name> here', 'Line 3: text such as <name>'],
    ['A <!-- note -->', 'a slide has no comments'],
    ['See <https://example.com>', 'write a link as [text](address)'],
  ])('refuses %j', (markdown, problem) => {
    expect(problemsOf(markdown)).toContain(problem);
  });

  it.each([
    'Pull nginx:latest at 10:30, `:::` and `<b>` too.',
    '> Quote with *this*, [a link](https://example.com) and [two][1]\n\n[1]: ../b',
    '```text\n::: quiz\n<iframe>\n```',
    '- :::tip\n  In a list\n  :::',
    '::::tip\n```text\n:::\n```\n::::',
    '````text\n```\na\n```\n````',
    '```text\n```',
    '~~~text\n\n~~~~',
    '```js\nconst a = `\nb\n`\n```',
    '```text\n> ```\n```',
    '> ```text\n> a\n> ```\n\n- ```text\n  a\n  ```',
    '```text\r\na\r\n```\r\n\r\nText',
    '    code by indentation',
  ])('keeps %j as it is', (markdown) => {
    expect(store(markdown)).toMatchObject({ markdown, problems: [] });
  });

  it('may have a picture that the course has', () => {
    const { problems } = storeBlocks('![a](a.png) ![b](b.png)', {
      newId,
      hasPicture: (address) => address === 'a.png',
    });
    expect(problems).toHaveLength(1);
  });
});

describe('an edit of a slide that the author wrote', () => {
  const stored = asQuiz(
    '```json',
    '{ "title": "Old", "questions": [] }',
    '```',
  );
  const frame = '<iframe src="https://example.com"></iframe>';
  const layout = ':::layout{justifyContent="center"}\nMiddle\n:::';
  const table = (tide: string) =>
    `<table class="rc5-table"><tbody><tr><td>${tide}</td></tr></tbody></table>`;
  const styled = table('low').replace('<table', '<table style="top: 0"');
  const renamed = stored.replace('"questions"', '"cmi5QuizId": "b", $&');
  const tabs = (style: string, text: string) =>
    `::::tabs{style="${style}"}\n:::tabContent{title="A"}\n${text}\n:::\n::::`;
  const edit = (earlier: string, markdown: string) =>
    storeBlocks(markdown, { newId, earlier });

  it.each([
    ['a frame', frame],
    ['a block', layout],
    ['a quiz in the long form', stored],
    ['a quiz inside another block', `::::tip\n${stored}\n::::`],
    ['a header', '---\ntitle: a\n---'],
    ['a table that the editor wrote', table('low')],
    ['a comment', 'Text <!-- a\nnote --> here'],
    ['a picture', '![a](https://example.com/a.png)'],
    ['coloured words', 'Some <span style="color: #ff0000">red</span> words'],
  ])('keeps %s beside new text', (_, part) => {
    const markdown = `${part}\n\nNew\n\n:::tip\nMore\n:::\n`;
    expect(edit(`${part}\n\nOld\n`, markdown)).toMatchObject({
      markdown,
      problems: [],
    });
    expect(edit(`${part}\n\nOld\n`, 'New').problems).toEqual([]);
    // The file can have the line ends of Windows, which assistants write anew.
    const fromWindows = `${part}\n\nOld\n`.replaceAll('\n', '\r\n');
    expect(edit(fromWindows, markdown).problems).toEqual([]);
  });

  it.each([
    ['a changed frame', frame, frame.replace('.com', '.org'), 'HTML such as'],
    ['a second frame', frame, `${frame}\n\n${frame}`, 'Line 3: HTML such as'],
    [
      'a table with another style',
      table('low'),
      styled,
      'with the same attributes',
    ],
    ['another layout', layout, layout.replace('center', 'end'), '"layout"'],
    [
      'a second layout',
      layout,
      `${layout}\n\n${layout}`,
      'Line 5: there is no',
    ],
    [
      'a frame inside a known layout',
      layout,
      layout.replace('Middle', frame),
      'Line 2: HTML such as',
    ],
    [
      'other code in a known script',
      '<script>go()</script>',
      '<script>stop()</script>',
      'HTML such as <script>',
    ],
    [
      'other data in a block of data',
      ':::download\n```json\n{ "files": [] }\n```\n:::',
      ':::download\n```json\n{ "files": [1] }\n```\n:::',
      '"download"',
    ],
    ['a long quiz with another ID', stored, renamed, 'not written as JSON'],
    [
      'a second quiz',
      stored,
      `${asQuiz('### Q?', 'Number: 1')}\n\n${stored}`,
      'Line 1: a slide has room for one quiz',
    ],
    ['a new comment', 'A <!-- a -->', 'A <!-- a --> <!-- b -->', 'no comments'],
    [
      'a new style',
      tabs('margin: 4px;', 'Old'),
      tabs('top: 0;', 'Old'),
      'style',
    ],
    [
      'a frame inside a known style',
      tabs('margin: 4px;', 'Old'),
      tabs('margin: 4px;', frame),
      'Line 3: HTML such as',
    ],
  ])('refuses %s', (_, earlier, markdown, problem) => {
    expect(edit(earlier, markdown).problems.join(' ')).toContain(problem);
  });

  it.each([
    ['a layout', layout.replace('Middle', 'Old')],
    ['an animation', ':::anim{#anim_a}\nOld\n:::'],
    ['a table', table('Old')],
    ['coloured words', 'Some <span style="color: #ff0000">Old</span> words'],
    ['a text effect', 'See :fx[Old]{type="glow"} here'],
    ['a link of the course', '[Old](./map.pdf)'],
    ['a tip in columns', `:::::columns\n:::tip{title="A"}\nOld\n:::\n:::::`],
  ])('takes new text inside %s', (_, part) => {
    const markdown = part.replace('Old', '**New**');
    expect(edit(part, markdown)).toMatchObject({ markdown, problems: [] });
  });

  it('takes new text in tabs with the style that the editor gives them', () => {
    const { problems } = edit(
      tabs('margin: 4px;', 'Old'),
      tabs('margin: 4px;', 'New'),
    );
    expect(problems).toEqual([]);
  });

  it('stores a new quiz in place of one without an ID', () => {
    const { markdown, problems } = edit(
      `Text\n\n${stored}`,
      `Text\n\n${asQuiz('### Q?', 'Number: 1')}`,
    );
    expect(problems).toEqual([]);
    expect(getStoredActivities(markdown)[0].data).toMatchObject({
      cmi5QuizId: 'quiz-one',
      questions: [{ question: 'Q?' }],
    });
  });

  it.each([
    ['beside a formula', 'If $x<y$ then go.\n\nOld'],
    ['beside a formula on lines of its own', '$$\na<b\n$$\n\nOld'],
    ['in a formula', 'If $x<Old$ then go.'],
    ['beside prices', 'From $5 and $6, Old'],
  ])('takes new text %s', (_, earlier) => {
    const markdown = earlier.replace('Old', 'New');
    expect(edit(earlier, markdown)).toMatchObject({ markdown, problems: [] });
  });

  it('asks for prices that the editor does not draw as a formula', () => {
    expect(edit('Old', 'From $5 and $6').problems.join()).toContain('\\$5');
    expect(edit('Old', 'From \\$5 and \\$6, $$x<y$$').problems).toEqual([]);
  });

  it.each([
    [
      'an attribute that changed',
      layout,
      layout.replace('center', 'end'),
      'with the same attributes',
    ],
    [
      'a plain cell among aligned ones',
      table('a').replace('<td', '<td style="text-align: center"'),
      table('a').replace('<td>', '<td style="text-align: center">b</td><td>'),
      'with the same attributes',
    ],
    [
      'a tip in a grid with three colons each',
      'Old',
      ':::gridContainer\n:::grid\n:::tip\nA\n:::\n:::\n:::',
      'more than the blocks inside it',
    ],
  ])('says what to do about %s', (_, earlier, markdown, advice) => {
    expect(edit(earlier, markdown).problems[0]).toContain(advice);
  });

  it('can correct a slide that cannot be read', () => {
    expect(edit('Type <name> here', 'Type `<name>` here').problems).toEqual([]);
  });
});

describe('an edit of a quiz or a lab in the long form', () => {
  const question = (id: string, more: object = {}, answers: object = {}) => ({
    cmi5QuestionId: id,
    question: 'Wich port?',
    type: 'multipleChoice',
    ...more,
    typeAttributes: {
      correctAnswer: '22',
      grading: 'exact',
      options: [
        { text: '22', correct: true },
        { text: '80', correct: false },
      ],
      ...answers,
    },
  });
  const quiz = (questions: object[], more: object = {}) => ({
    rc5id: 'a',
    cmi5QuizId: 'quiz-a',
    title: 'Ports',
    passingScore: 60,
    questions,
    ...more,
  });
  const block = (data: object, name = 'quiz') =>
    `:::${name}\n\`\`\`json\n${JSON.stringify(data, null, 2)}\n\`\`\`\n:::`;
  const edit = (before: object, after: object, name = 'quiz') =>
    storeBlocks(`Text\n\n${block(after, name)}`, {
      newId,
      earlier: block(before, name),
    });
  const fixed = { question: 'Which port?' };
  const statement = (text: string) => ({ question: text, type: 'trueFalse' });
  const isTrue = { correctAnswer: 'true', options: undefined };
  const oneAnswer = (right: string) => ({
    correctAnswer: right,
    options: ['80', '22'].map((text) => ({ text, correct: text === right })),
  });
  const before = quiz([question('q1'), question('q2', fixed)]);

  it('takes a corrected question, and keeps the block as written', () => {
    const after = quiz([
      question('q1', { question: 'Port?' }),
      question('q2', fixed),
    ]);
    expect(edit(before, after)).toEqual({
      markdown: `Text\n\n${block(after)}`,
      problems: [],
      quizzes: 1,
      labs: 0,
    });
  });

  it.each([
    ['another setting', quiz(before.questions, { passingScore: 90 })],
    ['a question less', quiz([question('q2', fixed)])],
    [
      'another question in place of one',
      quiz([question('q1'), question('q3', { question: 'Why 22?' })]),
    ],
    [
      'a different number',
      quiz([question('q3', { question: 'Why 23?' })]),
      quiz([question('q1', { question: 'Why 22?' })]),
    ],
    [
      'a new subject with the same answer',
      quiz([question('q3', statement('Water conducts electricity.'), isTrue)]),
      quiz([question('q1', statement('Copper conducts electricity.'), isTrue)]),
    ],
    [
      'a replacement that drops a word',
      quiz([question('q9', { question: 'Port?' })]),
      quiz([question('q1')]),
    ],
    [
      'a replacement with different answers',
      quiz([
        question('q1'),
        question('q3', { question: 'Why 80?' }, oneAnswer('80')),
      ]),
    ],
    [
      'another statement with the same answer in place of one',
      quiz([question('q3', statement('SSH needs a key.'), isTrue)]),
      quiz([question('q1', statement('HTTP uses port 80.'), isTrue)]),
    ],
    [
      'a question of another kind',
      quiz([
        question(
          'q1',
          { type: 'matching' },
          {
            matching: [
              { option: 'a', response: 'b' },
              { option: 'c', response: 'd' },
            ],
          },
        ),
        question('q2', fixed),
      ]),
    ],
    [
      'a question more, of another kind',
      quiz([
        ...before.questions,
        {
          cmi5QuestionId: 'q3',
          question: 'Pairs',
          type: 'matching',
          typeAttributes: {
            correctAnswer: '',
            grading: 'exact',
            matching: [
              { option: 'a', response: 'b' },
              { option: 'c', response: 'd' },
            ],
          },
        },
      ]),
    ],
  ])('takes %s', (_, after, earlier = before) => {
    expect(edit(earlier, after).problems).toEqual([]);
  });

  it.each([
    ['a new field', quiz(before.questions, { metadata: 'x' }), '"metadata"'],
    ['a lost setting', { ...before, title: undefined }, '"title"'],
    ['another rc5id', quiz(before.questions, { rc5id: 'b' }), '"rc5id"'],
    [
      'the same question with another ID',
      quiz([
        question('q1'),
        { ...question('q2', fixed), cmi5QuestionId: 'q9' },
      ]),
      'cmi5QuestionId "q2"',
    ],
    [
      'the same ID twice',
      quiz([question('q1'), question('q2'), question('q2')]),
      'twice',
    ],
    [
      'a form that no player reads',
      quiz([question('q1', { type: 'guess' }), question('q2')]),
      'questions.0.type',
    ],
    [
      'two right answers',
      quiz([
        question('q1', fixed, {
          options: [
            { text: '22', correct: true },
            { text: '80', correct: true },
          ],
        }),
        question('q2'),
      ]),
      'more than one right answer',
    ],
    [
      'a right answer that is not among the answers',
      quiz([question('q1', fixed, { correctAnswer: '23' }), question('q2')]),
      'correctAnswer',
    ],
    [
      'a choice that no longer counts',
      quiz([question('q1', fixed, { grading: 'none' }), question('q2')]),
      'grading',
    ],
    [
      'HTML in a question',
      quiz([question('q1', { question: 'A <b>b</b>' }), question('q2')]),
      'HTML such as <b>',
    ],
    ['a score above all', quiz(before.questions, { passingScore: 101 }), '100'],
  ])('refuses %s', (_, after, problem) => {
    expect(edit(before, after).problems.join(' ')).toContain(problem);
  });

  it('recognises exchanged wordings even when they differ by one letter', () => {
    const swapped = quiz([question('q1', fixed), question('q2')]);
    expect(edit(before, swapped).problems.join()).toContain(
      'cmi5QuestionId "q2"',
    );
  });

  const ports = (ssh: string, http: string, word: string) =>
    quiz([
      question(ssh, { question: word + ' port for SSH?' }, oneAnswer('22')),
      question(http, { question: word + ' port for HTTP?' }, oneAnswer('80')),
    ]);
  it('keeps both IDs when correcting two questions', () => {
    const earlier = ports('q1', 'q2', 'Wich');
    const corrected = ports('q1', 'q2', 'Which');
    expect(edit(earlier, quiz(corrected.questions.reverse())).problems).toEqual(
      [],
    );
    const problems = edit(earlier, ports('q2', 'q1', 'Which')).problems;
    expect(problems[0]).toContain('cmi5QuestionId "q1"');
    expect(problems[1]).toContain('cmi5QuestionId "q2"');
  });

  it.each([
    [
      'a one word correction',
      question(
        'q1',
        { question: 'Portt?', type: 'freeResponse' },
        { options: undefined },
      ),
      question(
        'q9',
        { question: 'Port?', type: 'freeResponse' },
        { options: undefined },
      ),
    ],
    [
      'two corrected letters',
      question('q1', { question: 'Whchh port?' }),
      question('q9', { question: 'Which port?' }, oneAnswer('80')),
    ],
    [
      'different punctuation',
      question('q1'),
      question('q9', { question: 'WICH  port…' }, oneAnswer('80')),
    ],
    [
      'its answers in another order',
      question('q1'),
      question('q9', fixed, oneAnswer('22')),
    ],
    [
      'another right answer',
      question('q1'),
      question('q9', { question: 'Wich port' }, oneAnswer('80')),
    ],
    [
      'a small fix of a statement',
      question('q1', statement('SSH uses prt 22.'), isTrue),
      question('q9', statement('SSH uses port 22.'), isTrue),
    ],
  ])('refuses a question with a new ID and %s', (_, earlier, after) => {
    expect(edit(quiz([earlier]), quiz([after])).problems.join()).toContain(
      'cmi5QuestionId "q1"',
    );
  });

  it('is not written anew, because results belong to its IDs', () => {
    const short = (earlier: object, name: string, markdown: string) =>
      storeBlocks(markdown, { newId, earlier: block(earlier, name) }).problems;
    const quizAnew = asQuiz('### Q?', 'Number: 1');
    expect(short(before, 'quiz', quizAnew).join()).toContain('"quiz-a"');
    expect(short(before, 'ctf', quizAnew).join()).toContain('"quiz-a"');
    expect(
      short({ uuid: 'u', name: 'L' }, 'scenario', ':::lab\n:::').join(),
    ).toContain('"u"');
  });

  it.each(['quiz', 'ctf', 'scenario'])(
    'names JSON of a %s that cannot be read, and its place',
    (name) => {
      const earlier = block({ ...before, uuid: 'u' }, name);
      const markdown = earlier.replace('"Ports",', '"Ports"');
      const [problem] = storeBlocks(markdown, { newId, earlier }).problems;
      expect(problem).toContain('JSON');
      expect(problem).toContain('Line 7');
      expect(problem).not.toContain('###');
    },
  );

  it('holds nothing beside its JSON', () => {
    const earlier = block(before);
    const markdown = earlier.replace(/\n:::$/, '\n\nHidden\n:::');
    expect(storeBlocks(markdown, { newId, earlier }).problems.join()).toContain(
      'below the block',
    );
  });

  it.each([
    ['another score', '60', '70'],
    ['another ID', 'quiz-a', 'quiz-b'],
  ])('asks for the code fence that it lacks, with %s', (_, old, now) => {
    const json = JSON.stringify(before, null, 1).replace(/\n */g, ' ');
    const earlier = `:::quiz\n${json}\n:::`;
    const after = earlier.replace(old, now);
    expect(storeBlocks(after, { newId, earlier }).problems.join()).toContain(
      '```json',
    );
    const fenced = block({ ...before, passingScore: 70 });
    expect(storeBlocks(fenced, { newId, earlier }).problems).toEqual([]);
  });

  it('does not stop at a fault that the author left elsewhere', () => {
    const wrong = question('q2', {}, { options: [] });
    const { problems } = edit(
      quiz([question('q1'), wrong]),
      quiz([question('q1', fixed), wrong]),
    );
    expect(problems).toEqual([]);
  });

  it('takes new settings of a lab, and no other lab', () => {
    const lab = { uuid: 'u', name: 'Lab', promptClass: false };
    const problemsOf = (more: object) =>
      edit(lab, { ...lab, ...more }, 'scenario').problems.join(' ');
    expect(problemsOf({ promptClass: true })).toBe('');
    expect(problemsOf({ uuid: 'v' })).toContain('"u"');
    expect(problemsOf({ name: 'Other' })).toContain('"name"');
  });
});

describe('a table that is stored as HTML', () => {
  const row = (...cells: string[]) => `<tr>${cells.join('')}</tr>`;
  const head = `<thead>${row('<th>Tide</th>', '<th>Time</th>')}</thead>`;
  const table = (...rows: string[]) =>
    `<table class="rc5-table">${head}<tbody>${rows.join('')}</tbody></table>`;
  const low = row('<td>low</td>', '<td>six</td>');
  const merged = row('<td colspan="2">all day</td>');
  const inMarkdown =
    '| Tide | Time |\n| --- | --- |\n| low | six |\n| high | noon |';
  const edit = (earlier: string, markdown: string) =>
    storeBlocks(markdown, { newId, earlier }).problems.join(' ');

  it('can get more rows, while its merged cells stay', () => {
    expect(edit(table(low, merged), table(low, low, merged))).toBe('');
    expect(edit(table(low, merged), table(low, low))).toContain('merged');
  });

  it('can get a formula only as an author writes it', () => {
    const formula = '<code class="language-math math-inline">x</code>';
    const cells = (text: string) => row(`<td>${text}</td>`, '<td>six</td>');
    const earlier = table(cells(formula));
    expect(edit(earlier, table(cells(formula), cells('$$x$$')))).toBe('');
    expect(edit(earlier, table(cells(formula), cells(formula)))).toContain(
      '$$x$$',
    );
  });

  it('can be written in Markdown when that loses nothing', () => {
    expect(edit(table(low), inMarkdown)).toBe('');
  });

  it.each([
    ['merged cells', table(low, merged)],
    ['alignment', table(low.replace('<td', '<td style="text-align: center"'))],
    ['widths', table(low.replace('<td', '<td style="width: 20%"'))],
    [
      'a look of its own',
      table(low).replace('<table', '<table data-striped="true"'),
    ],
    ['<br>', table(low.replace('low', 'low<br/>water'))],
    ['no header row', table(low).replace(head, '')],
  ])('is not written in Markdown without its %s', (loss, earlier) => {
    expect(edit(earlier, inMarkdown)).toContain(loss);
    // Another table has nothing to do with it.
    expect(edit(earlier, '| A | B |\n| --- | --- |\n| c | d |')).toBe('');
  });
});

describe('the lab of a lesson', () => {
  const labOf = (markdown: string) =>
    getStoredActivities(markdown)[0] as { name: string; data: ScenarioContent };

  it('is the one that the author picked', () => {
    const { markdown, labs } = storeBlocks('Go.\n\n:::lab\n:::', {
      newId,
      lab,
    });
    expect(labs).toBe(1);
    expect(labOf(markdown)).toEqual({
      name: 'scenario',
      data: { ...lab, promptClass: false, moveOnCriteria: 'completed' },
    });
  });

  it('is empty and optional when nobody picked one', () => {
    expect(labOf(store(':::lab\n:::').markdown).data).toEqual({
      uuid: '',
      name: '',
      moveOnCriteria: 'not-applicable',
    });
  });
});
