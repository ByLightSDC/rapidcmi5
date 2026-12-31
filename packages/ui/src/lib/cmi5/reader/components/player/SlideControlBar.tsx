import { useCallback, useEffect, useRef, useState } from 'react';
import { Stack, useMediaQuery } from '@mui/material';
import { ToolbarButton } from '../../../../inputs/buttons/ToolButton';
import { controlSizes, learnerLayout } from '../../../../styles/theme';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';

interface SlideControlBarProps {
  main?: React.RefObject<HTMLElement>;
  /** Whether a previous slide exists. */
  canGoPrevious: boolean;
  /** Whether a next slide exists. */
  canGoNext: boolean;
  isLastSlide?: boolean;
  onPrevious: () => void;
  onNext: () => void;
  /** The motion control appears on slides with animations. */
  hasAnimations: boolean;
  isPaused: boolean;
  /** True once the sequence has finished, so the control offers replay instead. */
  isComplete: boolean;
  onTogglePause: () => void;
  onReplay: () => void;
}

/**
 * The slide controls share a single tab stop.
 *
 * The pause control exists to satisfy WCAG 2.1 SC 2.2.2 (Pause, Stop, Hide):
 * slide animations start automatically, and any that run longer than five
 * seconds must offer the user a way to pause them.
 *
 * One Tab
 * reaches the group, then Left/Right move between the buttons and Escape
 * returns focus to the slide content, so users don't tab through every button.
 * This is the standard `role="toolbar"` roving-tabindex pattern from the
 * WAI-ARIA Authoring Practices.
 */
export default function SlideControlBar({
  main,
  canGoPrevious,
  canGoNext,
  isLastSlide,
  onPrevious,
  onNext,
  hasAnimations,
  isPaused,
  isComplete,
  onTogglePause,
  onReplay,
}: SlideControlBarProps) {
  const narrow = useMediaQuery(learnerLayout.phoneWindow);
  const containerRef = useRef<HTMLDivElement>(null);
  // Index of the button holding tabindex="0" (the group's single tab stop).
  const [focusedIndex, setFocusedIndex] = useState(0);

  const buttons = [
    {
      key: 'previous',
      label: 'Previous slide',
      text: 'Previous',
      Icon: ChevronLeft,
      onClick: onPrevious,
      disabled: !canGoPrevious,
    },
    ...(hasAnimations
      ? [
          {
            key: isComplete ? 'replay' : 'pause',
            label: isComplete
              ? 'Replay animations'
              : isPaused
                ? 'Resume animations'
                : 'Pause animations',
            text: '',
            Icon: isComplete ? RotateCcw : isPaused ? Play : Pause,
            onClick: isComplete ? onReplay : onTogglePause,
            disabled: false,
          },
        ]
      : []),
    {
      key: 'next',
      label: isLastSlide ? 'Summary' : 'Next Slide',
      text: isLastSlide ? 'Summary' : 'Next',
      Icon: ChevronRight,
      onClick: onNext,
      disabled: !canGoNext,
    },
  ];

  // The roving tab stop must sit on an ENABLED button. A disabled button is not
  // focusable and is dropped from the accessibility tree, so parking the group's
  // only tabIndex={0} on one (e.g. "Previous" while on the first slide) would
  // leave the whole toolbar unreachable by keyboard.
  const firstEnabledIndex = buttons.findIndex((b) => !b.disabled);
  const activeIndex =
    !buttons[focusedIndex] || buttons[focusedIndex].disabled
      ? firstEnabledIndex
      : focusedIndex;

  useEffect(() => {
    if (activeIndex !== focusedIndex && activeIndex >= 0) {
      setFocusedIndex(activeIndex);
    }
  }, [activeIndex, focusedIndex]);

  const focusButtonAt = useCallback((index: number) => {
    const el = containerRef.current?.querySelectorAll<HTMLButtonElement>(
      'button[data-slide-control]',
    );
    el?.[index]?.focus();
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const lastIndex = buttons.length - 1;

    // Step over disabled buttons — they can't take focus, so landing on one
    // would strand the user mid-group.
    const nextEnabled = (from: number, step: number): number => {
      for (let i = 1; i <= buttons.length; i++) {
        const candidate =
          (from + step * i + buttons.length * i) % buttons.length;
        if (!buttons[candidate].disabled) return candidate;
      }
      return from;
    };
    const firstEnabled = (from: number, step: number): number => {
      for (let i = 0; i < buttons.length; i++) {
        const candidate = from + step * i;
        if (candidate < 0 || candidate > lastIndex) break;
        if (!buttons[candidate].disabled) return candidate;
      }
      return activeIndex;
    };

    let nextIndex: number | null = null;

    switch (event.key) {
      case 'ArrowRight':
        nextIndex = nextEnabled(activeIndex, 1);
        break;
      case 'ArrowLeft':
        nextIndex = nextEnabled(activeIndex, -1);
        break;
      case 'Home':
        nextIndex = firstEnabled(0, 1);
        break;
      case 'End':
        nextIndex = firstEnabled(lastIndex, -1);
        break;
      case 'Escape': {
        // Give focus back to the slide.
        event.preventDefault();
        const slide =
          main?.current ??
          containerRef.current?.parentElement?.querySelector('main');
        slide?.focus({ preventScroll: true });
        return;
      }
      default:
        return;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    setFocusedIndex(nextIndex);
    focusButtonAt(nextIndex);
  };

  return (
    <Stack
      ref={containerRef}
      role="toolbar"
      aria-label="Slide controls"
      aria-orientation="horizontal"
      direction="row"
      onKeyDown={handleKeyDown}
      sx={{
        gap: 0.5,
        alignItems: 'center',
        '& [data-slide-control]': {
          fontSize: learnerLayout.actionText,
          '&:disabled': {
            opacity: learnerLayout.disabledActionOpacity,
            color: 'var(--rc-text)',
          },
          minHeight: learnerLayout.actionHeight,
          '@media (pointer: coarse)': { minHeight: controlSizes.touch },
        },
        '& [data-slide-control="previous"]': {
          px: narrow ? 1.5 : 1.625,
          fontWeight: 500,
          minWidth: narrow ? controlSizes.touch : learnerLayout.actionWidth,
        },
        '& > :last-child': { ml: 'auto' },
        '& [data-slide-control="next"]': {
          flexDirection: 'row-reverse',
          px: narrow ? 1.5 : 2,
          '& svg': { width: controlSizes.smallIcon },
          minWidth: narrow ? controlSizes.touch : learnerLayout.actionWidth,
        },
      }}
    >
      {buttons.map(({ key, label, text, Icon, disabled, onClick }, index) => (
        <ToolbarButton
          key={key}
          data-slide-control={key}
          data-testid={`slide-control-${key}`}
          Icon={Icon}
          label={label}
          iconOnly={!text || (key === 'previous' && narrow)}
          variant={key === 'next' ? 'contained' : 'text'}
          disabled={disabled}
          tabIndex={index === activeIndex ? 0 : -1}
          onFocus={() => setFocusedIndex(index)}
          onClick={onClick}
        >
          {text}
        </ToolbarButton>
      ))}
    </Stack>
  );
}
