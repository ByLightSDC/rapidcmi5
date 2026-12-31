import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { Play } from 'lucide-react';
import { ToolbarButton } from '@rapid-cmi5/ui';
import { SaveSlideButton } from './SaveSlideButton';

export function HeaderActions({
  compact,
  playing,
  preview,
}: {
  compact: boolean;
  playing: boolean;
  preview: () => void;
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
        disabled={playing}
        onMouseDown={(event) => event.preventDefault()}
        onClick={preview}
      />
    </>
  );
}
