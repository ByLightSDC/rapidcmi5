import { Button } from '@mui/material';
import {
  MermaidDiagram,
  reviewLayout,
  type MermaidAlign,
} from '@rapid-cmi5/ui';
import { createContext, useContext, type ReactNode } from 'react';
import { InnerBlock, type Change } from './changeMarks';

/** How a comparison shows its diagrams. Both sides show their code together. */
export const ShownDiagrams = createContext({
  /** Whether they are drawn before they scroll into view. */
  isAtOnce: false,
  isShown: false,
  toggle: (): void => undefined,
});

const kinds =
  /^(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|mindmap|timeline|journey|gitGraph)\b/;

/** Lines that the drawing library leaves out. The kind can stand below them. */
const comments = /^[^\S\n]*%%(?!\{)[^\n]+/gm;

/** The forms in which other signs than the plainest ones are drawn. */
const forms = [
  // Every visible sign outside of ASCII, except two that stand for an entity.
  /[^\p{ASCII}\p{C}ﬂ¶]/gu,
  // A line break, an arrow, <<service>>, List~Bird~ and "less than".
  /<br ?\/?>|<<\w+>>|(?<=\w)~[a-z_]\w*~|<(?=[-|=.\d ])/gi,
  // "#1" and "C#", but no entity. A colour can end its line with a semicolon.
  /#(?!\w+;)|(?<=:)#(?:[\da-f]{3}|[\da-f]{6})(?=;[ \t]*$)/gim,
  // "Eggs & more" and "R&D", but again no entity.
  /(?<= )&(?= )|(?<=\w)&(?!lt|gt|amp|quot|\w+;)(?=\w)/gi,
  // A comment, "50 %", "~10", "$5" and one slash.
  /^[ \t]*%%(?!\{)|%(?![%{])|(?<![\w~])~(?=\d)|\$(?=\d)|(?<!\/)\/(?!\/)/gm,
];

/**
 * Whether a diagram is one that a comparison draws: a common kind, made of words
 * and ordinary signs. Any other one is shown as code, because the versions of a
 * slide are compared before the author has chosen one.
 */
export function isOrdinary(code: string) {
  const text = code.replace(/\r\n?/g, '\n');
  const rest = forms.reduce((left, form) => left.replace(form, ''), text);
  return (
    kinds.test(text.replace(comments, '').trimStart()) &&
    !/[^\w\s"'()[\]{}|:;,.=+*?!>-]/.test(rest) &&
    // The code of a character that nobody sees would be drawn as a part of it.
    !/\[U\+[\dA-F]{4,}\]/.test(text) &&
    // Words that give a drawing something to open or to fetch.
    !/(?:^|;)\s*(?:click|links?|callback)\b/m.test(text) &&
    !/\b(?:url|src|image|image-set|cross-fade)\s*\(/i.test(text)
  );
}

export function ComparedDiagram({
  code,
  align,
}: {
  code: string;
  align: MermaidAlign;
}) {
  const { isAtOnce } = useContext(ShownDiagrams);
  const text = (
    <pre>
      <code>{code}</code>
    </pre>
  );
  return isOrdinary(code) ? (
    <MermaidDiagram
      code={code}
      align={align}
      fallback={text}
      isPicture
      isAtOnce={isAtOnce}
    />
  ) : (
    text
  );
}

/** The drawings of a changed diagram, with its compared code when the author asks. */
export function ChangedDiagram({
  change,
  before,
  after,
  children,
}: {
  change: Change;
  before?: ReactNode;
  after?: ReactNode;
  children: ReactNode;
}) {
  const { isShown, toggle } = useContext(ShownDiagrams);
  return (
    <div data-diagram>
      {before && (
        <InnerBlock kind="removed" change={change}>
          {before}
        </InnerBlock>
      )}
      {after && (
        <InnerBlock kind="added" change={change}>
          {after}
        </InnerBlock>
      )}
      <Button
        size="small"
        aria-expanded={isShown}
        sx={reviewLayout.diagramAction}
        onClick={toggle}
      >
        {isShown ? 'Hide code' : 'View code'}
      </Button>
      {isShown && children}
    </div>
  );
}
