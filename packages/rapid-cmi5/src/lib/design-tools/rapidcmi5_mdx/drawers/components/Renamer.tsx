import { RenameField } from '@rapid-cmi5/ui';
import type { ILessonNode } from '../../../../state/course/lessonNode';

export function Renamer({
  anchor,
  element,
  onClose,
  onSave,
  requireConfirmation,
}: {
  anchor: HTMLElement;
  requireConfirmation?: boolean;
  element: ILessonNode | null;
  onClose: () => void;
  onSave: (name: string, element: ILessonNode) => void;
}) {
  return (
    <RenameField
      anchor={anchor}
      label="Name"
      value={element?.name ?? ''}
      required
      showSave
      requireConfirmation={requireConfirmation}
      onClose={(name) => {
        if (name !== undefined && element) onSave(name, element);
        onClose();
      }}
    />
  );
}
