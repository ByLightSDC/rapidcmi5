import { ButtonTooltip, useToaster, EditorIcon } from '@rapid-cmi5/ui';
import { Copy, ExternalLink, Pencil, Unlink } from 'lucide-react';
import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import { Box, IconButton, Stack } from '@mui/material';

import Popper from '@mui/material/Popper';

export default function RC5LinkEditor({
  isOpen,
  onEditLink,
  onRemoveLink,
  linkNodeKey,
  ref,
  url,
  urlIsExternal,
  virtualElement,
}: {
  isOpen: boolean;
  onEditLink?: () => void;
  onRemoveLink?: () => void;
  linkNodeKey: string;
  ref?: React.Ref<HTMLDivElement>;
  url: string;
  urlIsExternal: boolean;
  virtualElement: React.ComponentProps<typeof Popper>['anchorEl'];
}) {
  const displayToaster = useToaster();
  // A mail link that opened in this window would ask the author to leave it.
  const canOpen = isSlideAddress(url);
  const opensOutside = urlIsExternal || /^mailto:/i.test(url);

  return (
    <Popper
      sx={{ maxWidth: '100%' }}
      open={isOpen}
      anchorEl={virtualElement}
      autoFocus={true}
      placement={'bottom-start'}
    >
      <Stack
        direction="row"
        key={linkNodeKey}
        ref={ref}
        className="paper-form"
        sx={{
          bgcolor: 'background.paper',
          border: 1,
          borderColor: 'divider',
          p: 1,
          mt: 2.5,
          alignItems: 'flex-start',
        }}
      >
        <Box
          component="a"
          sx={{
            minWidth: 0,
            overflowWrap: 'anywhere',
            maxHeight: '50vh',
            overflowY: 'auto',
          }}
          href={canOpen ? url : undefined}
          {...(opensOutside ? { target: '_blank', rel: 'noreferrer' } : {})}
          title=""
        >
          <span>{url}</span>
          {canOpen && urlIsExternal && (
            <IconButton aria-label="Open Link">
              <ButtonTooltip title="Open Link">
                <EditorIcon as={ExternalLink} />
              </ButtonTooltip>
            </IconButton>
          )}
        </Box>
        {onEditLink && (
          <Stack direction="row" sx={{ ml: 1, flexShrink: 0 }}>
            <IconButton aria-label="Edit Link" onClick={onEditLink}>
              <ButtonTooltip title="Edit Link">
                <EditorIcon as={Pencil} />
              </ButtonTooltip>
            </IconButton>
            <IconButton
              aria-label="Copy Link"
              onClick={async () => {
                try {
                  await window.navigator.clipboard.writeText(url);
                } catch {
                  displayToaster({
                    message: 'Could not copy the link to the clipboard.',
                    severity: 'error',
                  });
                }
              }}
            >
              <ButtonTooltip title="Copy Link">
                <EditorIcon as={Copy} />
              </ButtonTooltip>
            </IconButton>
            {onRemoveLink && (
              <IconButton
                aria-label="Remove Link"
                onClick={() => {
                  onRemoveLink();
                }}
              >
                <ButtonTooltip title="Remove Link">
                  <EditorIcon as={Unlink} />
                </ButtonTooltip>
              </IconButton>
            )}
          </Stack>
        )}
      </Stack>
    </Popper>
  );
}
