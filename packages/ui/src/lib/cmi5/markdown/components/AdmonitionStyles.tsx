import { AdmonitionTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import {
  StickyNote,
  Info,
  ClipboardList,
  Lightbulb,
  CircleHelp,
  CircleCheck,
  TriangleAlert,
  CircleX,
  OctagonAlert,
  Bug,
  FlaskConical,
  Quote,
  type LucideIcon,
} from 'lucide-react';
import {
  calloutLayout,
  legacyCallout,
  type calloutColors,
} from '../../../styles/theme/callouts';

export const calloutKinds = {
  note: { Icon: StickyNote, tint: 'blue' },
  info: { Icon: Info, tint: 'blue' },
  abstract: { Icon: ClipboardList, tint: 'blue' },
  tip: { Icon: Lightbulb, tint: 'teal' },
  question: { Icon: CircleHelp, tint: 'teal' },
  success: { Icon: CircleCheck, tint: 'green' },
  warning: { Icon: TriangleAlert, tint: 'amber' },
  failure: { Icon: CircleX, tint: 'red' },
  danger: { Icon: OctagonAlert, tint: 'red' },
  bug: { Icon: Bug, tint: 'red' },
  example: { Icon: FlaskConical, tint: 'violet' },
  quote: { Icon: Quote, tint: 'slate' },
} satisfies Record<
  AdmonitionTypeEnum,
  { Icon: LucideIcon; tint: keyof typeof calloutColors.light }
>;

export function getAdmonitionIcon(type: AdmonitionTypeEnum, color?: string) {
  const { Icon } = calloutKinds[type] ?? calloutKinds.note;
  return <Icon size={calloutLayout.icon} color={color} aria-hidden />;
}

export const getAdmonitionColor = (admonitionType: AdmonitionTypeEnum) => {
  switch (admonitionType) {
    case AdmonitionTypeEnum.note:
      return 'info';
    case AdmonitionTypeEnum.abstract:
      return 'info';
    case AdmonitionTypeEnum.info:
      return 'info';
    case AdmonitionTypeEnum.tip:
      return 'info';
    case AdmonitionTypeEnum.success:
      return 'success';
    case AdmonitionTypeEnum.question:
      return 'info';
    case AdmonitionTypeEnum.warning:
      return 'warning';
    case AdmonitionTypeEnum.failure:
      return 'error';
    case AdmonitionTypeEnum.danger:
      return 'error';
    case AdmonitionTypeEnum.bug:
      return 'error';
    case AdmonitionTypeEnum.example:
      return 'inherit';
    case AdmonitionTypeEnum.quote:
      return 'inherit';
  }
};

export const getAdmonitionHexColor = (admonitionType: AdmonitionTypeEnum) => {
  switch (admonitionType) {
    case AdmonitionTypeEnum.example:
      return legacyCallout.example;
    case AdmonitionTypeEnum.quote:
      return legacyCallout.quote;
    default:
      return '';
  }
};

type Severity =
  | 'info'
  | 'disabled'
  | 'action'
  | 'inherit'
  | 'success'
  | 'warning'
  | 'error'
  | 'primary'
  | 'secondary';

function severityColours(severity: Severity) {
  switch (severity) {
    case 'info':
    case 'success':
    case 'warning':
    case 'error':
      return legacyCallout[severity];
    default:
      return undefined;
  }
}

export const getSeverityHexColor = (severity: Severity) =>
  severityColours(severity)?.fill ?? '';

export const getSeverityHexBorderColor = (severity: Severity) =>
  severityColours(severity)?.border ?? '';
