import { controlSizes } from '@rapid-cmi5/ui';
import Box from '@mui/material/Box';
import { Monitor, Terminal } from 'lucide-react';

export function consoleType(protocol = '') {
  switch (protocol?.trim().toLowerCase()) {
    case 'hypervisor':
      return 'Hypervisor';
    case 'rdp':
    case 'vnc':
    case 'ssh':
      return protocol.trim().toUpperCase();
    case 'telnet':
      return 'Telnet';
    case 'kubernetes':
      return 'Kubernetes';
    default:
      return protocol ?? '';
  }
}

/** A title supplied by the service can already be the protocol name. */
export function consoleTitle(name?: string, protocol?: string) {
  const title = name?.trim();
  return [protocol, consoleType(protocol)].some(
    (value) => value?.trim().toLowerCase() === title?.toLowerCase(),
  )
    ? ''
    : title;
}

export function isTextConsole(protocol?: string | null) {
  return ['SSH', 'Telnet', 'Kubernetes'].includes(consoleType(protocol ?? ''));
}

export function ConsoleIcon({ type }: { type: string }) {
  const Icon = isTextConsole(type) ? Terminal : Monitor;
  return <Icon size={controlSizes.smallIcon} aria-hidden />;
}

/** The console title can fall back to the protocol when the author left it blank. */
export function ConsoleLabel({
  name,
  protocol,
}: {
  name?: string;
  protocol?: string;
}) {
  const type = consoleType(protocol);
  const title = consoleTitle(name, protocol);
  return (
    <>
      <ConsoleIcon type={type} />
      <Box
        component="span"
        sx={{
          minWidth: 0,
          overflowWrap: 'anywhere',
          fontWeight: 'fontWeightBold',
        }}
      >
        {title || type}
        {title && type && (
          <Box
            component="span"
            sx={{ fontWeight: 'fontWeightRegular', color: 'text.secondary' }}
          >
            {' '}
            {type}
          </Box>
        )}
      </Box>
    </>
  );
}
