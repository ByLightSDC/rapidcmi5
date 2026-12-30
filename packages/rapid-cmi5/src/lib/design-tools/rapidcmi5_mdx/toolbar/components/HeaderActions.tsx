import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { Play, Upload } from 'lucide-react';
import { ToolbarButton } from '@rapid-cmi5/ui';
import { usePublishCourse } from '../../../../state/course/usePublishCourse';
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
  const { canPublish, publishCourse } = usePublishCourse();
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
      <ToolbarButton
        variant="contained"
        Icon={Upload}
        label="Export"
        disabled={!canPublish}
        onClick={publishCourse}
      />
    </>
  );
}
