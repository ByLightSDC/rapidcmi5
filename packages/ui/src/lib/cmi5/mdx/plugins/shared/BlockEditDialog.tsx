import {
  $createDirectiveNode,
  DirectiveEditorProps,
  NESTED_EDITOR_UPDATED_COMMAND,
} from '@mdxeditor/editor';
import type { ContainerDirective } from 'mdast-util-directive';
import { gfmFootnoteToMarkdown } from 'mdast-util-gfm-footnote';
import { ReactElement, useState } from 'react';
import ModalDialog from '../../../../modals/ModalDialog';
import { convertMdastToMarkdown } from '../../util/conversion';

interface BlockEditDialogProps
  extends Pick<DirectiveEditorProps, 'lexicalNode' | 'parentEditor'> {
  block: ContainerDirective;
  title: string;
  sections: ContainerDirective[];
  onClose: () => void;
  children: ReactElement;
}

export function BlockEditDialog({
  block,
  title,
  sections,
  lexicalNode,
  parentEditor,
  onClose,
  children,
}: BlockEditDialogProps) {
  const [error, setError] = useState<string>();

  const handleAction = (index: number) => {
    if (index === 0) {
      onClose();
      return;
    }

    // The dialog edits only the sections, so everything else on the block stays.
    const edited: ContainerDirective = { ...block, children: sections };
    try {
      // Check that the draft can be saved before changing the slide.
      convertMdastToMarkdown(edited, [gfmFootnoteToMarkdown()]);
      // A fresh node reloads the nested editor without reparsing the block in isolation.
      parentEditor.update(
        () => {
          lexicalNode.replace($createDirectiveNode(edited));
        },
        { discrete: true },
      );
      // A block inside a layout box or grid reaches the slide only after this command.
      parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined);
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Could not apply changes. ${cause.message}`
          : 'Could not apply changes.',
      );
    }
  };

  return (
    <ModalDialog
      maxWidth="md"
      title={title}
      buttons={['Cancel', 'Apply']}
      dialogProps={{ open: true }}
      alertMessage={error}
      handleAction={handleAction}
    >
      {children}
    </ModalDialog>
  );
}
