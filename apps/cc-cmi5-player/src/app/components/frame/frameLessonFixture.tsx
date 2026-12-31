import { ReactNode, useState } from 'react';
import { useSelector } from 'react-redux';
import { mount } from '../../bugCases/playbackFixture';
import { auJsonSel } from '../../redux/auReducer';
import { activeTabSel, setActiveTab } from '../../redux/navigationReducer';
import { store } from '../../redux/store';
import RC5Player from '../player/RC5Player';
import { PlayerFrame } from '@rapid-cmi5/ui/reader';

const Lab = ({ children }: { children: ReactNode }) => <div>{children}</div>;
let setHasLab: (hasLab: boolean) => void;

/** The real lesson in the frame. A lab that arrives stands around the slide. */
function FramedLesson() {
  const [hasLab, changeLab] = useState(false);
  setHasLab = changeLab;
  const slides = useSelector(auJsonSel)?.slides ?? [];
  const activeIndex = useSelector(activeTabSel);
  return (
    <PlayerFrame
      lessonTitle="Lakes"
      slides={slides.map(({ slideTitle }) => ({ title: slideTitle }))}
      activeIndex={activeIndex}
      progress={0}
      onSelect={(index) => store.dispatch(setActiveTab(index))}
    >
      {hasLab ? (
        <Lab>
          <RC5Player />
        </Lab>
      ) : (
        <RC5Player />
      )}
    </PlayerFrame>
  );
}

export const openFramedLesson = (container: HTMLElement) =>
  mount(container, 'test', FramedLesson);
export const openLesson = (container: HTMLElement) => mount(container, 'test');
export const bringLab = () => setHasLab(true);
