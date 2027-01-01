import { type ReactNode, useEffect, useLayoutEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { Box, Drawer, Stack, useTheme } from '@mui/material';
import { OPEN_INSERT_AFTER, startWriting } from './insertAfter';
import { Plus, X } from 'lucide-react';
import {
  addBottomAreaChild$,
  markdownProcessingError$,
  readOnly$,
  realmPlugin,
  useCellValue,
  useCellValues,
  viewMode$,
} from '@mdxeditor/editor';
import { SlideNavigation } from '../menu/SlideMenu';
import { flushSync } from 'react-dom';
import {
  $getNodeByKey,
  SKIP_SCROLL_INTO_VIEW_TAG,
  type LexicalEditor,
} from 'lexical';
import {
  controlSizes,
  ContentsButton,
  courseReading,
  learnerLayout,
  dialogLayout,
  ToolButton,
  readingLayout,
  resolveLessonThemeCSS,
  type TableOfContentsEntry,
} from '@rapid-cmi5/ui';
import { useWorkspacePanels } from '../../../app/WorkspacePanels';
import { useElementWidth } from '../../../hooks/useElementWidth';
import { editingAreaMinWidth } from '../../../app/shellLayout';
import {
  courseDataCache,
  currentAu,
  currentBlock,
  currentSlideNum,
} from '../../../state/store/courseBuilderReducer';

interface Sections {
  entries: TableOfContentsEntry[];
  editor: LexicalEditor;
}

function SlideContents({
  entries,
  editor,
  onClose,
}: Sections & { onClose?: () => void }) {
  const [active, setActive] = useState('');

  useEffect(() => {
    const scroller = editor
      .getRootElement()
      ?.closest('.mdxeditor-diff-source-wrapper');
    if (!scroller) return;
    const trackSection = () => {
      const top = scroller.getBoundingClientRect().top + readingLayout.topInset;
      let current = entries[0]?.[0] ?? '';
      for (const [key] of entries) {
        const element = editor.getElementByKey(key);
        if (element && element.getBoundingClientRect().top <= top)
          current = key;
      }
      // The last section can be too short for its heading to reach the top.
      const atEnd =
        scroller.scrollTop > 0 &&
        Math.ceil(scroller.scrollTop + scroller.clientHeight) >=
          scroller.scrollHeight;
      setActive(atEnd ? (entries.at(-1)?.[0] ?? current) : current);
    };
    trackSection();
    scroller.addEventListener('scroll', trackSection);
    return () => scroller.removeEventListener('scroll', trackSection);
  }, [entries, editor]);

  const jump = (key: string) => {
    const target = editor.getElementByKey(key);
    if (!target) return;
    if (onClose) {
      // Close the drawer before moving focus to the chosen heading.
      flushSync(onClose);
      editor.update(
        () => {
          $getNodeByKey(key)?.selectStart();
        },
        { discrete: true, tag: SKIP_SCROLL_INTO_VIEW_TAG },
      );
    } else {
      setActive(key);
    }
    target.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
    });
  };

  return (
    <nav className="slide-contents" aria-label="On this slide">
      <Stack direction="row" alignItems="center" justifyContent="space-between">
        <div className="slide-caption">On this slide</div>
        {onClose && (
          <ToolButton Icon={X} label="Close contents" onClick={onClose} />
        )}
      </Stack>
      {entries.length === 0 && <p>Add a heading to list it here.</p>}
      {entries.map(([key, text, tag]) => (
        <ContentsButton
          type="button"
          key={key}
          data-level={tag}
          aria-current={key === active ? 'location' : undefined}
          onClick={() => jump(key)}
        >
          {text}
        </ContentsButton>
      ))}
    </nav>
  );
}

// Source and failed imports hide the rich text page, including its footer.
function usePageHidden() {
  const [view, error] = useCellValues(viewMode$, markdownProcessingError$);
  return view !== 'rich-text' || Boolean(error);
}

export const sourceFooterPlugin = realmPlugin({
  init(realm) {
    realm.pub(addBottomAreaChild$, function SourceFooter() {
      return usePageHidden() ? (
        <Box sx={{ px: 'var(--rc-page-pad)', pb: 'var(--rc-page-pad)' }}>
          <SlideNavigation />
        </Box>
      ) : null;
    });
  },
});

/** The paper of the open slide, which says above the text where the slide is. */
export function SlideBody({
  isEditing = false,
  suggestion,
  children,
}: {
  isEditing?: boolean;
  suggestion?: { slide: number; lesson: string };
  children: ReactNode;
}) {
  const course = useSelector(courseDataCache);
  const { mode } = useTheme().palette;
  const { reading, paper } = courseReading(
    mode,
    course?.courseTheme?.[mode]?.palette,
  );
  const block = useSelector(currentBlock);
  const lesson = useSelector(currentAu);
  const slide = useSelector(currentSlideNum);
  const name =
    suggestion?.lesson ?? course?.blocks?.[block]?.aus?.[lesson]?.auName;
  const wideCourse = resolveLessonThemeCSS(course?.courseTheme)?.maxWidth;
  return (
    <Box
      className="slide-body"
      data-editing={isEditing || undefined}
      data-course-width={wideCourse || undefined}
      sx={{
        ...reading,
        backgroundColor: paper,
        '--rc-learner-heading-inset': 'var(--rc-row)',
        [learnerLayout.narrow.query]: {
          '--rc-learner-title': learnerLayout.narrow.title + 'px',
          '--rc-prose-gutter': learnerLayout.narrow.columnInset / 2 + 'px',
        },
        [learnerLayout.phone.query]: {
          '--rc-learner-title': learnerLayout.phone.title + 'px',
          '--rc-learner-heading': learnerLayout.phone.heading,
          '--rc-prose-gutter': learnerLayout.phone.columnInset / 2 + 'px',
        },
      }}
    >
      <div className="slide-caption">
        <span>Slide {(suggestion?.slide ?? slide) + 1}</span>
        {name && (
          <>
            <i aria-hidden="true" />
            {name}
          </>
        )}
      </div>
      {children}
    </Box>
  );
}

/** The slide context and navigation sit outside the editable Markdown. */
export function SlidePage({
  entries,
  editor,
  children,
}: Sections & { children: ReactNode }) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const panels = useWorkspacePanels();
  const hidden = usePageHidden();
  const readOnly = useCellValue(readOnly$);
  const narrow =
    width !== undefined &&
    width < editingAreaMinWidth + readingLayout.contentsWidth;
  const setNarrow = panels?.contents.setNarrow;
  useLayoutEffect(() => {
    setNarrow?.(narrow);
  }, [narrow, setNarrow]);
  const first = entries[0];
  const hasTitle =
    first?.[2] === 'h1' &&
    editor.getElementByKey(first[0])?.matches('h1:first-of-type');
  const sections = hasTitle ? entries.slice(1) : entries;

  return (
    <div className="slide-page" ref={ref}>
      <SlideBody isEditing={!readOnly}>
        {children}
        {!hidden && !readOnly && (
          <div className="slide-end">
            <button
              type="button"
              aria-label="Insert at end of slide"
              aria-haspopup="dialog"
              onClick={(event) =>
                editor.dispatchCommand(OPEN_INSERT_AFTER, {
                  button: event.currentTarget,
                  after: null,
                })
              }
            >
              <Plus aria-hidden size={controlSizes.smallIcon} />
            </button>
            <button
              type="button"
              aria-label="Continue writing"
              onClick={() => {
                if (startWriting(editor, null)) editor.focus();
              }}
            >
              Type, paste Markdown or press / to insert…
            </button>
          </div>
        )}
        {!hidden && <SlideNavigation />}
      </SlideBody>
      {!hidden &&
        panels?.contents.open &&
        panels.contents.narrow === narrow &&
        (narrow ? (
          <Drawer
            open
            anchor="right"
            onClose={panels.contents.toggle}
            slotProps={{
              paper: {
                role: 'dialog',
                'aria-label': 'On this slide',
                'aria-modal': true,
                sx: {
                  width: dialogLayout.tray,
                  maxWidth: '100%',
                  bgcolor: 'var(--rc-panel)',
                },
              },
            }}
          >
            <SlideContents
              entries={sections}
              editor={editor}
              onClose={panels.contents.toggle}
            />
          </Drawer>
        ) : (
          <SlideContents entries={sections} editor={editor} />
        ))}
    </div>
  );
}
