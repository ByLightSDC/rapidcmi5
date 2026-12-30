import { PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react';
import { ToolButton, ToolbarButton } from '../inputs/buttons/ToolButton';
import { useState } from 'react';
import { PanelTitle } from './PanelTitle';

export default { title: 'Workspace/Panel title', component: PanelTitle };

function Outline() {
  const [open, setOpen] = useState(true);
  const [count, setCount] = useState(0);
  return open ? (
    <section aria-labelledby="outline">
      <PanelTitle
        id="outline"
        title="Course outline"
        actions={
          <ToolbarButton
            Icon={Plus}
            label="New"
            onClick={() => setCount(count + 1)}
          />
        }
        hideButton={
          <ToolButton
            Icon={PanelLeftClose}
            compact
            label="Hide side panel"
            onClick={() => setOpen(false)}
          />
        }
      />
      <output>{count} lessons added</output>
    </section>
  ) : (
    <ToolButton
      Icon={PanelLeftOpen}
      label="Show course outline"
      onClick={() => setOpen(true)}
    />
  );
}

export const CourseOutline = { render: () => <Outline /> };
export const ProjectFiles = { args: { title: 'Project Files' } };
