import { ChangedBlock, ChangeLabel, ChangeMark } from '@rapid-cmi5/ui';
import {
  createContext,
  useContext,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';

/** One step of an author through a comparison. */
export interface Change {
  left: string;
  right: string;
  /** Names the block when all of it is new, removed or replaced. */
  part?: string;
  moved?: 'up' | 'down';
  /** How the same words look now, such as "is now bold". */
  look?: string;
  /** Names the setting whose two values these are, such as the type of a callout. */
  setting?: string;
  /** Whether most words of a changed block are the same. */
  isSimilar?: boolean;
}

interface ShownChanges {
  numbers: ReadonlyMap<Change, number>;
  current?: number;
  /** Whether both sides are versions to choose from, so that neither is the old one. */
  isChoice: boolean;
  onSelect?: (number: number, event: MouseEvent | KeyboardEvent) => void;
}

/** Which changes a comparison shows. Its marks find their number and state here. */
export const ShownChangesContext = createContext<ShownChanges>({
  numbers: new Map(),
  isChoice: false,
});

function useTarget(change: Change) {
  const { numbers, current, isChoice, onSelect } =
    useContext(ShownChangesContext);
  const number = numbers.get(change);
  return {
    isChoice,
    target: {
      number,
      isCurrent: number !== undefined && number === current,
      onSelect:
        onSelect && number !== undefined
          ? (event: MouseEvent | KeyboardEvent) => onSelect(number, event)
          : undefined,
    },
  };
}

/** Words of a change on one side. The new words take the focus for both. */
export function Marked({
  change,
  isOld = false,
  isFirst = true,
  children,
}: {
  change: Change;
  isOld?: boolean;
  /** False for each further part, so that the Tab key stops once at a change. */
  isFirst?: boolean;
  children: ReactNode;
}) {
  const { target, isChoice } = useTarget(change);
  // The old look of a word is not gone with the word.
  if (change.look && isOld && !isChoice) return <>{children}</>;
  return (
    <ChangeMark
      {...target}
      kind={isChoice ? 'different' : isOld ? 'removed' : 'added'}
      name={change.look && !isChoice ? 'Changed' : undefined}
      takesFocus={isFirst && !(isOld && change.right.trim())}
    >
      {children}
    </ChangeMark>
  );
}

/** Names a change beside its block. */
export function Named({ change, isOld }: { change: Change; isOld: boolean }) {
  const { target, isChoice } = useTarget(change);
  const { moved, left, right } = change;
  return (
    <ChangeLabel {...target} takesFocus={!(isOld && change.right.trim())}>
      {moved
        ? isChoice
          ? 'At another place'
          : moved === 'up'
            ? 'Moved up'
            : 'Moved down'
        : isChoice
          ? 'Different'
          : !isOld
            ? left && right
              ? 'Changed'
              : 'New'
            : left && right
              ? 'Before'
              : 'Removed'}
    </ChangeLabel>
  );
}

/** A changed part of a container, with a line of its own. */
export function InnerBlock({
  kind,
  change,
  children,
}: {
  kind: 'added' | 'removed';
  /** Given when the part has no words that can be marked. */
  change?: Change;
  children: ReactNode;
}) {
  const { isChoice } = useContext(ShownChangesContext);
  const content = (
    <>
      {change && <Named change={change} isOld={kind === 'removed'} />}
      {children}
    </>
  );
  if (isChoice && !change) return <div>{content}</div>;
  return (
    <ChangedBlock kind={isChoice ? 'different' : kind}>{content}</ChangedBlock>
  );
}

const short = 40;
const shorten = (text: string) => {
  const line = text.trim().replace(/\s+/g, ' ');
  return line.length > short ? line.slice(0, short - 1).trimEnd() + '…' : line;
};

/** Says how much text it is, such as a word or two sentences. */
function amountOf(text: string) {
  const words = text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
  const sentences =
    words > 2 && /[.!?…。！？]["'”’)]*$/u.test(text.trim())
      ? (text.match(/[.!?…。！？]+(?=\s|["'”’)]|$)/gu)?.length ?? 0)
      : 0;
  if (!words) return { name: 'Punctuation', isMany: false };
  if (sentences) return { name: 'sentence', isMany: sentences > 1 };
  return { name: 'word', isMany: words > 1 };
}

/** What a change is, in words. */
export function ChangeText({ change }: { change: Change }) {
  const { left, right, part, moved, look, setting, isSimilar } = change;
  if (moved) return <>Moved {moved}. The words are the same.</>;
  if (look)
    return (
      <>
        <b>{shorten(right)}</b> {look}
      </>
    );
  if (setting)
    return left && right ? (
      <>
        {setting} was changed from <b>{shorten(left)}</b> to{' '}
        <b>{shorten(right)}</b>
      </>
    ) : right ? (
      <>New {setting.toLowerCase()}</>
    ) : (
      <>{setting} was removed</>
    );
  if (part === 'spaces')
    return right.trim().includes('\n')
      ? 'Only the spaces changed in these lines'
      : 'Only the spaces changed in this line';
  const isOneLine = !left.trim().includes('\n') && !right.trim().includes('\n');
  if (left.trim() && right.trim() && (!part || (part === 'line' && isOneLine)))
    return (
      <>
        <b>{shorten(left)}</b> was changed to <b>{shorten(right)}</b>
      </>
    );
  const text = right.trim() ? right : left;
  const { name, isMany } =
    part === 'line'
      ? { name: 'line', isMany: text.trim().includes('\n') }
      : part
        ? { name: part, isMany: false }
        : amountOf(text);
  const names = isMany ? name + 's' : name;
  if (left.trim() && right.trim())
    return (
      <>
        {isMany ? 'These' : 'This'} {names} {isMany ? 'were' : 'was'}{' '}
        {!isSimilar && (name === 'paragraph' || name === 'heading')
          ? 'rewritten'
          : 'changed'}
        {left === right && '. The words are the same'}
      </>
    );
  if (name === 'Punctuation')
    return right.trim() ? 'New punctuation' : 'Punctuation was removed';
  return right.trim() ? (
    <>New {names}</>
  ) : (
    <>
      {isMany ? 'These' : 'This'} {names} {isMany ? 'were' : 'was'} removed
    </>
  );
}
