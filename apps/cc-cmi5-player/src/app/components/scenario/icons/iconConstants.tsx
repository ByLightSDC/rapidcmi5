import { SvgIcon } from '@mui/material';
import {
  Cloud,
  Image,
  Laptop,
  Monitor,
  Network,
  Printer,
  Router,
  Smartphone,
} from 'lucide-react';
import { controlSizes } from '@rapid-cmi5/ui';
import {
  FileServerIconSvg,
  FirewallIconSvg,
  MailServerIconSvg,
  ProgramLogicControlIconSvg,
  ProxyIconSvg,
  RouterIconSvg,
  ServerIconSvg,
  WebServiceIconSvg,
} from './svgIconConstants';

import { MetaIconTypeEnum } from '@rapid-cmi5/range-api-client';

export function getVmImageIcon(iconType: string) {
  const size = controlSizes.icon;
  switch (iconType) {
    case MetaIconTypeEnum.Internet:
      return <Cloud size={size} />;
    case MetaIconTypeEnum.Laptop:
      return <Laptop size={size} />;
    case MetaIconTypeEnum.Mobile:
      return <Smartphone size={size} />;
    case MetaIconTypeEnum.Printer:
      return <Printer size={size} />;
    case MetaIconTypeEnum.Switch:
      return <Network size={size} />;
    case MetaIconTypeEnum.WirelessAccessPoint:
      return <Router size={size} />;
    case MetaIconTypeEnum.Workstation:
      return <Monitor size={size} />;
    case MetaIconTypeEnum.FileServer:
      return (
        <SvgIcon fontSize="small">{FileServerIconSvg('currentColor')}</SvgIcon>
      );
    case MetaIconTypeEnum.Firewall:
      return (
        <SvgIcon fontSize="small">{FirewallIconSvg('currentColor')}</SvgIcon>
      );
    case MetaIconTypeEnum.MailServer:
      return (
        <SvgIcon fontSize="small">{MailServerIconSvg('currentColor')}</SvgIcon>
      );
    case MetaIconTypeEnum.Plc:
      return (
        <SvgIcon fontSize="small">
          {ProgramLogicControlIconSvg('currentColor')}
        </SvgIcon>
      );
    case MetaIconTypeEnum.Router:
      return (
        <SvgIcon fontSize="small">{RouterIconSvg('currentColor')}</SvgIcon>
      );
    case MetaIconTypeEnum.Server:
      return (
        <SvgIcon fontSize="small">{ServerIconSvg('currentColor')}</SvgIcon>
      );
    case MetaIconTypeEnum.WebProxy:
      return <SvgIcon fontSize="small">{ProxyIconSvg('currentColor')}</SvgIcon>;
    case MetaIconTypeEnum.WebServer:
      return (
        <SvgIcon fontSize="small">{WebServiceIconSvg('currentColor')}</SvgIcon>
      );
    default:
      return <Image size={size} />;
  }
}
