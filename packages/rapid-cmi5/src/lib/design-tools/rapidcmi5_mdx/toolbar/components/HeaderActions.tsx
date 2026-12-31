import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { Play } from 'lucide-react';
import { ToolbarButton } from '@rapid-cmi5/ui';
import { SaveSlideButton } from './SaveSlideButton';

export function HeaderActions({
  compact,
  preview,
}: {
  compact: boolean;
  preview: (button: HTMLButtonElement) => void;
}) {
  const [editor] = useLexicalComposerContext();
  return (
    <>
      <SaveSlideButton editor={editor} iconOnly={compact} />
      <ToolbarButton
        variant="outlined"
        Icon={Play}
        label="Preview"
        iconOnly={compact}
        data-open-preview=""
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => preview(event.currentTarget)}
      />
    </>
  );
}
