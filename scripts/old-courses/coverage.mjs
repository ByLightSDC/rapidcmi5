import { execFileSync } from 'node:child_process';
import { admonitions } from './slides.mjs';

const block = (name) => new RegExp(`^:{3,}${name}\\b`, 'm');

/** What each block of the old editors looks like in a stored slide. */
const patterns = {
  AccordionDirectiveDescriptor: [block('accordion')],
  AccordionContentDirectiveDescriptor: [block('accordionContent')],
  AdmonitionDirectiveDescriptor: admonitions.map(block),
  FxDirectiveDescriptor: [/:fx\[/],
  ImageLabelDirectiveDescriptor: [block('imageLabel')],
  ImageTextDirectiveDescriptor: [block('imageText')],
  YoutubeDirectiveDescriptor: [/^::youtube\{/m],
  LayoutBoxDirectiveDescriptor: [block('layout')],
  StepsDirectiveDescriptor: [block('steps')],
  StepContentDirectiveDescriptor: [block('stepContent')],
  TabsDirectiveDescriptor: [block('tabs')],
  TabContentDirectiveDescriptor: [block('tabContent')],
  AnimDirectiveDescriptor: [block('anim')],
  InlineAnimDirectiveDescriptor: [/[^:]:anim\[/],
  GridContainerDirectiveDescriptor: [block('gridContainer')],
  GridCellDirectiveDescriptor: [block('grid')],
  QuotesContainerDirectiveDescriptor: [1, 2, 3, 4].map(
    (preset) => new RegExp(`^:+quotes\\{preset="${preset}"`, 'm'),
  ),
  QuotesContentDirectiveDescriptor: [block('quoteContent')],
  StatementsContainerDirectiveDescriptor: [1, 2, 3, 4].map(
    (preset) => new RegExp(`^:+statements\\{preset="${preset}"`, 'm'),
  ),
  StatementDirectiveDescriptor: [block('statement')],
};

/** Content that is not a directive, by the first release that can write it. */
const content = {
  '0.11.0': [
    /^#{6} /m,
    /^> /m,
    /^\*\*\*$/m,
    /^\* \[x\] /m,
    /^\d\. /m,
    /<u>/,
    /<sub>/,
    /<sup>/,
    /~~/,
    /<mark /,
    /<span style="color/,
    /\$a\^2/,
    /^\$\$$/m,
    /^```math/m,
    /^```python/m,
    /\[\^1\]/,
    /<table/,
    /<img /,
    /<video /,
    /<audio /,
    /^animations:/m,
  ],
  '0.16.0': [/data-striped="true"/],
  '0.28.0': [/<details>/, /<span lang=/, /^```mermaid/m, /data-caption-src=/],
};

const show = (tag, path) =>
  execFileSync('git', ['show', `${tag}:${path}`], { encoding: 'utf8' });

/**
 * Compares the blocks that the editor of a release knows with the slides that
 * were written by it, and returns what is missing.
 */
export function missingBlocks(version, slides) {
  const tag = `v${version}`;
  const editor = show(
    tag,
    'packages/rapid-cmi5/src/lib/design-tools/rapidcmi5_mdx/editors/RC5VisualEditor.tsx',
  );
  const list = editor.match(/directiveDescriptors: \[([^\]]*)\]/)[1];
  const names = list.match(/\w+Descriptor/g);

  const [file] = execFileSync(
    'git',
    ['grep', '-l', 'enum RC5ActivityTypeEnum', tag, '--', 'packages'],
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n');
  const activities = show(tag, file.slice(tag.length + 1))
    .match(/enum RC5ActivityTypeEnum \{([^}]*)\}/)[1]
    .match(/^\s*\w+(?= =)/gm)
    .map((name) => name.trim());

  const wanted = [
    ...names
      .filter((name) => name !== 'ActivityDirectiveDescriptor')
      .flatMap((name) => patterns[name] ?? [`no pattern for ${name}`]),
    ...activities.map(block),
    ...Object.entries(content)
      .filter(
        ([since]) => since.localeCompare(version, 'en', { numeric: true }) <= 0,
      )
      .flatMap(([, list]) => list),
  ];
  return wanted
    .filter(
      (pattern) =>
        typeof pattern === 'string' ||
        !slides.some((slide) => pattern.test(slide)),
    )
    .map(String);
}
