import { useEffect } from 'react';
import { Box, ButtonBase } from '@mui/material';
import { chatLayout, useRangeApi, useRangeClient } from '@rapid-cmi5/ui';
import type { Lab } from '@rapid-cmi5/cmi5-build-common';

interface Props {
  quiet?: boolean;
  words: string;
  onChoose: (name: string, lab?: Lab) => void;
  onSettings: () => void;
  onResults: (items: Lab[]) => void;
}

function Choices({
  items,
  onChoose,
  onSettings,
}: Pick<Props, 'onChoose' | 'onSettings'> & { items?: Lab[] }) {
  return (
    <>
      {!items?.length && (
        <>
          <Box sx={chatLayout.answer}>
            {items
              ? 'No matching labs. Try another name.'
              : 'Lab search is unavailable. Check the lab service address in Integrations.'}
          </Box>
          <ButtonBase
            sx={chatLayout.row}
            onClick={() => onChoose('Leave a place for the lab')}
          >
            Leave a place for the lab
          </ButtonBase>
        </>
      )}
      {items?.map((item) => (
        <ButtonBase
          key={item.uuid}
          sx={chatLayout.row}
          onClick={() => onChoose(item.name, item)}
        >
          {item.name}
        </ButtonBase>
      ))}
      <ButtonBase sx={chatLayout.row} onClick={() => onChoose('No lab')}>
        No lab
      </ButtonBase>
      {!items && (
        <ButtonBase sx={chatLayout.row} onClick={onSettings}>
          Open Integrations
        </ButtonBase>
      )}
    </>
  );
}

function Search({ words, onResults, ...props }: Props) {
  const { searchScenarios } = useRangeApi();
  const { data, error, isPending, isPlaceholderData } = searchScenarios(
    words,
    10,
    0,
  );
  const names =
    data?.status === 200 && !error && !isPlaceholderData
      ? (data.body.data ?? []).flatMap(({ name, uuid }) =>
          name?.trim() && uuid ? [{ name, uuid }] : [],
        )
      : undefined;
  useEffect(() => {
    if (!isPending && !isPlaceholderData) onResults(names ?? []);
  }, [names, onResults, isPending, isPlaceholderData]);
  if (props.quiet) return null;
  if (isPending || isPlaceholderData)
    return <Box sx={chatLayout.activity}>Looking for labs</Box>;
  return <Choices {...props} items={names} />;
}

export function LessonLabs(props: Props) {
  const { enabled, session } = useRangeClient();
  const { quiet, onResults } = props;
  useEffect(() => {
    if (!enabled && quiet) onResults([]);
  }, [enabled, quiet, onResults]);
  if (!enabled && quiet) return null;
  return enabled ? <Search key={session} {...props} /> : <Choices {...props} />;
}
