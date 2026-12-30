import { useSaveSlide } from '../../toolbar/components/SaveSlideButton';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $isDirectiveNode,
  $isCodeBlockNode,
  addEditorWrapper$,
  markdownProcessingError$,
  readOnly$,
  realmPlugin,
  useCellValues,
  usePublisher,
  viewMode$,
} from '@mdxeditor/editor';
import { AdmonitionTypes } from '@rapid-cmi5/cmi5-build-common';
import { Box, Button, Divider, Drawer, Stack, Typography } from '@mui/material';
import {
  BlockPropertiesContext,
  PropertiesFrame,
  commentPreview$,
  controlSizes,
  dialogLayout,
  editorInPlayback$,
  flushPendingFields,
  PanelTitle,
  propertiesLayout,
  readingLayout,
  ToolButton,
} from '@rapid-cmi5/ui';
import { $getNodeByKey, $getRoot, type LexicalEditor } from 'lexical';
import {
  ArrowDown,
  CodeXml,
  Columns2,
  Flag,
  Image,
  ListChecks,
  ListOrdered,
  MessageSquareQuote,
  Network,
  Quote,
  Rows3,
  SquareCode,
  Table2,
  Terminal,
  TextAlignStart,
  Video,
  Paperclip,
  LayoutPanelTop,
  type LucideIcon,
  ArrowUp,
  ArrowLeft,
  Palette,
  PanelsTopLeft,
  Type,
  X,
} from 'lucide-react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSelector } from 'react-redux';
import { historyCommandOf } from '../../toolbar/historyKeys';
import { editingAreaMinWidth } from '../../../../app/shellLayout';
import { useElementWidth } from '../../../../app/useElementWidth';
import { CourseSettings } from './CourseSettings';
import { useWorkspacePanels } from '../../../../app/WorkspacePanels';
import { openSlideMark } from '../../../../state/store/courseBuilderReducer';
import {
  DRAWER_TYPE,
  drawerMode$,
  stylesShowSeq$,
} from '../../toolbar/components/drawers';
import {
  findKeyForDOMElement,
  getTopLevelBlock,
} from '../draggable-block/methods';

interface Block {
  key: string;
  name: string;
  label: string;
  Icon?: LucideIcon;
}

const blockTypes: Record<string, [string, LucideIcon]> = {
  'toc-heading': ['Heading', Type],
  heading: ['Heading', Type],
  tabs: ['Tabs', PanelsTopLeft],
  accordion: ['Accordion', Rows3],
  steps: ['Guided steps', ListOrdered],
  gridContainer: ['Columns', Columns2],
  quotes: ['Quote', Quote],
  statements: ['Statement', TextAlignStart],
  codeblock: ['Code', SquareCode],
  mermaid: ['Diagram', Network],
  codeRunner: ['Code Runner', CodeXml],
  ctf: ['CTF', Flag],
  quiz: ['Quiz', ListChecks],
  scenario: ['Lab', Terminal],
  consoles: ['Team lab', Terminal],
  table: ['Table', Table2],
  image: ['Image', Image],
  video: ['Video', Video],
  downloadFiles: ['Files', Paperclip],
};

function blockType(type: string, directive: boolean): [string, LucideIcon?] {
  const label =
    type.charAt(0).toUpperCase() +
    type
      .slice(1)
      .replace(/([A-Z])/g, ' $1')
      .toLowerCase();
  if (directive && AdmonitionTypes.includes(type))
    return [`Callout · ${label}`, MessageSquareQuote];
  return blockTypes[type] ?? [label, directive ? LayoutPanelTop : undefined];
}

function readBlocks(editor: LexicalEditor) {
  return editor.getEditorState().read(() =>
    $getRoot()
      .getChildren()
      .map((node): Block => {
        const directive = $isDirectiveNode(node);
        const type = directive
          ? node.getMdastNode().name
          : $isCodeBlockNode(node) && node.getLanguage() === 'mermaid'
            ? 'mermaid'
            : node.getType();
        const [name, Icon] = blockType(type, directive);
        const label = Icon === Type ? node.getTextContent().trim() : name;
        return { key: node.getKey(), name, label, Icon };
      }),
  );
}

// Read the outline only while the pane is visible. Typing never updates the
// component that supplies the editor plugins.
function useBlocks(editor: LexicalEditor) {
  const [blocks, setBlocks] = useState(() => readBlocks(editor));
  useLayoutEffect(() => {
    const read = () => {
      const next = readBlocks(editor);
      setBlocks((previous) =>
        previous.length === next.length &&
        previous.every(
          (item, index) =>
            item.key === next[index].key &&
            item.label === next[index].label &&
            item.name === next[index].name,
        )
          ? previous
          : next,
      );
    };
    read();
    return editor.registerUpdateListener(read);
  }, [editor]);
  return blocks;
}

function SlideDetails({
  close,
  blocks,
  select,
}: {
  close: () => void;
  blocks: Block[];
  select: (key: string) => void;
}) {
  const [sequence] = useCellValues(stylesShowSeq$);
  const drawer = usePublisher(drawerMode$);
  const show = usePublisher(stylesShowSeq$);
  return (
    <>
      <Typography variant="body2">
        Select a block to see its properties.
      </Typography>
      {blocks.map(({ key, label, Icon }) => {
        if (!Icon || !label) return null;
        return (
          <Button
            key={key}
            sx={propertiesLayout.entry}
            startIcon={<Icon size={controlSizes.smallIcon} />}
            onClick={() => select(key)}
          >
            {label}
          </Button>
        );
      })}
      <Divider />
      <Button
        sx={propertiesLayout.entry}
        startIcon={<Palette size={controlSizes.smallIcon} />}
        onClick={() => {
          close();
          drawer(DRAWER_TYPE.STYLES);
          show(sequence + 1);
        }}
      >
        Course appearance
      </Button>
    </>
  );
}

interface PaneProps {
  editor: LexicalEditor;
  selected: string | null;
  select: (key: string | null) => void;
  target: (node: HTMLDivElement | null) => void;
  actions: (node: HTMLDivElement | null) => void;
  close: () => void;
}

function PropertiesPane({
  editor,
  selected,
  select,
  target,
  actions,
  close,
}: PaneProps) {
  const blocks = useBlocks(editor);
  const pane = useRef<HTMLDivElement>(null);
  const { save } = useSaveSlide();
  useEffect(() => {
    const element = pane.current;
    // A portal sends React events through its block, but native events through the pane.
    const keyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
        return;
      }
      if (
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        !editor.isEditable()
      )
        return;
      const key = event.key.toLowerCase();
      if (key === 's' && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) save();
        return;
      }
      const command = historyCommandOf(event);
      if (!command) return;
      event.preventDefault();
      event.stopPropagation();
      editor.dispatchCommand(command, undefined);
    };
    element?.addEventListener('keydown', keyDown);
    return () => element?.removeEventListener('keydown', keyDown);
  }, [close, editor, save]);
  const index = blocks.findIndex((item) => item.key === selected);
  const block = blocks[index];
  useLayoutEffect(() => {
    if (!block && selected) select(null);
  }, [block, selected, select]);
  useLayoutEffect(() => {
    const element = selected ? editor.getElementByKey(selected) : null;
    if (!element) return;
    element.setAttribute('data-rc-selected-block', '');
    return () => element.removeAttribute('data-rc-selected-block');
  }, [editor, selected]);
  const move = (up: boolean) => {
    if (!block || !editor.isEditable()) return;
    editor.update(() => {
      const node = $getNodeByKey(block.key);
      if (!node || node.getParent() !== $getRoot()) return;
      if (up) node.getPreviousSibling()?.insertBefore(node);
      else node.getNextSibling()?.insertAfter(node);
    });
  };
  return (
    <Stack ref={pane} spacing={1}>
      {block && (
        <Typography sx={propertiesLayout.eyebrow}>Properties</Typography>
      )}
      <PanelTitle
        variant="properties"
        title={block ? block.name : 'Slide properties'}
        actions={
          block && (
            <ToolButton
              compact
              Icon={ArrowLeft}
              label="Slide properties"
              onClick={() => select(null)}
            />
          )
        }
        hideButton={
          <ToolButton
            compact
            Icon={X}
            label="Close properties"
            onClick={close}
          />
        }
      />
      {block ? (
        <>
          <div ref={target} data-commit-fields="" />
          <Divider />
          <Button
            sx={propertiesLayout.entry}
            startIcon={<ArrowUp size={controlSizes.smallIcon} />}
            disabled={index === 0}
            onClick={() => move(true)}
          >
            Move up
          </Button>
          <Button
            sx={propertiesLayout.entry}
            startIcon={<ArrowDown size={controlSizes.smallIcon} />}
            disabled={index === blocks.length - 1}
            onClick={() => move(false)}
          >
            Move down
          </Button>
          <div ref={actions} />
        </>
      ) : (
        <SlideDetails
          close={close}
          blocks={blocks}
          select={(key) => {
            select(key);
            editor.getElementByKey(key)?.scrollIntoView({ block: 'nearest' });
          }}
        />
      )}
    </Stack>
  );
}

function PropertiesLayout({ children }: { children: ReactNode }) {
  const [editor] = useLexicalComposerContext();
  const panels = useWorkspacePanels();
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const [mode, readonly, error, preview, playing] = useCellValues(
    viewMode$,
    readOnly$,
    markdownProcessingError$,
    commentPreview$,
    editorInPlayback$,
  );
  const slide = useSelector(openSlideMark);
  const [selected, setSelected] = useState<string | null>(null);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const available =
    panels &&
    mode === 'rich-text' &&
    !readonly &&
    !error &&
    !preview &&
    !playing;
  const open = available && panels.properties.open;
  const narrow =
    width !== undefined &&
    width < editingAreaMinWidth + readingLayout.contentsWidth;
  const select = useCallback(
    (key: string | null) => {
      // A pointer press can remove the field portal before the browser sends blur.
      if (open && selected && key !== selected) flushPendingFields(editor);
      setSelected(key);
    },
    [editor, open, selected],
  );
  useLayoutEffect(() => {
    setSelected(null);
  }, [slide]);
  useEffect(() => {
    const pick = (event: Event) => {
      const root = editor.getRootElement();
      if (!root) return;
      const element =
        event.type === 'keyup'
          ? root.ownerDocument.getSelection()?.anchorNode?.parentElement
          : event.target;
      const block = getTopLevelBlock(
        root,
        element instanceof Element ? element : null,
      );
      select(block ? findKeyForDOMElement(editor, block) : null);
    };
    const events = ['pointerdown', 'focusin', 'keyup'];
    return editor.registerRootListener((root, previous) => {
      for (const event of events) {
        previous?.removeEventListener(event, pick, true);
        root?.addEventListener(event, pick, true);
      }
    });
  }, [editor, select]);
  const show = useCallback(
    (key: string, button: HTMLElement) => {
      if (!available || !editor.getElementByKey(key)) return false;
      opener.current = button;
      select(key);
      if (!panels.properties.open) panels.properties.toggle();
      return true;
    },
    [available, editor, panels, select],
  );
  const context = useMemo(
    () =>
      available
        ? {
            selected: open ? selected : null,
            target: open ? target : null,
            actions: open ? actions : null,
            show,
          }
        : null,
    [available, open, selected, target, actions, show],
  );
  const close = useCallback(() => {
    if (open) {
      flushPendingFields(editor);
      panels.properties.toggle();
    }
    const button = opener.current;
    opener.current = null;
    if (button?.isConnected) button.focus();
    else editor.getRootElement()?.focus();
  }, [editor, open, panels]);
  const pane = open && (
    <PropertiesPane
      editor={editor}
      selected={selected}
      select={select}
      target={setTarget}
      actions={setActions}
      close={close}
    />
  );
  return (
    <PropertiesFrame ref={ref}>
      {available && <CourseSettings />}
      <BlockPropertiesContext.Provider value={context}>
        {children}
      </BlockPropertiesContext.Provider>
      {open &&
        (narrow ? (
          <Drawer
            anchor="right"
            open
            onClose={close}
            slotProps={{
              backdrop: { sx: { backgroundColor: dialogLayout.backdrop } },
            }}
            PaperProps={{
              role: 'dialog',
              'aria-label': 'Properties',
              'aria-modal': true,
              sx: {
                width: dialogLayout.tray,
                maxWidth: '100%',
                p: 'var(--rc-panel-pad)',
              },
            }}
          >
            {pane}
          </Drawer>
        ) : (
          <Box
            component="aside"
            aria-label="Properties"
            sx={{
              width: readingLayout.contentsWidth,
              flex: 'none',
              overflow: 'auto',
              boxSizing: 'border-box',
              paddingTop: propertiesLayout.top + 'px',
              paddingRight: propertiesLayout.end + 'px',
              paddingBottom: propertiesLayout.bottom + 'px',
              paddingLeft: propertiesLayout.start + 'px',
            }}
          >
            {pane}
          </Box>
        ))}
    </PropertiesFrame>
  );
}

export const propertiesPlugin = realmPlugin({
  init(realm) {
    realm.pub(addEditorWrapper$, PropertiesLayout);
  },
});
