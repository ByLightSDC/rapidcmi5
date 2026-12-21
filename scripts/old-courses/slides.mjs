/**
 * The Markdown that is typed into the source view of the old editors.
 * All of it is invented. A slide with `since` is left out of older releases,
 * and `route` says how it is stored:
 *   saved   the text is typed in the source view, shown as rich text, changed
 *           and saved, so the old serializer writes the file (the default)
 *   source  the text is saved from the source view, so it is stored as typed,
 *           or as `stored` gives where the release rewrites a part of it
 */
const fence = (language, text) => `\`\`\`${language}\n${text}\n\`\`\``;

/** An activity block, with its settings as JSON the way the editor has them. */
const activity = (name, settings, attributes = '') =>
  `:::${name}${attributes}\n${fence('json', JSON.stringify(settings, null, 1))}\n:::`;

const slide = (title, body, options = {}) => ({
  text: `# ${title}\n\n${body}\n`,
  route: 'saved',
  ...options,
});

const image = (id, attributes = '') =>
  `<img${attributes} alt="A check pattern" id="${id}" src="./Assets/Images/pattern.png" />`;

export const admonitions = [
  'abstract',
  'bug',
  'danger',
  'example',
  'failure',
  'info',
  'note',
  'question',
  'quote',
  'success',
  'tip',
  'warning',
];

/**
 * The forms of every release write an empty `correctAnswer` for the question
 * types whose answers are options, and the current reader requires it.
 */
const question = (id, type, text, typeAttributes) => ({
  cmi5QuestionId: id,
  question: text,
  type,
  typeAttributes,
});

const option = (text, correct = false) => ({ text, correct });

const choice = (id, shuffleAnswers = true, grading = 'exact') =>
  question(id, 'multipleChoice', 'Which bird swims under water?', {
    correctAnswer: '',
    grading,
    shuffleAnswers,
    options: [option('Penguin', true), option('Swift'), option('Wren')],
  });

const free = (id, grading = 'exact') =>
  question(id, 'freeResponse', 'Name the sense a kiwi hunts with.', {
    grading,
    correctAnswer: 'Smell',
  });

const quiz = (id, questions, settings = {}) =>
  activity('quiz', {
    cmi5QuizId: id,
    title: 'Check yourself',
    completionRequired: 'attempted',
    moveOnCriteria: 'completed',
    passingScore: 80,
    questions,
    ...settings,
  });

export const text = [
  slide(
    'Headings',
    [2, 3, 4, 5, 6]
      .map((level) => `${'#'.repeat(level)} Level ${level}\n\nText.`)
      .join('\n\n'),
  ),
  slide(
    'Lists',
    '* star one\n* star two\n  * inner star\n\nBetween.\n\n- dash one\n- dash two\n\n1. first\n2. second\n   1. inner first\n\n- [ ] open task\n- [x] done task',
  ),
  slide(
    'Dashes as typed',
    '- dash one\n- dash two\n\n__strong__ and _emphasis_ with other marks.\n\nTwo spaces  \nbreak a line.\n\n***\n\nSetext heading\n--------------\n\nText.',
    { route: 'source' },
  ),
  slide(
    'Marks',
    '**bold** *italic* ***both*** <u>under</u> ~~strike~~ `code` H<sub>2</sub>O and x<sup>2</sup>.\n\n<mark style="background-color: #ffff00">high</mark> and <span style="color: #aa0000">red</span>.',
  ),
  slide('Language', 'A <span lang="fr">petit oiseau</span> sings.', {
    since: '0.28.0',
  }),
  slide(
    'Quote and divider',
    '> A quote with **bold** text.\n>\n> Second paragraph.\n\n***\n\nAfter the divider.',
  ),
  slide(
    'Links',
    'See [the guide](https://example.com/guide "Guide title") or [mail](mailto:author@example.com).\n\n[Site][site] is a reference link.\n\n[site]: https://example.com "Site"',
  ),
  slide(
    'Text effects',
    [
      'underline',
      'box',
      'circle',
      'highlight',
      'strike-through',
      'crossed-off',
      'bracket',
    ]
      .map((type) => `A :fx[${type}]{type="${type}" color="#aa0000"} word.`)
      .join('\n\n'),
  ),
  slide(
    'Code',
    [
      fence('python', 'def add(a, b):\n    return a + b  # <keep> & "this"'),
      fence('js', "const text = 'one';"),
      fence('', 'no language'),
    ].join('\n\n'),
  ),
  slide(
    'Mermaid',
    fence('mermaid', 'flowchart LR\n  Egg --> Chick\n  Chick --> Bird'),
    { since: '0.28.0' },
  ),
  slide(
    'Math',
    `Inline $a^2 + b^2$ here.\n\n$$\n\\frac{a}{b}\n$$\n\n${fence('math', 'x = \\sqrt{y}')}`,
  ),
  slide(
    'Footnotes',
    'Birds have hollow bones.[^1] Some do not.[^note]\n\n[^1]: Most of them.\n\n[^note]: Penguins have dense bones.',
  ),
  slide(
    'Raw HTML',
    '<details><summary>More</summary><p>Hidden text</p></details>\n\nPress <kbd>Ctrl</kbd> now.<br />Next line.\n\n<iframe src="https://example.com/embed" title="Frame" width="300" height="100"></iframe>',
  ),
  slide(
    'Table as Markdown',
    '| Bird | Size | Song |\n| :--- | :---: | ---: |\n| Wren | small | **loud** |\n| `Rook` | large |  |',
  ),
];

const admonition = (type, attributes, body = `Text of the ${type} box.`) =>
  `:::${type}{${attributes}}\n${body}\n:::`;

export const containers = [
  ...[admonitions.slice(0, 6), admonitions.slice(6)].map((types, index) =>
    slide(
      `Admonitions ${index + 1}`,
      types
        .map((type, at) =>
          admonition(
            type,
            `title="A ${type}" collapse="${at % 2 ? 'closed' : 'open'}"`,
          ),
        )
        .join('\n\n'),
    ),
  ),
  slide(
    'Admonition options',
    [
      admonition('note', 'title="Small" contentWidth="small"'),
      admonition('tip', 'title="Medium" contentWidth="medium"'),
      admonition('info', 'title="Large" contentWidth="large"'),
      admonition('warning', 'title="Coloured" backgroundColor="#dde6f5"'),
      ':::note\nNo attributes at all.\n:::',
    ].join('\n\n'),
  ),
  slide(
    'Accordion',
    '::::accordion{style="margin: 4px;" contentWidth="medium"}\n:::accordionContent{title="Wing"}\nFeathers.\n:::\n\n:::accordionContent{title="Beak: \\"hard\\" & light"}\nKeratin.\n:::\n::::',
  ),
  slide(
    'Tabs',
    '::::tabs{style="margin: 4px;"}\n:::tabContent{title="Day"}\nHawks.\n:::\n\n:::tabContent{title="Night"}\nOwls.\n:::\n::::',
  ),
  slide(
    'Steps',
    '::::steps{style="margin: 4px;"}\n:::stepContent{title="Look"}\nFind the bird.\n:::\n\n:::stepContent{title="Note"}\nWrite it down.\n:::\n\n:::stepContent{title="Share"}\nTell others.\n:::\n::::',
  ),
  ...[1, 2, 3, 4].map((columns) =>
    slide(
      `Grid with ${columns}`,
      `::::gridContainer{style="margin: 4px;"}\n${Array.from(
        { length: columns },
        (_, index) => `:::grid\nCell ${index + 1}\n:::`,
      ).join('\n\n')}\n::::`,
    ),
  ),
  slide(
    'Layout box',
    ['flex-start', 'center', 'flex-end']
      .map(
        (side) =>
          `:::layout{justifyContent="${side}" alignItems="${side}"}\nBox at ${side}.\n:::`,
      )
      .join('\n\n'),
  ),
  ...[1, 2, 3, 4].flatMap((preset) => [
    slide(
      `Quotes ${preset}`,
      `::::quotes{preset="${preset}" style="margin: 4px;"}\n:::quoteContent{author="A keeper" avatar="./Assets/Images/portrait.png"}\nWatch first, then write.\n:::\n::::`,
      { since: '0.16.0' },
    ),
    slide(
      `Statements ${preset}`,
      `::::statements{preset="${preset}"}\n:::statement\nEvery bird has **one** good hour.\n:::\n::::`,
      { since: '0.16.0' },
    ),
  ]),
];

const effect = (order, settings) =>
  [
    `  - id: anim_${order}`,
    `    order: ${order}`,
    `    targetNodeKey: "${order}"`,
    `    directiveId: anim_block_${order}`,
    ...Object.entries({
      duration: 0.5,
      delay: 0,
      enabled: true,
      ...settings,
    }).map(([key, value]) => `    ${key}: ${value}`),
  ].join('\n');

export const nested = [
  slide(
    'Tabs with blocks',
    `:::::tabs{style="margin: 4px;"}\n::::tabContent{title="List"}\n${admonition('tip', 'title="Inside" collapse="open"', '- one\n- two\n  1. inner')}\n::::\n\n::::tabContent{title="Code"}\n${fence('python', 'print("nested")')}\n::::\n\n::::tabContent{title="Image"}\n${image('nested-image')}\n::::\n:::::`,
  ),
  slide(
    'Accordion with blocks',
    `:::::accordion{style="margin: 4px;"}\n::::accordionContent{title="Table"}\n<table class="rc5-table"><thead><tr><th>Bird</th></tr></thead><tbody><tr><td><code>wren</code></td></tr></tbody></table>\n::::\n\n::::accordionContent{title="Quote"}\n> Quoted text\n\n${admonition('danger', 'title="Loud"')}\n::::\n:::::`,
  ),
  slide(
    'Grid with blocks',
    `:::::gridContainer{style="margin: 4px;"}\n::::grid\n### Left\n\n${admonition('example', 'title="Example" collapse="closed"')}\n::::\n\n::::grid\n### Right\n\n1. first\n2. second\n::::\n:::::`,
  ),
  slide(
    'Steps with blocks',
    `:::::steps{style="margin: 4px;"}\n::::stepContent{title="Read"}\n${admonition('info', 'title="Read this" contentWidth="small"')}\n::::\n\n::::stepContent{title="Do"}\n${fence('sh', 'echo "done"')}\n\n- [ ] check\n::::\n:::::`,
  ),
  slide(
    'Marks in containers',
    '::::gridContainer{style="margin: 4px;"}\n:::grid\n<mark style="background-color: #ffff00">high</mark> and $a^2$\n:::\n\n:::grid\n:fx[boxed]{type="box" color="#285aa0"} and ~~strike~~\n:::\n::::',
  ),
  slide(
    'Tables',
    '<table class="rc5-table"><thead><tr><th align="left">Command</th><th align="center">Use</th></tr></thead><tbody><tr><td align="left"><code>list -a</code></td><td align="center">All of <code>it</code></td></tr><tr><td align="left"><code>a | b</code></td><td align="center"></td></tr></tbody></table>\n\nBetween the tables.\n\n| Key | Value |\n| --- | --- |\n| `x` | 1 &lt; 2 |',
  ),
  // The old writers lose parts of these when they save, so they are stored
  // as typed, and the generator checks that the files hold these bytes. They
  // come before the last slide, which leaves the editor showing rich text.
  slide(
    'Table cells with breaks and images',
    '<table class="rc5-table"><thead><tr><th>Step</th><th>Picture</th></tr></thead><tbody><tr><td>First line<br />second line</td><td><img alt="A check pattern" src="./Assets/Images/pattern.png" /></td></tr></tbody></table>\n\n| Key | Value |\n| --- | --- |\n| one<br />two | ![A check pattern](./Assets/Images/pattern.png) |',
    { route: 'source' },
  ),
  // The table writer of every old release puts out a line break or an image
  // in a cell without a closing slash, as below. The current editor cannot
  // parse that, so this slide is an expected import failure.
  slide(
    'Table cells as the old releases write them',
    '<table class="rc5-table"><thead><tr><th>Step</th><th>Picture</th></tr></thead><tbody><tr><td>First line<br>\nsecond line</td><td><img src="./Assets/Images/pattern.png" alt="A check pattern"></td></tr></tbody></table>',
    {
      route: 'source',
      importFails:
        'The table writer of every old release puts out <br> and <img> without a closing slash, which the current editor cannot parse.',
    },
  ),
  slide(
    'Linked images with odd addresses',
    '[![A check pattern](./Assets/Images/pattern.png)](<https://example.com/a path/(b)?q=1&r=%22x%22>)\n\n<a href="https://example.com/a?q=1&amp;r=&quot;x&quot;" target="_blank"><img alt="A check pattern" src="./Assets/Images/pattern.png" /></a>',
    { route: 'source' },
  ),
  {
    route: 'source',
    // Every release writes the keys of an animation in its own order when it
    // saves, also from the source view, so the stored bytes are given too.
    text: `---\nanimations:\n${effect(1, { entranceEffect: 'fadeIn', trigger: 'onSlideOpen' })}\n---\n\n# Animation in a container\n\n:::::gridContainer{style="margin: 4px;"}\n::::grid\n:::anim{#anim_block_1}\nAnimated text in the left column.\n:::\n::::\n\n::::grid\nStill text in the right column.\n::::\n:::::\n`,
    stored: `---\nanimations:\n  - id: anim_1\n    order: 1\n    targetNodeKey: "1"\n    directiveId: anim_block_1\n    entranceEffect: fadeIn\n    trigger: onSlideOpen\n    duration: 0.5\n    delay: 0\n    enabled: true\n---\n\n# Animation in a container\n\n:::::gridContainer{style="margin: 4px;"}\n::::grid\n:::anim{#anim_block_1}\nAnimated text in the left column.\n:::\n::::\n\n::::grid\nStill text in the right column.\n::::\n:::::\n`,
  },
  slide(
    'A long slide',
    Array.from(
      { length: 40 },
      (_, index) =>
        `## Part ${index + 1}\n\nParagraph ${index + 1} about a bird that flew ${index + 1} times around the pond before it landed.\n\n* point one\n* point two`,
    ).join('\n\n'),
  ),
];

const animated = (title, effects, extra = '') => ({
  route: 'saved',
  text: `---\n${extra}animations:\n${effects
    .map((settings, index) => effect(index + 1, settings))
    .join('\n')}\n---\n\n# ${title}\n\n${effects
    .map(
      (settings, index) =>
        `:::anim{#anim_block_${index + 1}}\nBlock ${index + 1}, ${Object.values(settings)[0]}.\n:::`,
    )
    .join('\n\n')}\n`,
});

export const animations = [
  animated(
    'Entrances',
    ['none', 'fadeIn', 'appear', 'flyIn'].map((entranceEffect) => ({
      entranceEffect,
      trigger: 'onSlideOpen',
    })),
  ),
  animated(
    'Exits',
    ['none', 'fadeOut', 'disappear', 'flyOut'].map((exitEffect) => ({
      exitEffect,
      trigger: 'onPreviousComplete',
    })),
  ),
  animated(
    'Directions',
    ['top', 'bottom', 'left', 'right'].map((direction) => ({
      direction,
      entranceEffect: 'flyIn',
      exitEffect: 'flyOut',
      trigger: 'afterDelay',
      delay: 1.5,
    })),
  ),
  animated(
    'Other front matter',
    [{ entranceEffect: 'fadeIn', trigger: 'onSlideOpen', enabled: false }],
    'summary: "Kept: with a colon"\ntags:\n  - one\n  - two\n',
  ),
  {
    route: 'saved',
    text: `---\nanimations:\n${effect(1, { entranceEffect: 'fadeIn', trigger: 'onSlideOpen' })}\n${effect(2, { entranceEffect: 'appear', trigger: 'onPreviousComplete' })}\n---\n\n# Nested animation\n\n::::anim{#anim_block_1}\n${admonition('note', 'title="Animated box"')}\n::::\n\nWith :anim[words]{#anim_block_2} in a line.\n`,
  },
];

const moveOn = [
  'completed',
  'passed',
  'completed-and-passed',
  'not-applicable',
];

export const quizzes = [
  slide('One question', quiz('quiz-one', [choice('q1')])),
  slide(
    'Every question type',
    quiz('quiz-types', [
      free('q1'),
      question('q2', 'number', 'How many wings has a wren?', {
        grading: 'exact',
        correctAnswer: 2,
      }),
      choice('q3'),
      question('q4', 'trueFalse', 'Owls can turn their eyes.', {
        grading: 'exact',
        correctAnswer: 'False',
      }),
      question('q5', 'selectAll', 'Which of these are birds?', {
        correctAnswer: '',
        grading: 'exact',
        shuffleAnswers: true,
        options: [option('Rook', true), option('Bat'), option('Kite', true)],
      }),
      question('q6', 'matching', 'Match the following:', {
        correctAnswer: '',
        grading: 'exact',
        matching: [
          { option: 'Owl', response: 'Night' },
          { option: 'Hawk', response: 'Day' },
        ],
      }),
    ]),
  ),
  slide(
    'Fixed and ungraded',
    quiz('quiz-ungraded', [
      choice('q1', false),
      choice('q2', false, 'none'),
      free('q3', 'none'),
    ]),
  ),
  slide(
    'Many questions',
    quiz(
      'quiz-many',
      Array.from({ length: 20 }, (_, index) =>
        index % 7 === 6 ? free(`q${index + 1}`) : choice(`q${index + 1}`),
      ),
      { passingScore: 100 },
    ),
  ),
  ...moveOn.map((criteria, index) =>
    slide(
      `Move on ${criteria}`,
      quiz(`quiz-move-on-${index + 1}`, [choice('q1')], {
        completionRequired: criteria,
        moveOnCriteria: criteria,
        passingScore: index * 25,
      }),
    ),
  ),
  ...[true, false].map((shouldNumberQuestions) =>
    slide(
      `Capture the flag ${shouldNumberQuestions ? 'numbered' : 'plain'}`,
      activity(
        'ctf',
        {
          cmi5QuizId: `ctf-${shouldNumberQuestions ? 'numbered' : 'plain'}`,
          title: 'Find the feather',
          completionRequired: 'attempted',
          moveOnCriteria: 'completed-and-passed',
          passingScore: 100,
          display: { shouldNumberQuestions },
          questions: [
            question('q1', 'freeResponse', 'What is the flag?', {
              grading: 'exact',
              correctAnswer: 'FLAG{feather}',
            }),
            question('q2', 'freeResponse', 'And the second?', {
              grading: 'exact',
              correctAnswer: 'FLAG{wing}',
            }),
          ],
        },
        '{contentWidth="large"}',
      ),
    ),
  ),
  slide(
    'Code Runner',
    activity('codeRunner', {
      cmi5QuizId: 'runner-1',
      title: 'Count wings',
      description: 'Write `wings(n)` for **n** birds.',
      programmingLanguage: 'python3',
      languageVersion: '3.12.3',
      evaluator: 'assert wings(2) == 4\nprint("ok")',
      student: 'def wings(n):\n    pass',
      moveOnCriteria: 'completed',
    }),
    { since: '0.16.0' },
  ),
  slide(
    'Jobe',
    activity('jobe', {
      cmi5QuizId: 'jobe-1',
      title: 'Count wings',
      description: 'Write `wings(n)` for **n** birds.',
      evaluator: 'assert wings(2) == 4\nprint("ok")',
      student: 'def wings(n):\n    pass',
      moveOnCriteria: 'completed',
    }),
    { until: '0.11.0' },
  ),
];

export const media = [
  slide(
    'Images',
    `${image('image-sized', ' width="320" height="180"')}\n\n![Plain](./Assets/Images/pattern.png "A title")\n\n[![Linked](./Assets/Images/pattern.png)](https://example.com/picture)\n\n![Spaces](<./Assets/Images/name with spaces.png>)`,
  ),
  slide(
    'Labels on an image',
    `${image('image-labels', ' width="320" height="180"')}\n\n:::imageLabel{title="First" imageId="image-labels" x="40.5" y="60"}\nLabel text\n:::\n\n:::imageText{title="Second" imageId="image-labels" x="100" y="20"}\nText on top\n:::`,
  ),
  // The oldest release cannot attach captions, so its slide has none.
  ...[
    [' data-caption-src="./Assets/Videos/captions.vtt"', { since: '0.16.0' }],
    ['', { until: '0.11.0' }],
  ].map(([caption, versions]) =>
    slide(
      'Video and audio',
      `<video src="./Assets/Videos/clip.webm" controls="true" data-video-id="video-1" width="160" height="90" title="clip" autoplay="true" muted="true"${caption}></video>\n\n<audio src="./Assets/Audio/tone.wav" controls="true" data-audio-id="audio-1" title="tone"></audio>`,
      versions,
    ),
  ),
  slide(
    'Transcript text',
    '<audio src="./Assets/Audio/tone.wav" controls="true" data-audio-id="audio-2" title="tone" data-caption-text="The tone starts and ends."></audio>',
    { since: '0.28.0' },
  ),
  slide('YouTube', '::youtube{id="aaaaaaaaaaa"}'),
  slide(
    'Downloads',
    activity('download', {
      files: [
        { name: 'worksheet.txt', path: 'worksheet.txt', type: 'text/plain' },
        { name: 'handout.pdf', path: 'handout.pdf', type: 'application/pdf' },
      ],
    }),
  ),
];

export const lab = [
  slide(
    'Scenario',
    activity('scenario', {
      uuid: '00000000-0000-4000-8000-000000000001',
      name: 'Invented scenario',
      promptClass: false,
      defaultClassId: '',
      cmi5QuizId: 'scenario-1',
      moveOnCriteria: 'completed',
    }),
  ),
  slide(
    'Class scenario',
    activity('scenario', {
      uuid: '00000000-0000-4000-8000-000000000002',
      name: 'Invented class scenario',
      promptClass: true,
      defaultClassId: 'class-a',
      cmi5QuizId: 'scenario-2',
      moveOnCriteria: 'not-applicable',
    }),
  ),
  slide(
    'Team exercise',
    activity('consoles', {
      uuid: '00000000-0000-4000-8000-000000000003',
      name: 'Invented team exercise',
      moveOnCriteria: 'completed',
    }),
  ),
];

export const oddText = [
  slide(
    'Quotes and escapes',
    '"Double" and \'single\' and “curly”. A \\* star, a \\_ line, a \\# sign, a \\[ bracket.\n\n1 &lt; 2 & 3 > 2, AT&T, &copy; 5, a ~ b.\n\nTime 10:30, ratio 3:4, :smile: and 100%.',
  ),
  slide(
    'Stored as typed',
    '1 &lt; 2 & 3 > 2, a_b_c, 10:30, 3:4 and :smile:.\n\n+ plus one\n+ plus two\n\n~~~js\nconst tilde = true;\n~~~\n\nTrailing spaces here   \n\n\n\nThree empty lines above.',
    { route: 'source' },
  ),
  slide(
    'Unknown text directive',
    'A :mystery[word]{size="2"} in a line and :::three colons.',
  ),
  slide(
    'Unknown block',
    'Text before.\n\n:::mystery{size="2"}\nText in a block no release knows.\n:::\n\nText after.',
    { route: 'source' },
  ),
  slide(
    'Activity as a paragraph',
    ':::quiz\n{ "cmi5QuizId": "quiz-paragraph", "passingScore": 50, "questions": [] }\n:::',
    { route: 'source' },
  ),
  slide(
    'References',
    'A [full][one], a [collapsed][] and a [shortcut] link.[^ref]\n\n[one]: https://example.com/1\n\n[collapsed]: https://example.com/2 "Two"\n\n[shortcut]: https://example.com/3\n\n[^ref]: A footnote with **bold** text.\n\n    And a second paragraph.',
  ),
  slide(
    'Letters',
    'Grüße, naïve, 鳥, عصفور, 🐦 and a no\u00a0break space.\n\n## Überschrift: über & unter',
  ),
  {
    text: 'A slide without a heading.\n\nIt has two paragraphs.',
    route: 'source',
  },
  { text: '', route: 'source' },
];

export const twin = (course) => [
  slide('Welcome', `This is the ${course} course.\n\n${image('twin-image')}`),
  slide('Check', quiz(`${course}-quiz`, [choice('q1')])),
];

export const themed = (name) => [
  slide('Look', `A short line in the ${name} lesson.`),
  slide('Check', quiz(`${name}-quiz`, [choice('q1')])),
];
