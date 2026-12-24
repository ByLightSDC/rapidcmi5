import {
  Component,
  createContext,
  PropsWithChildren,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import type { DirectiveEditorProps, directivesPlugin } from '@mdxeditor/editor';
import { useSelector } from 'react-redux';
import { logger } from '../../debug';
import { courseAUProgressSel } from '../../redux/auReducer';
import { activeTabSel } from '../../redux/navigationReducer';
import {
  blocksCompletion,
  storedProgressState,
  subscribeToStoredProgress,
} from '../../utils/CourseAUProgressHelpers';

// MDX node positions refer to the text actually imported into this editor.
export const SlideMarkdown = createContext('');

type Block = DirectiveEditorProps['mdastNode'];
type Reason =
  | 'block'
  | 'slide'
  | 'markdown'
  | 'content'
  | 'header'
  | 'media'
  | 'activity';
type Failure = { reason: Reason; block?: Block };

export function PlaybackNotice({ reason, block }: Failure) {
  const index = useSelector(activeTabSel);
  const content = useContext(SlideMarkdown);
  const unit = useSelector(courseAUProgressSel);
  const record = useSyncExternalStore(
    subscribeToStoredProgress,
    storedProgressState,
  );
  const blocked = useMemo(() => {
    const slide = unit?.courseStructure.slides[index];
    if (!unit || !slide || reason === 'header' || reason === 'media')
      return false;
    const range = block?.position;
    // The first line starts at the directive, but later lines keep list indentation.
    const indent = ' '.repeat((range?.start.column ?? 1) - 1);
    const part = range
      ? content
          .slice(range.start.offset, range.end.offset)
          .replaceAll('\n' + indent, '\n')
      : undefined;
    return blocksCompletion(unit, slide.slideGuid, part);
  }, [unit, index, reason, block, content]);

  useEffect(() => {
    // The Markdown engine includes the original source in its diagnostic.
    logger.error(
      'Could not display slide content',
      { slide: index + 1, reason },
      'auManager',
    );
  }, [index, reason]);

  return (
    <span role="status" aria-busy={blocked && record === 'pending'}>
      This part of the slide could not be shown.
      {blocked &&
        record === 'known' &&
        ' You cannot complete this lesson until it is repaired.'}
    </span>
  );
}

export class PlaybackBoundary extends Component<PropsWithChildren<Failure>> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    const { children, reason, block } = this.props;
    return this.state.failed ? (
      <PlaybackNotice reason={reason} block={block} />
    ) : (
      children
    );
  }
}

type Descriptors = NonNullable<
  Parameters<typeof directivesPlugin>[0]
>['directiveDescriptors'];

export function guardDirectives(descriptors: Descriptors): Descriptors {
  return descriptors.map(({ Editor, ...descriptor }) => ({
    ...descriptor,
    Editor: (props: DirectiveEditorProps) => (
      <PlaybackBoundary reason="block" block={props.mdastNode}>
        <Editor {...props} />
      </PlaybackBoundary>
    ),
  }));
}
