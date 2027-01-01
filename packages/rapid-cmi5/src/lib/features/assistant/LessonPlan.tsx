import { useState, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import TextField from '@mui/material/TextField';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { isEqual } from 'lodash';
import {
  chatLayout,
  ModalDialog,
  ToolButton,
  ToolbarButton,
} from '@rapid-cmi5/ui';
import {
  LessonOutlineSchema,
  outlineProblems,
  type LessonOutline,
} from '@rapid-cmi5/cmi5-build-common';

export function PlanRow({
  index,
  title,
  goal,
  detail,
  onEdit,
}: {
  index: number;
  title: string;
  goal: string;
  detail?: ReactNode;
  onEdit: () => void;
}) {
  return (
    <Box sx={chatLayout.planRow}>
      <span>{index + 1}</span>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <ButtonBase onClick={onEdit}>
          {title}
          <span>{goal}</span>
        </ButtonBase>
        {detail && <Box>{detail}</Box>}
      </Box>
    </Box>
  );
}

export function PlanActions({
  changed,
  onDiscard,
  onWrite,
  disabled,
}: {
  changed: boolean;
  onDiscard: () => void;
  onWrite?: () => void;
  disabled: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <Box sx={chatLayout.choices}>
      {onWrite && (
        <Button
          variant="contained"
          size="small"
          disabled={disabled}
          onClick={onWrite}
        >
          Write it
        </Button>
      )}
      <Button
        size="small"
        variant="text"
        onClick={() => (changed ? setConfirm(true) : onDiscard())}
      >
        Discard plan
      </Button>
      {confirm && (
        <ModalDialog
          title="Discard this plan and your changes?"
          buttons={['Cancel', 'Discard']}
          dialogProps={{ open: true }}
          maxWidth="xs"
          handleAction={(index) => {
            setConfirm(false);
            if (index === 1) onDiscard();
          }}
        />
      )}
    </Box>
  );
}

interface PlanProps {
  visible: boolean;
  labName?: string;
  onDiscard: () => void;
  plan: LessonOutline;
  onEdit: (plan: LessonOutline) => void;
  onWrite: () => void;
}

export function LessonPlan({
  plan,
  labName,
  visible,
  onEdit,
  onWrite,
  onDiscard,
}: PlanProps) {
  const [editing, edit] = useState<number>();
  const [original] = useState({ plan, labName });
  if (!visible) return null;
  const { slides } = plan;
  const problems = outlineProblems(plan);
  const setSlides = (next: typeof slides) => onEdit({ ...plan, slides: next });
  const move = (from: number, to: number) => {
    const next = slides.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    setSlides(next);
    edit(to);
  };
  const field = (
    label: string,
    value: string,
    change: (value: string) => void,
    focus = false,
  ) => (
    <TextField
      label={label}
      autoFocus={focus}
      size="small"
      value={value}
      onChange={(event) => change(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'Escape') edit(undefined);
      }}
    />
  );
  return (
    <Box sx={chatLayout.turn}>
      {editing === -1 ? (
        field(
          'Lesson title',
          plan.title,
          (title) => onEdit({ ...plan, title }),
          true,
        )
      ) : (
        <ButtonBase sx={chatLayout.row} onClick={() => edit(-1)}>
          <strong>{plan.title || 'Lesson title'}</strong>
        </ButtonBase>
      )}
      {slides.map((slide, i) => {
        const patch = (part: Partial<typeof slide>) =>
          setSlides(slides.map((s, j) => (i === j ? { ...s, ...part } : s)));
        return editing === i ? (
          <Box key={i} sx={{ display: 'grid', gap: 1, py: 1 }}>
            {field(
              'Slide title',
              slide.title,
              (title) => patch({ title }),
              true,
            )}
            {field('Goal', slide.goal, (goal) => patch({ goal }))}
            <Box sx={chatLayout.choices}>
              <ToolButton
                compact
                Icon={ArrowUp}
                label="Move up"
                disabled={!i}
                onClick={() => move(i, i - 1)}
              />
              <ToolButton
                compact
                Icon={ArrowDown}
                label="Move down"
                disabled={i === slides.length - 1}
                onClick={() => move(i, i + 1)}
              />
              <ToolButton
                compact
                Icon={Trash2}
                label="Remove slide"
                onClick={() => {
                  setSlides(slides.filter((_, j) => j !== i));
                  edit(undefined);
                }}
              />
              <Button size="small" onClick={() => edit(undefined)}>
                Done
              </Button>
            </Box>
          </Box>
        ) : (
          <PlanRow
            key={i}
            index={i}
            title={slide.title || 'Slide title'}
            goal={slide.goal}
            detail={
              slide.practice && (slide.practice === 'quiz' ? 'Quiz' : 'Lab')
            }
            onEdit={() => edit(i)}
          />
        );
      })}
      <Box sx={chatLayout.choices}>
        <ToolbarButton
          Icon={Plus}
          label="Add slide"
          onClick={() => {
            setSlides([...slides, { title: '', goal: '' }]);
            edit(slides.length);
          }}
        >
          Add slide
        </ToolbarButton>
      </Box>
      <Box component="p" sx={chatLayout.hint}>
        {problems[0] || 'Nothing changes until you apply the lesson.'}
      </Box>
      <PlanActions
        changed={!isEqual(original, { plan, labName })}
        onWrite={onWrite}
        onDiscard={onDiscard}
        disabled={
          !!problems.length || !LessonOutlineSchema.safeParse(plan).success
        }
      />
    </Box>
  );
}
