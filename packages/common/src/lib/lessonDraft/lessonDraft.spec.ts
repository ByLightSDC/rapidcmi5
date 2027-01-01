import { describe, expect, it } from 'vitest';
import { toString } from 'mdast-util-to-string';
import { parseSlideMarkdown } from '../courseBuilders/courseParser';
import { blockGuide, readAgain } from './guide';
import { createLessonDraft } from './lessonDraft';
import { LessonOutlineSchema } from './outline';

const outline = {
  title: 'DNS',
  goal: 'Find out why a name does not resolve.',
  slides: [
    { title: 'A name', goal: 'What a name is.' },
    { title: 'Try it', goal: 'Practise.', practice: 'quiz' as const },
  ],
};
const quiz = ':::quiz\n### Is it?\nTrue or false: true\n:::';
const brokenQuiz = ':::quiz\n### Is it?\n- [ ] a\n- [ ] b\n:::';
const lab = { uuid: 'a-uuid', name: 'Trace it' };
const labOutline = {
  ...outline,
  slides: [{ title: 'Lab', goal: 'Do it.', practice: 'lab' as const }],
};
const begin = (options = {}) =>
  createLessonDraft({ newId: () => 'one', ...options });

describe('the draft of a lesson', () => {
  it('gives the guide once for each lesson', () => {
    const draft = begin();
    expect(draft.propose(outline).text).toContain(blockGuide);
    expect(draft.propose(outline).text).not.toContain(blockGuide);
    draft.close();
    expect(draft.current()).toBeUndefined();
    expect(draft.propose(outline).text).toContain(blockGuide);
  });

  it('refuses an outline that no lesson can have', () => {
    const [slide] = labOutline.slides;
    const draft = begin();
    const answer = draft.propose({ ...outline, slides: [slide, slide] });
    expect(answer).toEqual({
      isError: true,
      text: 'Two slides have the same title. A lesson has room for one lab.',
    });
    expect(draft.current()).toBeUndefined();
  });

  it('takes slides in any order and names those that are missing', async () => {
    const draft = begin();
    expect((await draft.write(1, 'x')).isError).toBe(true);
    draft.propose(outline);
    const first = await draft.write(2, quiz);
    expect(first.text).toContain('Slides without text: 1.');
    expect(first.isError).toBeFalsy();
    const last = await draft.write(1, '# A name\n\nText');
    expect(last.text).toContain(readAgain);
    const again = await draft.write(1, 'Text');
    expect(again.text).toContain('The lesson is complete.');
    expect(again.text).not.toContain(readAgain);
    expect(draft.current()?.slides[0].markdown).toBe('# A name\n\nText\n');
  });

  it('takes slides that come at the same time', async () => {
    const draft = begin({ check: async () => [] });
    draft.propose(outline);
    const answers = await Promise.all([
      draft.write(1, 'Text'),
      draft.write(2, quiz),
    ]);
    expect(answers[0].text).toContain('Slides without text: 2.');
    expect(answers[1].text).toContain(readAgain);
  });

  it('asks only for the slide with a fault, and gives up after two corrections', async () => {
    const draft = begin();
    draft.propose(outline);
    await draft.write(1, 'Text');
    const send = () => draft.write(2, brokenQuiz);
    const { text, isError } = await send();
    expect(isError).toBe(true);
    expect(text).toContain(
      'Slide 2 was not taken. Line 2: question 1 "Is it?" has no right answer.',
    );
    expect(text).toContain('send only this slide again');
    await send();
    expect((await send()).text).toContain(
      'Leave this slide and tell the author',
    );
    expect(draft.current()?.slides[1]).toMatchObject({
      problems: [expect.stringContaining('no right answer')],
    });
    expect(draft.current()?.slides[1].markdown).toBeUndefined();
  });

  it('keeps a good slide when its correction has a fault', async () => {
    const draft = begin();
    draft.propose(outline);
    await draft.write(2, quiz);
    expect((await draft.write(2, brokenQuiz)).isError).toBe(true);
    expect(draft.current()?.slides[1]).toMatchObject({
      markdown: expect.stringContaining('trueFalse'),
      problems: [expect.stringContaining('no right answer')],
    });
  });

  it.each([
    [1, ':::lab\n:::', 'The outline has no lab on this slide.'],
    [2, 'No quiz', 'The outline promises a quiz here.'],
    [1, '# Other\n\nText', 'The title of this slide is "A name"'],
    [1, '# A name\n\n<b>', 'Line 3: '],
    [3, 'More', 'The outline has no slide 3.'],
  ])('keeps slide %s to the outline', async (number, markdown, problem) => {
    const draft = begin({ lab });
    draft.propose(outline);
    const { text, isError } = await draft.write(number, markdown);
    expect(isError).toBe(true);
    expect(text).toContain(problem);
  });

  it.each([
    ['The <host> header', 'The <host> header'],
    [
      'Why nginx:latest is __not__ *pinned*',
      'Why nginx:latest is __not__ *pinned*',
    ],
    ['Use `ls <dir>` #', 'Use ls <dir> #'],
  ])('stores the title %s so that it reads the same', async (title, text) => {
    const draft = begin();
    draft.propose({ ...outline, slides: [{ title, goal: 'Read it.' }] });
    expect((await draft.write(1, 'Text')).isError).toBeFalsy();
    const root = parseSlideMarkdown(draft.current()?.slides[0].markdown ?? '');
    expect(root?.children[0].type).toBe('heading');
    expect(toString(root?.children[0])).toBe(text);
  });

  it('keeps the indentation of code at the beginning of a slide', async () => {
    const draft = begin();
    draft.propose(outline);
    await draft.write(1, '# A name\n\n    ls -l\n');
    expect(draft.current()?.slides[0].markdown).toBe('# A name\n\n    ls -l\n');
  });

  it('refuses a title of two lines', () => {
    expect(
      LessonOutlineSchema.safeParse({ ...outline, title: 'One\nTwo' }).success,
    ).toBe(false);
  });

  it('keeps finished slides in a new outline while their title stays', async () => {
    const draft = begin();
    draft.propose(outline);
    await draft.write(1, 'Text');
    await draft.write(2, quiz);
    const [first, second] = outline.slides;
    const { text } = draft.propose({
      ...outline,
      slides: [
        { title: 'New', goal: 'More.' },
        { ...first, goal: 'Another goal.' },
        { ...second, practice: undefined },
      ],
    });
    expect(text).toContain('Slides without text: 1, 3.');
    expect(draft.current()?.slides.map(({ markdown }) => markdown)).toEqual([
      undefined,
      '# A name\n\nText\n',
      undefined,
    ]);
  });

  it('begins another lesson only after the author applied or declined this one', async () => {
    const draft = begin();
    const other = {
      ...outline,
      title: 'Mail',
      slides: [outline.slides[0], { title: 'A letter', goal: 'What it is.' }],
    };
    draft.propose(outline);
    await draft.write(1, 'Text');
    const refused = draft.propose(other);
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('"DNS"');
    expect(draft.current()?.slides[0].markdown).toContain('Text');
    draft.close();
    expect(draft.propose(other).isError).toBeFalsy();
  });

  it('counts the latest text of a slide and of an outline while the app checks', async () => {
    const waiting: (() => void)[] = [];
    const draft = begin({
      check: () =>
        new Promise<string[]>((resolve) => waiting.push(() => resolve([]))),
    });
    draft.propose(outline);
    const early = draft.write(1, 'Early');
    const later = draft.write(1, 'Later');
    waiting[1]();
    await later;
    waiting[0]();
    await early;
    expect(draft.current()?.slides[0].markdown).toContain('Later');

    const late = draft.write(2, quiz);
    draft.propose(outline);
    waiting[2]();
    const { text, isError } = await late;
    expect(isError).toBe(true);
    expect(text).not.toContain(readAgain);
    expect(draft.current()?.slides[1].markdown).toBeUndefined();
  });

  it('lets the app refuse a slide with checks of its own', async () => {
    const draft = begin({ check: async () => ['The editor cannot show it.'] });
    draft.propose(outline);
    const { text } = await draft.write(1, 'Text');
    expect(text).toContain('Slide 1 was not taken. The editor cannot show it.');
  });

  it('says when the author still has to pick the lab', () => {
    const draft = begin();
    draft.propose(labOutline);
    expect(draft.current()?.isLabMissing).toBe(true);
  });

  it('takes only a lab that a search gave or the author picked', async () => {
    const picked = { ...labOutline, lab: lab.uuid };
    expect(begin({ lab }).propose(picked).isError).toBeFalsy();
    const draft = begin({
      findLabs: async () => [{ ...lab, description: 'Two\nlines' }],
    });
    expect(draft.propose(picked).isError).toBe(true);
    expect((await draft.findLabs?.('trace'))?.text).toBe(
      'a-uuid | Trace it | Two lines',
    );
    draft.propose(picked);
    await draft.write(1, ':::lab\n:::');
    expect(draft.current()?.slides[0].markdown).toContain('"name": "Trace it"');
    expect(draft.current()?.isLabMissing).toBe(false);
    draft.propose(picked);
    expect(draft.current()?.slides[0].markdown).toBeDefined();
    draft.propose(labOutline);
    expect(draft.current()?.slides[0].markdown).toBeUndefined();
    expect(begin().findLabs).toBeUndefined();
  });
});
