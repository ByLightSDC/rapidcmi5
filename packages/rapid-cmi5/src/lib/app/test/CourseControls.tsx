import { ExportButton } from '../../design-tools/rapidcmi5_mdx/toolbar/components/ExportButton';
import { LessonDrawer } from '../../design-tools/rapidcmi5_mdx/drawers/LessonDrawer';
import { ProjectMenu } from '../ProjectMenu';
import { useCourseMenu } from '../useCourseMenu';

/** Mounts the editor controls in tests that supply their own slide and project. */
export function CourseControls() {
  const course = useCourseMenu();
  const unused = () => undefined;
  return (
    <>
      <ProjectMenu
        projectId="workshop"
        projectName="Workshop"
        course={course}
        tools={[]}
        isPressed={() => false}
        onTool={unused}
        onSettings={unused}
        onShortcuts={unused}
        onCloseProject={unused}
        onRecentProjects={unused}
        onProjectSettings={unused}
        onDeleteProject={unused}
        backupAction={null}
      />
      <ExportButton />
      <LessonDrawer />
    </>
  );
}
