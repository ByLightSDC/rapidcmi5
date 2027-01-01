import {
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { styled } from '@mui/material/styles';
import { changeLayout } from '../../styles/theme/changes';

/** Different words belong to two versions of which neither is the older one. */
export type ChangeKind = 'added' | 'removed' | 'different';

const names: Record<ChangeKind, string> = {
  added: 'Added',
  removed: 'Removed',
  different: 'Different',
};

const Spoken = styled('span')(changeLayout.spoken);
const Label = styled('span')(changeLayout.label);
const words = {
  added: styled('mark')(changeLayout.mark, changeLayout.added),
  removed: styled('del')(changeLayout.mark, changeLayout.removed),
  different: styled('mark')(changeLayout.mark, changeLayout.different),
};
const lines = {
  added: styled('div')(changeLayout.block, changeLayout.line.added),
  removed: styled('div')(changeLayout.block, changeLayout.line.removed),
  different: styled('div')(changeLayout.block, changeLayout.line.different),
  moved: styled('div')(changeLayout.block, changeLayout.line.moved),
};

export interface ChangeTarget {
  /** Several marks with the same number are one change. */
  number?: number;
  isCurrent?: boolean;
  /** Called for a click, and for Enter or Space when the mark takes the focus. */
  onSelect?: (event: MouseEvent | KeyboardEvent) => void;
}

function targetProps(
  { number, isCurrent, onSelect }: ChangeTarget,
  takesFocus: boolean,
): HTMLAttributes<HTMLElement> & Record<`data-${string}`, unknown> {
  return {
    'data-change': number,
    'data-current': isCurrent || undefined,
    onClick: onSelect,
    ...(onSelect &&
      takesFocus && {
        role: 'button',
        tabIndex: 0,
        onKeyDown: (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          onSelect(event);
        },
      }),
  };
}

/** Changed words in a text. A replaced word is two marks of one change. */
export function ChangeMark({
  kind,
  name = names[kind],
  takesFocus = true,
  children,
  ...target
}: ChangeTarget & {
  kind: ChangeKind;
  /** What a screen reader says before the words, when it is not the kind. */
  name?: string;
  /** False for all marks of a change but one, so that Tab stops there once. */
  takesFocus?: boolean;
  children: ReactNode;
}) {
  const Words = words[kind];
  return (
    <Words {...targetProps(target, takesFocus)}>
      <Spoken data-spoken>{name} </Spoken>
      {children}
    </Words>
  );
}

/** Says what happened to a block that has no words to mark, such as a picture. */
export function ChangeLabel({
  takesFocus = true,
  children,
  ...target
}: ChangeTarget & { takesFocus?: boolean; children: ReactNode }) {
  return (
    <Label data-spoken {...targetProps(target, takesFocus)}>
      {children}
    </Label>
  );
}

/** A block with the thin line that shows from afar where something changed. */
export function ChangedBlock({
  kind,
  children,
}: {
  kind: ChangeKind | 'moved';
  children: ReactNode;
}) {
  const Line = lines[kind];
  return <Line data-change-line={kind}>{children}</Line>;
}
