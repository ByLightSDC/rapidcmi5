import { useState } from 'react';
import { Box, Button, IconButton, Paper, Typography } from '@mui/material';
import type { Meta, StoryObj } from '@storybook/react-webpack5';
import { CircleUserRound, Info, ListChecks } from 'lucide-react';
import { RapidCmi5Icon, RapidCmi5Title } from '@rapid-cmi5/ui';
import PlayerFrame, { PlayerFrameProps } from './PlayerFrame';
import SlideControlBar from '../player/SlideControlBar';
import type { SlideEntry } from './ContentsList';

const noop = () => undefined;

const slides: SlideEntry[] = [
  { title: 'Welcome', result: 'passed' },
  { title: 'How packets find their way', result: 'passed' },
  { title: 'Addresses and subnets' },
  { title: 'Check your understanding', result: 'failed' },
  { title: 'Build a small network' },
  { title: 'Summary' },
];

interface StoryArgs
  extends Pick<
    PlayerFrameProps,
    'lessonTitle' | 'slides' | 'progress' | 'saveStatus' | 'visitNotice'
  > {
  startIndex: number;
  hasDock?: boolean;
  /** A made-up console over the whole window. */
  hasCover?: boolean;
  /** A made-up header of a team exercise at the top of the slide. */
  hasScenario?: boolean;
}

function Lesson({
  startIndex,
  hasDock,
  hasCover,
  hasScenario,
  ...frame
}: StoryArgs) {
  const [activeIndex, setActiveIndex] = useState(startIndex);
  const [isDockOpen, setIsDockOpen] = useState(Boolean(hasDock));
  const [isCovered, setIsCovered] = useState(Boolean(hasCover));
  const slide = frame.slides[activeIndex];

  return (
    <Box sx={{ display: 'flex', height: '100dvh' }}>
      <PlayerFrame
        {...frame}
        activeIndex={activeIndex}
        onSelect={setActiveIndex}
        isCovered={isCovered}
        logo={
          <>
            <RapidCmi5Icon />
            <RapidCmi5Title textShouldContrast />
          </>
        }
        tools={
          <IconButton aria-label="Autograders">
            <ListChecks size={20} />
          </IconButton>
        }
        infoTools={
          <>
            <IconButton aria-label="Student Information">
              <CircleUserRound size={20} />
            </IconButton>
            <IconButton aria-label="About RapidCMI5">
              <Info size={20} />
            </IconButton>
          </>
        }
        slideControls={
          slide && (
            <SlideControlBar
              canGoPrevious={activeIndex > 0}
              canGoNext
              onPrevious={() => setActiveIndex(activeIndex - 1)}
              onNext={() => setActiveIndex(activeIndex + 1)}
              hasAnimations
              isPaused={false}
              isComplete={false}
              onTogglePause={noop}
              onReplay={noop}
            />
          )
        }
        dock={{
          label: 'Lab',
          isOpen: isDockOpen,
          onOpenChange: setIsDockOpen,
          slotRef: noop,
        }}
      >
        <Box
          component="main"
          id="main-content"
          tabIndex={-1}
          sx={{
            width: 'min(796px, 100% - 48px)',
            marginInline: 'auto',
            paddingBlock: '35px 70px',
          }}
        >
          {hasScenario && (
            <Paper
              variant="outlined"
              sx={{ padding: 2, marginBottom: 3, overflowWrap: 'anywhere' }}
            >
              <Typography sx={{ fontWeight: 600 }}>
                Team exercise: Small office network
              </Typography>
              <Button size="small">Show Clock</Button>
              <Button size="small">Consoles</Button>
              <Button size="small">AutoGraders</Button>
            </Paper>
          )}
          <Typography variant="h4" component="h1" gutterBottom>
            {slide ? slide.title : 'You have reached the end'}
          </Typography>
          {Array.from({ length: 8 }, (_, index) => (
            <Typography key={index} sx={{ marginBottom: 2 }}>
              A packet carries the address of its sender and of its receiver.
              Each router on the way reads the address and picks the next hop.
            </Typography>
          ))}
          <Paper sx={{ position: 'relative', padding: 3 }}>
            <Typography gutterBottom>Which part names the network?</Typography>
            <Button variant="contained">Check answer</Button>
          </Paper>
        </Box>
      </PlayerFrame>
      {isCovered && (
        <Box
          role="region"
          aria-label="Console"
          sx={{
            position: 'fixed',
            inset: 0,
            zIndex: 'modal',
            padding: 2,
            backgroundColor: 'background.default',
          }}
        >
          <Button onClick={() => setIsCovered(false)}>
            Back to the lesson
          </Button>
        </Box>
      )}
    </Box>
  );
}

const meta: Meta<typeof Lesson> = {
  title: 'Player/Player frame',
  component: Lesson,
  args: {
    lessonTitle: 'Network foundations',
    slides,
    startIndex: 2,
    progress: 33,
  },
};

export default meta;

type Story = StoryObj<typeof Lesson>;

export const InProgress: Story = {};

export const PassedSlide: Story = { args: { startIndex: 1 } };

export const LockedSlides: Story = {
  args: {
    slides: slides.map((slide, index) =>
      index > 3
        ? { ...slide, lockedReason: 'Pass the questions on slide 4 first.' }
        : slide,
    ),
  },
};

export const NotSaved: Story = {
  args: {
    saveStatus: {
      text: 'Progress not confirmed. Your earlier progress is not loaded, so you may have to repeat new work.',
      isWarning: true,
    },
  },
};

export const SavedAgain: Story = {
  args: {
    saveStatus: {
      text: 'Saved again: your completion and scores are saved. You may have to enter your answers again.',
    },
  },
};

export const TestMode: Story = {
  args: {
    visitNotice:
      'This is a test. Nothing is saved, and a reload starts from the beginning.',
  },
};

export const TeamExercise: Story = { args: { hasScenario: true } };

export const WithDock: Story = { args: { hasDock: true } };

export const CoveredByConsole: Story = {
  args: { hasDock: true, hasCover: true },
};

export const ExitPage: Story = {
  args: { startIndex: slides.length, progress: 100 },
};

export const LongLesson: Story = {
  args: {
    lessonTitle:
      'Network foundations for administrators who look after several offices',
    slides: Array.from({ length: 40 }, (_, index) => ({
      title:
        index % 5 === 0
          ? 'A long slide title that explains in detail what happens to a packet between two offices'
          : `Slide about topic ${index + 1}`,
      result: index < 20 ? ('passed' as const) : undefined,
    })),
    startIndex: 30,
    progress: 50,
    saveStatus: {
      text: 'Progress not confirmed. You may have to repeat your last steps.',
      isWarning: true,
    },
    visitNotice:
      'This is a test. Nothing is saved, and a reload starts from the beginning.',
  },
};
