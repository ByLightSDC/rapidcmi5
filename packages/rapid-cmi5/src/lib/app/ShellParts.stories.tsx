import '../../../../../assets/brand/fonts/fonts.css';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { BrandMark, BrandWordmark, SparkleIcon } from './BrandArtwork';
import { SaveStateButton, type SaveStatus } from './SaveState';
import { iconSize, markSize, wordmarkHeight } from './shellLayout';

const noop = () => undefined;

const statuses: SaveStatus[] = [
  { kind: 'saved' },
  { kind: 'saved', notCommitted: true, notPushed: true },
  { kind: 'editing' },
  { kind: 'saving' },
  { kind: 'draft-only' },
  { kind: 'failed' },
  { kind: 'memory-only' },
  { kind: 'read-only' },
];

export default {
  title: 'Shell/Parts',
  parameters: { layout: 'padded' },
};

/** The approved artwork at the sizes the frame uses. */
export const Artwork = {
  render: () => (
    <Stack sx={{ gap: 'var(--rc-panel-pad)', color: 'var(--rc-text)' }}>
      <BrandWordmark height={wordmarkHeight} />
      <BrandMark size={markSize} />
      <SparkleIcon size={iconSize} />
    </Stack>
  ),
};

export const SaveStates = {
  render: () => (
    <Stack sx={{ alignItems: 'flex-start', gap: 'var(--rc-gap)' }}>
      <Typography variant="h4">Every save state</Typography>
      {statuses.map((status) => (
        <SaveStateButton
          key={JSON.stringify(status)}
          status={status}
          open={false}
          onOpen={noop}
        />
      ))}
    </Stack>
  ),
};
