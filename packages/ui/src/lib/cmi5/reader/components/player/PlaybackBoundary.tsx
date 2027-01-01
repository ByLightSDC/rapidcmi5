import {
  Component,
  createContext,
  PropsWithChildren,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
} from 'react';
import type { DirectiveEditorProps, directivesPlugin } from '@mdxeditor/editor';
import { blocksCompletion } from '@rapid-cmi5/cmi5-build-common';
import { Typography } from '@mui/material';
import { useReaderSession } from '../../ReaderSession';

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
  const {
    activeTab: index,
    record,
    unit,
    onError,
    omitUnavailable,
  } = useReaderSession();
  const content = useContext(SlideMarkdown);
  const slide = unit?.courseStructure.slides[index];
  const part = useMemo(() => {
    const range = block?.position;
    // Later lines repeat quote prefixes and replace list markers with spaces.
    const start = range?.start.offset ?? 0;
    const indent = content
      .slice(content.lastIndexOf('\n', start - 1) + 1, start)
      .replaceAll(/[^>\t ]/g, ' ');
    return range
      ? content
          .slice(range.start.offset, range.end.offset)
          .replaceAll('\n' + indent, '\n')
      : undefined;
  }, [block, content]);
  const affectsSlide = reason !== 'header' && reason !== 'media';
  useLayoutEffect(() => {
    if (!affectsSlide || !slide || (block && part === undefined)) return;
    omitUnavailable(slide, part);
  }, [affectsSlide, slide, block, part, omitUnavailable]);
  const blocked = useMemo(
    () =>
      affectsSlide &&
      unit &&
      slide &&
      blocksCompletion(unit, slide.slideGuid, part),
    [affectsSlide, unit, slide, part],
  );

  useEffect(() => {
    // The Markdown engine includes the original source in its diagnostic.
    onError?.(index, reason);
  }, [index, reason, onError]);

  return (
    <Typography
      component="span"
      role="status"
      aria-busy={blocked && record === 'pending'}
    >
      This part of the slide could not be shown.
      {blocked &&
        record === 'known' &&
        ' You cannot complete this lesson until it is repaired.'}
    </Typography>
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
