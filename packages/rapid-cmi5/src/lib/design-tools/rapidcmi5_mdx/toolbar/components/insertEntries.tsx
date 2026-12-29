import { type ReactElement, type ReactNode, useState } from 'react';
import { useSelector } from 'react-redux';
import { usePublisher } from '@mdxeditor/gurx';
import {
  insertCodeBlock$,
  insertDirective$,
  insertThematicBreak$,
} from '@mdxeditor/editor';
import {
  AdmonitionTypeEnum,
  RC5ActivityTypeEnum,
} from '@rapid-cmi5/cmi5-build-common';
import { capitalizeFirstLetter, getAdmonitionIcon } from '@rapid-cmi5/ui';

/**
 * Icons
 */
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import AudioFileIcon from '@mui/icons-material/AudioFile';
import CampaignIcon from '@mui/icons-material/CampaignOutlined';
import CodeIcon from '@mui/icons-material/Code';
import FlagIcon from '@mui/icons-material/FlagOutlined';
import FormatQuoteIcon from '@mui/icons-material/FormatQuote';
import GridViewIcon from '@mui/icons-material/GridView';
import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule';
import ImageIcon from '@mui/icons-material/Image';
import InputIcon from '@mui/icons-material/Input';
import IntegrationInstructionsIcon from '@mui/icons-material/IntegrationInstructions';
import QuizIcon from '@mui/icons-material/QuizOutlined';
import SubjectIcon from '@mui/icons-material/Subject';
import TabIcon from '@mui/icons-material/Tab';
import TableChartIcon from '@mui/icons-material/TableChart';
import TerminalIcon from '@mui/icons-material/Terminal';
import VideocamIcon from '@mui/icons-material/Videocam';
import ViewStreamIcon from '@mui/icons-material/ViewStream';
import YouTubeIcon from '@mui/icons-material/YouTube';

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
  group: 'Basic' | 'Callouts' | 'Activities' | 'Layout' | 'Media';
  name: string;
  description: string;
  /** Other names that find the entry. */
  aliases?: string;
  icon: ReactElement;
};

/** A block that an author can insert. */
export type InsertBlock = InsertEntryText & {
  insert: () => void;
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
    const text = `${group} ${name} ${description} ${aliases}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/**
 * Gives every block that the editor can insert, and the forms that some of
 * them open, which the caller has to render.
 */
export function useInsertEntries(): {
  entries: InsertEntry[];
  forms: ReactNode;
} {
  const insertDirective = usePublisher(insertDirective$);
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
  const [isYoutubeOpen, setIsYoutubeOpen] = useState(false);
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
      icon: getAdmonitionIcon(type),
      isSearchOnly: true,
      insert: () =>
        insertDirective({
          type: 'containerDirective',
          name: type,
          attributes: {
            title: capitalizeFirstLetter(type),
            collapse: 'closed',
          },
        }),
    }),
  );

  const entries: InsertEntry[] = [
    {
      id: 'divider',
      group: 'Basic',
      name: 'Divider',
      description: 'Separate two parts of the slide.',
      aliases: 'thematic break horizontal line rule',
      icon: <HorizontalRuleIcon />,
      insert: () => insertThematicBreak(),
    },
    {
      id: 'callouts',
      group: 'Callouts',
      name: 'Callouts',
      description: `Choose from ${callouts.length} styles, including tips and warnings.`,
      icon: <CampaignIcon />,
      search: 'callouts',
    },
    ...callouts,
    {
      id: 'activity-quiz',
      group: 'Activities',
      name: 'Quiz',
      description: 'Combine six question types in one assessment.',
      aliases: 'graded',
      icon: <QuizIcon />,
      insert: () => insertActivity(RC5ActivityTypeEnum.quiz),
    },
    {
      id: 'activity-scenario',
      group: 'Activities',
      name: 'Lab',
      description: 'Choose a scenario for an individual, a class or a team.',
      aliases: 'rangeos exercise',
      icon: <TerminalIcon />,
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
      icon: <FlagIcon />,
      insert: () => insertActivity(RC5ActivityTypeEnum.ctf),
    },
    {
      id: 'activity-codeRunner',
      group: 'Activities',
      name: 'Code Runner',
      description: 'Prepare starter code and sample output.',
      aliases: 'coderunner',
      icon: <CodeIcon />,
      insert: () => insertActivity(RC5ActivityTypeEnum.codeRunner),
    },
    {
      id: 'table',
      group: 'Layout',
      name: 'Table',
      description: 'Organize values in rows and columns.',
      icon: <TableChartIcon />,
      insert: insertTable,
    },
    {
      id: 'tabs',
      group: 'Layout',
      name: 'Tabs',
      description: 'Switch between related topics.',
      icon: <TabIcon />,
      insert: insertTabs,
    },
    {
      id: 'accordion',
      group: 'Layout',
      name: 'Accordion',
      description: 'Reveal answers or supporting details.',
      icon: <ViewStreamIcon />,
      insert: insertAccordion,
    },
    {
      id: 'columns',
      group: 'Layout',
      name: 'Columns',
      description: 'Compare two or three ideas side by side.',
      aliases: 'layout grid',
      icon: <GridViewIcon />,
      insert: insertGrid,
    },
    {
      id: 'steps',
      group: 'Layout',
      name: 'Guided steps',
      description: 'Walk through a process one step at a time.',
      aliases: 'stepper sequence',
      icon: <InputIcon />,
      insert: insertSteps,
    },
    {
      id: 'statement',
      group: 'Layout',
      name: 'Statement',
      description: 'Highlight a key point for the learner.',
      aliases: 'statements',
      icon: <SubjectIcon />,
      insert: statements.selectLayout,
    },
    {
      id: 'quotation',
      group: 'Layout',
      name: 'Attributed quote',
      description: 'Include a quotation and its source.',
      aliases: 'quotes',
      icon: <FormatQuoteIcon />,
      insert: quotes.selectLayout,
    },
    {
      id: 'image',
      group: 'Media',
      name: 'Image',
      description: 'Upload an image and describe it.',
      aliases: 'photo picture',
      icon: <ImageIcon />,
      insert: () => openImageDialog(),
    },
    {
      id: 'code',
      group: 'Media',
      name: 'Code block',
      description: 'Show a syntax-highlighted code sample.',
      aliases: 'source',
      icon: <IntegrationInstructionsIcon />,
      insert: () => insertCodeBlock({}),
    },
    {
      id: 'mermaid',
      group: 'Media',
      name: 'Mermaid diagram',
      description: 'Draw a flowchart or another diagram from text.',
      icon: <AccountTreeIcon />,
      insert: insertMermaid,
    },
    {
      id: 'video',
      group: 'Media',
      name: 'Video',
      description: 'Play a clip on the slide.',
      icon: <VideocamIcon />,
      insert: () => openVideoDialog(),
    },
    {
      id: 'youtube',
      group: 'Media',
      name: 'YouTube',
      description: 'Play a video from YouTube.',
      icon: <YouTubeIcon />,
      insert: () => setIsYoutubeOpen(true),
    },
    {
      id: 'audio',
      group: 'Media',
      name: 'Audio',
      description: 'Listen to a clip and read its transcript.',
      icon: <AudioFileIcon />,
      insert: () => openAudioDialog(),
    },
    {
      id: 'download',
      group: 'Media',
      name: 'Download file',
      description: 'Give learners a file to download.',
      aliases: 'attachment',
      icon: <AttachFileIcon />,
      insert: insertFile,
    },
  ];

  const forms = (
    <>
      {quotes.form}
      {statements.form}
      <YoutubeDialog
        open={isYoutubeOpen}
        onClose={() => setIsYoutubeOpen(false)}
      />
    </>
  );

  return { entries, forms };
}
