import { Upload } from 'lucide-react';
import { ToolbarButton } from '@rapid-cmi5/ui';
import { usePublishCourse } from '../../../../state/course/usePublishCourse';

export function ExportButton() {
  const { canPublish, publishCourse } = usePublishCourse();
  return (
    <ToolbarButton
      variant="contained"
      Icon={Upload}
      label="Export"
      disabled={!canPublish}
      onClick={publishCourse}
    />
  );
}
