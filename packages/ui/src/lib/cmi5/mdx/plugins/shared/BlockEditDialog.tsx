import { $createDirectiveNode, DirectiveEditorProps } from '@mdxeditor/editor';
import type { ContainerDirective } from 'mdast-util-directive';
import { ReactElement, useState } from 'react';
import ModalDialog from '../../../../modals/ModalDialog';
import { convertMdastToMarkdown } from '../../util/conversion';

interface BlockEditDialogProps
  extends Pick<DirectiveEditorProps, 'lexicalNode' | 'parentEditor'> {
  name: 'accordion' | 'tabs' | 'steps';
  title: string;
  style?: string;
  backgroundColor?: string;
  contentWidth?: string;
  sections: ContainerDirective[];
  onClose: () => void;
  children: ReactElement;
}

export function BlockEditDialog({
  name,
  title,
  style,
  backgroundColor,
  contentWidth,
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

    const block: ContainerDirective = {
      type: 'containerDirective',
      name,
      attributes: {
        ...(name === 'steps' && { color: 'transparent' }),
        ...(style && { style }),
        ...(backgroundColor && { backgroundColor }),
        ...(contentWidth && { contentWidth }),
      },
      children: sections,
    };
    try {
      // Check that the draft can be saved before changing the slide.
      convertMdastToMarkdown(block);
      // A fresh node reloads the nested editor without reparsing the block in isolation.
      parentEditor.update(
        () => {
          lexicalNode.replace($createDirectiveNode(block));
        },
        { discrete: true },
      );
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
