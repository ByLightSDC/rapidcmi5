import { type ComponentType, type ReactNode, useState } from 'react';
import {
  $getNearestNodeFromDOMNode,
  getNearestEditorFromDOMNode,
} from 'lexical';
import { useSelector } from 'react-redux';
import { usePublisher, useCellValue } from '@mdxeditor/gurx';
import {
  activeEditor$,
  $createDirectiveNode,
  $isDirectiveNode,
  insertCodeBlock$,
  insertDecoratorNode$,
  insertThematicBreak$,
} from '@mdxeditor/editor';
import {
  AdmonitionTypeEnum,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import { capitalizeFirstLetter } from '@rapid-cmi5/ui';

import {
  Network,
  Paperclip,
  AudioLines,
  Megaphone,
  CodeXml,
  Flag,
  Quote,
  Columns2,
  Minus,
  Image,
  ListOrdered,
  SquareCode,
  ListChecks,
  TextAlignStart,
  PanelsTopLeft,
  Table2,
  Terminal,
  Video,
  Rows3,
  SquarePlay,
  MessageSquareQuote,
} from 'lucide-react';
import { openNewAudioDialog$ } from '../../plugins/audio';
import { openNewImageDialog$ } from '../../plugins/image';
import { openNewVideoDialog$ } from '../../plugins/video';
import { YoutubeDialog } from '../../plugins/youtube/YoutubeDialog';
import {
  scenario,
  teamScenario,
} from '../../../../state/store/courseBuilderReducer';
import { useLessonLabs } from '../../../../features/scenarios/useLessonLabs';
import { useInsertAccordion } from './InsertAccordion';
import { useInsertActivity } from './InsertActivities';
import { useInsertFile } from './InsertFile';
import { useInsertGrid } from './InsertGrid';
import { useInsertMermaid } from './InsertMermaid';
import { useInsertQuotes } from './InsertQuotes';
import { useInsertStatements } from './InsertStatements';
import { useInsertSteps } from './InsertSteps';
import { useInsertTable } from './InsertTable';
import { useInsertTabs } from './InsertTabs';

type InsertEntryText = {
  /** Unique, and the end of the id of the row. */
  id: string;
  group: 'Basic' | 'Callouts' | 'Activities' | 'Layout' | 'Media' | 'Library';
  name: string;
  description: string;
  /** Other names that find the entry. */
  aliases?: string;
  command?: string;
  Icon: ComponentType<{ size?: number | string }>;
};

/** A block that an author can insert. */
export type InsertBlock = InsertEntryText & {
  /** @param makeRoom Runs right before the block is put in, if it is. */
  insert: (makeRoom?: () => void) => void;
  /** What the author sees before the block is put in. */
  opens?: 'dialog' | 'panel';
  /** Why the block cannot be inserted now. */
  refusal?: string;
  /** Leaves the block out of the list until the author searches. */
  isSearchOnly?: boolean;
};

/** A row that stands for many blocks and searches for them. */
type InsertTopic = InsertEntryText & { search: string };

export type InsertEntry = InsertBlock | InsertTopic;

const calloutDescriptions: Record<AdmonitionTypeEnum, string> = {
  [AdmonitionTypeEnum.note]: 'Add a detail worth keeping.',
  [AdmonitionTypeEnum.abstract]: 'Summarize the key ideas.',
  [AdmonitionTypeEnum.info]: 'Give readers context.',
  [AdmonitionTypeEnum.tip]: 'Share a practical shortcut.',
  [AdmonitionTypeEnum.success]: 'Show the expected result.',
  [AdmonitionTypeEnum.question]: 'Prompt reflection.',
  [AdmonitionTypeEnum.warning]: 'Flag a potential problem.',
  [AdmonitionTypeEnum.failure]: 'Explain what went wrong.',
  [AdmonitionTypeEnum.danger]: 'Highlight a critical risk.',
  [AdmonitionTypeEnum.bug]: 'Document a known issue.',
  [AdmonitionTypeEnum.example]: 'Show how it works.',
  [AdmonitionTypeEnum.quote]: 'Feature a quotation.',
};

/**
 * Finds the entries for a search text, in the order of the list.
 * Without a text it gives the list as an author first sees it.
 */
export function findEntries(entries: InsertEntry[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return entries.filter((entry) => 'search' in entry || !entry.isSearchOnly);
  }
  return entries.filter((entry) => {
    if ('search' in entry) return false;
    const { group, name, description, aliases = '' } = entry;
    const text =
      `${group} ${name} ${description} ${aliases} ${entry.command ? '/' + entry.command : ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

function useContainerName() {
  const editor = useCellValue(activeEditor$);
  const host = editor?.getRootElement()?.closest('[data-lexical-decorator]');
  if (!host) return;
  const parent = getNearestEditorFromDOMNode(host);
  return parent?.read(() => {
    const node = $getNearestNodeFromDOMNode(host);
    return $isDirectiveNode(node) ? node.getMdastNode().name : undefined;
  });
}

/**
 * Gives every block that the editor can insert, and the forms that some of
 * them open, which the caller has to render.
 */
export function useInsertEntries(): {
  entries: InsertEntry[];
  forms: ReactNode;
  tabRefusal?: string;
} {
  const container = useContainerName();
  const tabRefusal =
    container === 'tabContent' ? 'Choose a line outside the tab.' : undefined;
  const inCallout = Object.values(AdmonitionTypeEnum).some(
    (name) => name === container,
  );
  const insertDecoratorNode = usePublisher(insertDecoratorNode$);
  const insertCodeBlock = usePublisher(insertCodeBlock$);
  const insertThematicBreak = usePublisher(insertThematicBreak$);
  const openAudioDialog = usePublisher(openNewAudioDialog$);
  const openImageDialog = usePublisher(openNewImageDialog$);
  const openVideoDialog = usePublisher(openNewVideoDialog$);
  const insertAccordion = useInsertAccordion();
  const insertActivity = useInsertActivity();
  const insertFile = useInsertFile();
  const insertGrid = useInsertGrid();
  const insertMermaid = useInsertMermaid();
  const insertSteps = useInsertSteps();
  const insertTable = useInsertTable();
  const insertTabs = useInsertTabs();
  const quotes = useInsertQuotes();
  const statements = useInsertStatements();
  const [youtube, setYoutube] = useState<{ makeRoom?: () => void } | null>(
    null,
  );
  const scenarioSel = useSelector(scenario);
  const teamScenarioSel = useSelector(teamScenario);
  const labs = useLessonLabs();

  const callouts = Object.values(AdmonitionTypeEnum).map(
    (type): InsertBlock => ({
      id: `callout-${type}`,
      group: 'Callouts',
      name: capitalizeFirstLetter(type),
      description: calloutDescriptions[type],
      aliases: 'admonitions',
      Icon: MessageSquareQuote,
      isSearchOnly: true,
      insert: () =>
        insertDecoratorNode(() =>
          $createDirectiveNode({
            type: 'containerDirective',
            name: type,
            attributes: {
              title: capitalizeFirstLetter(type),
              collapse: 'closed',
            },
            // The field writes this line later on its own, and a slide that was
            // saved in between would count as edited again.
            children: [{ type: 'paragraph', children: [] }],
          }),
        ),
    }),
  );

  const entries: InsertEntry[] = [
    {
      id: 'divider',
      refusal:
        tabRefusal ??
        (container ? 'Choose a line outside this block.' : undefined),
      group: 'Basic',
      name: 'Divider',
      description: 'Separate two parts of the slide.',
      aliases: 'thematic break horizontal line rule',
      Icon: Minus,
      insert: () => insertThematicBreak(),
    },
    {
      id: 'callouts',
      group: 'Callouts',
      name: 'Callouts',
      description: `Choose from ${callouts.length} styles, including tips and warnings.`,
      Icon: Megaphone,
      search: 'callouts',
    },
    ...callouts,
    {
      id: 'activity-quiz',
      group: 'Activities',
      name: 'Quiz',
      description: 'Combine six question types in one assessment.',
      aliases: 'graded',
      Icon: ListChecks,
      insert: () => insertActivity(RC5ActivityTypeEnum.quiz),
    },
    {
      id: 'activity-scenario',
      group: 'Activities',
      name: 'Lab',
      description: 'Choose a scenario for an individual, a class or a team.',
      aliases: 'rangeos exercise',
      Icon: Terminal,
      // The kinds of scenario cannot be mixed, so either one blocks another.
      refusal:
        scenarioSel || teamScenarioSel || labs.individual || labs.team
          ? 'This lesson already has a scenario'
          : undefined,
      insert: () => insertActivity(RC5ActivityTypeEnum.scenario),
    },
    {
      id: 'activity-ctf',
      group: 'Activities',
      name: 'Capture the flag',
      description: 'Check a short answer against a flag.',
      aliases: 'ctf',
      Icon: Flag,
      insert: () => insertActivity(RC5ActivityTypeEnum.ctf),
    },
    {
      id: 'activity-codeRunner',
      group: 'Activities',
      name: 'Code Runner',
      description: 'Prepare starter code for learners to run.',
      aliases: 'coderunner',
      Icon: CodeXml,
      insert: () => insertActivity(RC5ActivityTypeEnum.codeRunner),
    },
    {
      id: 'table',
      group: 'Layout',
      name: 'Table',
      description: 'Organize values in rows and columns.',
      Icon: Table2,
      insert: insertTable,
    },
    {
      id: 'tabs',
      group: 'Layout',
      name: 'Tabs',
      description: 'Switch between related topics.',
      Icon: PanelsTopLeft,
      insert: insertTabs,
    },
    {
      id: 'accordion',
      refusal: inCallout ? 'Choose a line outside the callout.' : tabRefusal,
      group: 'Layout',
      name: 'Accordion',
      description: 'Reveal answers or supporting details.',
      Icon: Rows3,
      insert: insertAccordion,
    },
    {
      id: 'columns',
      refusal:
        container === 'grid' ? 'Choose a line outside the column.' : tabRefusal,
      group: 'Layout',
      name: 'Columns',
      description: 'Compare two or three ideas side by side.',
      aliases: 'layout grid',
      Icon: Columns2,
      insert: insertGrid,
    },
    {
      id: 'steps',
      group: 'Layout',
      name: 'Guided steps',
      description: 'Walk through a process one step at a time.',
      aliases: 'stepper sequence walkthrough',
      Icon: ListOrdered,
      insert: insertSteps,
    },
    {
      id: 'statement',
      group: 'Layout',
      name: 'Statement',
      description: 'Highlight a key point for the learner.',
      aliases: 'statements',
      Icon: TextAlignStart,
      opens: 'dialog',
      insert: statements.selectLayout,
    },
    {
      id: 'quotation',
      group: 'Layout',
      name: 'Attributed quote',
      description: 'Include a quotation and its source.',
      aliases: 'quotes',
      Icon: Quote,
      opens: 'dialog',
      insert: quotes.selectLayout,
    },
    {
      id: 'image',
      group: 'Media',
      name: 'Image',
      description: 'Upload an image and describe it.',
      aliases: 'photo picture',
      Icon: Image,
      opens: 'dialog',
      insert: openImageDialog,
    },
    {
      id: 'code',
      group: 'Media',
      name: 'Code block',
      description: 'Show a syntax-highlighted code sample.',
      aliases: 'source',
      Icon: SquareCode,
      insert: () => insertCodeBlock({}),
    },
    {
      id: 'mermaid',
      group: 'Media',
      name: 'Mermaid diagram',
      description: 'Draw a flowchart or another diagram from text.',
      Icon: Network,
      insert: insertMermaid,
    },
    {
      id: 'video',
      group: 'Media',
      name: 'Video',
      description: 'Play a clip on the slide.',
      Icon: Video,
      opens: 'dialog',
      insert: openVideoDialog,
    },
    {
      id: 'youtube',
      group: 'Media',
      name: 'YouTube',
      description: 'Play a video from YouTube.',
      Icon: SquarePlay,
      opens: 'dialog',
      insert: (makeRoom) => setYoutube({ makeRoom }),
    },
    {
      id: 'audio',
      group: 'Media',
      name: 'Audio',
      description: 'Listen to a clip and read its transcript.',
      Icon: AudioLines,
      opens: 'dialog',
      insert: openAudioDialog,
    },
    {
      id: 'download',
      group: 'Media',
      name: 'Download file',
      description: 'Give learners a file to download.',
      aliases: 'attachment',
      Icon: Paperclip,
      insert: insertFile,
    },
  ];

  const forms = (
    <>
      {quotes.form}
      {statements.form}
      <YoutubeDialog
        open={youtube !== null}
        makeRoom={youtube?.makeRoom}
        onClose={() => setYoutube(null)}
      />
    </>
  );

  return { entries, forms, tabRefusal };
}
