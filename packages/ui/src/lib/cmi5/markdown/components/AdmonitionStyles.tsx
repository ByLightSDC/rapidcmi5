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
      return '#CBB8FE';
    case AdmonitionTypeEnum.quote:
      return '#808080BF';
    default:
      return '';
  }
};

export const getSeverityHexColor = (
  severity:
    | 'info'
    | 'disabled'
    | 'action'
    | 'inherit'
    | 'success'
    | 'warning'
    | 'error'
    | 'primary'
    | 'secondary',
) => {
  switch (severity) {
    case 'info':
      return '#03a9f41A';
    case 'success':
      return '#4caf501A';
    case 'warning':
      return '#ff98001A';
    case 'error':
      return '#EF53501A';
    default:
      return '';
  }
};

export const getSeverityHexBorderColor = (
  severity:
    | 'info'
    | 'disabled'
    | 'action'
    | 'inherit'
    | 'success'
    | 'warning'
    | 'error'
    | 'primary'
    | 'secondary',
) => {
  switch (severity) {
    case 'info':
      return '#03a9f4';
    case 'success':
      return '#4caf50';
    case 'warning':
      return '#ff9800';
    case 'error':
      return '#EF5350';
    default:
      return '';
  }
};
