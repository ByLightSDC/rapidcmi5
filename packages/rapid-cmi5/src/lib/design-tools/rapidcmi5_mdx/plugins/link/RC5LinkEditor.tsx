import { ButtonTooltip, useToaster, EditorIcon } from '@rapid-cmi5/ui';
import { Copy, ExternalLink, Pencil, Unlink } from 'lucide-react';
import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import { IconButton, Stack } from '@mui/material';

import Popper from '@mui/material/Popper';
import { useTheme } from '@mui/system';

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
  const theme = useTheme();
  const displayToaster = useToaster();
  // A mail link that opened in this window would ask the author to leave it.
  const canOpen = isSlideAddress(url);
  const opensOutside = urlIsExternal || /^mailto:/i.test(url);

  return (
    <Popper
      open={isOpen}
      anchorEl={virtualElement}
      autoFocus={true}
      placement={'bottom-start'}
    >
      <div
        key={linkNodeKey}
        ref={ref}
        className="paper-form"
        style={{
          backgroundColor: theme.palette['background']['paper'],
          borderStyle: 'solid',
          //TODO
          // @ts-expect-error The base theme type does not declare the input section.
          borderColor: theme.input.outlineColor,
          borderWidth: 1,
          padding: theme.spacing(1),
          display: 'flex',
          justifyContent: 'flex-start',
          alignContent: 'flex-start',
          alignItems: 'flex-start',
          flexDirection: 'row',
          marginTop: theme.spacing(2.5),
        }}
      >
        <a
          href={canOpen ? url : undefined}
          {...(opensOutside ? { target: '_blank', rel: 'noreferrer' } : {})}
          title=""
        >
          <span>{url}</span>
          {canOpen && urlIsExternal && (
            <IconButton>
              <ButtonTooltip title="Open Link">
                <EditorIcon as={ExternalLink} />
              </ButtonTooltip>
            </IconButton>
          )}
        </a>
        {onEditLink && (
          <Stack direction="row" sx={{ ml: 6 }}>
            <IconButton
              aria-label="Edit Link"
              onMouseUp={(e) => {
                onEditLink();
              }}
            >
              <ButtonTooltip title="Edit Link">
                <EditorIcon as={Pencil} />
              </ButtonTooltip>
            </IconButton>
            <IconButton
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
      </div>
    </Popper>
  );
}
