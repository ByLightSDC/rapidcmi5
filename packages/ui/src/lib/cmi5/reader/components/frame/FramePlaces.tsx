import { createContext, ReactNode, useContext } from 'react';
import { createPortal } from 'react-dom';

/**
 * What the player frame offers to the lesson inside it. The parts that need the
 * lesson are drawn into places of the frame. The frame therefore never has to stand
 * inside the lesson, which is mounted again when a lab arrives.
 */
export interface FramePlaces {
  /** Buttons that stay in the header at every width, such as the autograders. */
  tools: HTMLElement | null;
  headingsOpen: boolean;
  headingsDrawer: boolean;
  setHeadingsOpen: (open: boolean) => void;
  /** The previous and next buttons with the animation control. */
  slideControls: HTMLElement | null;
  /** The element that scrolls the slide. */
  slide: HTMLElement | null;
  /**
   * Says whether a console covers the whole window. The parts of the frame that it
   * hides then take no focus. They change at once, because a console that closes
   * gives the focus back before the next drawing.
   */
  setCovered: (isCovered: boolean) => void;
  /** Whether the current slide has had the focus. It stays when a lesson is mounted again. */
  hadSlideFocus: { current: boolean };
}

/** It is null where the lesson stands without the frame. */
export const FramePlacesContext = createContext<FramePlaces | null>(null);

/** Draws its children in a place of the frame. Without a frame they stay where they are. */
export function InFrame({
  place,
  children,
}: {
  place: 'tools' | 'slideControls';
  children: ReactNode;
}) {
  const frame = useContext(FramePlacesContext);
  if (!frame) return children;
  const element = frame[place];
  return element && createPortal(children, element);
}
