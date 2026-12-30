import { controlSizes, learnerLayout } from '@rapid-cmi5/ui';
import type { HTMLAttributes, KeyboardEventHandler, RefObject } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import {
  ArrowLeft,
  Ellipsis,
  GripVertical,
  ListChecks,
  Maximize2,
  Minimize2,
  PanelRight,
  createLucideIcon,
  X,
} from 'lucide-react';
import { LabIconButton, LabTextButton, lowWindow, smallBar } from './LabButton';
import type { LabTasks, LabView } from './labTypes';

const FloatConsole = createLucideIcon('FloatConsole', [
  ['path', { d: 'M3 16V4h16v4 M8 10h13v11H8z M11 13h7', key: 'windows' }],
]);

interface LabHeaderProps {
  title: string;
  /** What the learner sees now. A narrow window is `full` whatever was chosen. */
  view: LabView;
  narrow: boolean;
  fullScreen: boolean;
  restoresTo: 'docked' | 'floating';
  onViewChange: (view: LabView) => void;
  onBack: () => void;
  /** The machine that Close ends. */
  closes: string;
  closeLabel: string;
  onClose: () => void;
  tasks?: LabTasks;
  tasksOpen: boolean;
  onTasksToggle: () => void;
  optionsButton: RefObject<HTMLButtonElement>;
  optionsOpen: boolean;
  onOptionsToggle: () => void;
  onOptionsKeyDown: KeyboardEventHandler<HTMLElement>;
  /** The handlers that move a floating window. */
  drag?: Pick<
    HTMLAttributes<HTMLElement>,
    'onPointerDown' | 'onPointerMove' | 'onLostPointerCapture'
  >;
  onMoveKeyDown: KeyboardEventHandler<HTMLElement>;
}

const gripMark = { 'data-lab-grip': '' };

export function LabHeader({
  title,
  view,
  narrow,
  fullScreen,
  restoresTo,
  onViewChange,
  onBack,
  closes,
  closeLabel,
  onClose,
  tasks,
  tasksOpen,
  onTasksToggle,
  optionsButton,
  optionsOpen,
  onOptionsToggle,
  onOptionsKeyDown,
  drag,
  onMoveKeyDown,
}: LabHeaderProps) {
  const inTab = view === 'tab';
  const canPlace = !inTab && !narrow && !fullScreen;
  const floating = view === 'floating';
  return (
    <Box
      {...drag}
      onPointerDown={(event) => {
        const pressed =
          event.target instanceof Element
            ? event.target.closest('button')
            : null;
        if (pressed && !pressed.matches('[data-lab-grip]')) return;
        drag?.onPointerDown?.(event);
      }}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        minHeight: 54,
        paddingInlineStart: drag ? 0.5 : 2.25,
        paddingInlineEnd: 1.5,
        backgroundColor: 'background.paper',
        ...(drag && {
          cursor: 'move',
          touchAction: 'none',
          userSelect: 'none',
        }),
        [smallBar]: { gap: 0, paddingInlineStart: drag ? 0 : 1 },
        [lowWindow]: { minHeight: 42 },
      }}
    >
      {drag && (
        <LabIconButton
          {...gripMark}
          label="Move console with arrow keys"
          Icon={GripVertical}
          onKeyDown={onMoveKeyDown}
          sx={{
            minWidth: 24,
            paddingInline: 0,
            color: 'text.secondary',
            cursor: 'move',
          }}
        />
      )}
      {narrow && !inTab && !fullScreen && (
        <LabTextButton
          aria-label="Back to the lesson"
          onClick={onBack}
          sx={{
            '& .lab-short': { display: 'none' },
            [smallBar]: {
              '& .lab-long': { display: 'none' },
              '& .lab-short': { display: 'inline' },
            },
          }}
        >
          <ArrowLeft size={controlSizes.smallIcon} />
          <span className="lab-long">Back to the lesson</span>
          <span className="lab-short">Lesson</span>
        </LabTextButton>
      )}
      <Typography
        component="h2"
        variant="h6"
        title={title}
        sx={{
          flex: 1,
          minWidth: 0,
          fontSize: controlSizes.smallIcon,
          lineHeight: learnerLayout.lab.windowLeading,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {title}
      </Typography>
      {tasks && (
        <LabTextButton
          aria-label={`Autograders, ${tasks.done} of ${tasks.total} done`}
          aria-expanded={tasksOpen}
          title="Autograders"
          onClick={onTasksToggle}
          sx={{ color: 'primary.main', whiteSpace: 'nowrap' }}
        >
          <ListChecks size={controlSizes.headerIcon} />
          <Box
            component="span"
            sx={{
              bgcolor: 'var(--rc-tint)',
              px: 0.75,
              borderRadius: `${learnerLayout.lab.badgeRadius}px`,
              fontSize: controlSizes.smallText,
              lineHeight: `${learnerLayout.lab.badgeHeight}px`,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {tasks.done}/{tasks.total}
          </Box>
        </LabTextButton>
      )}
      {inTab && !fullScreen && (
        <LabTextButton onClick={() => onViewChange('docked')}>
          <PanelRight size={controlSizes.smallIcon} />
          Dock
        </LabTextButton>
      )}
      {canPlace && view !== 'full' && (
        <LabIconButton
          key="float"
          label={floating ? 'Dock console' : 'Float console'}
          Icon={floating ? PanelRight : FloatConsole}
          onClick={() => onViewChange(floating ? 'docked' : 'floating')}
        />
      )}
      {canPlace && (
        <LabIconButton
          key="expand"
          label={view === 'full' ? 'Restore console' : 'Expand console'}
          Icon={view === 'full' ? Minimize2 : Maximize2}
          onClick={() => onViewChange(view === 'full' ? restoresTo : 'full')}
        />
      )}
      <LabIconButton
        ref={optionsButton}
        label="Console options"
        Icon={Ellipsis}
        aria-expanded={optionsOpen}
        onClick={onOptionsToggle}
        onKeyDown={onOptionsKeyDown}
      />
      {!inTab && !fullScreen && (
        <LabIconButton
          // Another machine gets another button, so the focus does not stay on
          // Close and the next key press does not end that machine too.
          key={closes}
          label={closeLabel}
          Icon={X}
          onClick={(event) => {
            // The rest of a double click would end the machine that comes next.
            if (event.detail <= 1) onClose();
          }}
        />
      )}
    </Box>
  );
}
