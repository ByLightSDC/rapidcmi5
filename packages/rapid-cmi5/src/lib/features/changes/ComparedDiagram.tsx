import { Button } from '@mui/material';
import { MermaidDiagram, type MermaidAlign } from '@rapid-cmi5/ui';
import { createContext, useContext, type ReactNode } from 'react';

/** One choice for the whole slide, so that both sides show their code together. */
export const DiagramCode = createContext({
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
    // Words that give a drawing something to open or to fetch.
    !/(?:^|;)[ \t]*(?:click|links?|callback)\b/m.test(text) &&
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
  const text = (
    <pre>
      <code>{code}</code>
    </pre>
  );
  return isOrdinary(code) ? (
    <MermaidDiagram code={code} align={align} fallback={text} isPicture />
  ) : (
    text
  );
}

/** A changed diagram, with the comparison of its code when the author asks. */
export function ChangedDiagram({
  drawing,
  children,
}: {
  drawing: ReactNode;
  children: ReactNode;
}) {
  const { isShown, toggle } = useContext(DiagramCode);
  return (
    <div>
      {drawing}
      <Button size="small" aria-expanded={isShown} onClick={toggle}>
        {isShown ? 'Hide code' : 'View code'}
      </Button>
      {isShown && children}
    </div>
  );
}
