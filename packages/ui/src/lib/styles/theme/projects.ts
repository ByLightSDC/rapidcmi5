import { controlSizes } from './controls';
import { productTokens } from './tokens';
import { searchLayout } from './workspace';

const artLayer = {
  content: '""',
  position: 'absolute',
  width: 100,
  height: 70,
  border: '1px solid #ffffff36',
  borderRadius: 17,
  transform: 'rotate(35deg)',
  background: '#ffffff0e',
};

const sampleColumns = '46% minmax(0, 1fr) auto';

export const projectsLayout = {
  placeholder: {
    '& input::placeholder': { color: 'var(--rc-muted)', opacity: 1 },
  },
  introduction: { lineHeight: 1.6, letterSpacing: controlSizes.tracking },
  cancel: { fontWeight: 500, paddingInline: 'var(--rc-row)' },
  note: {
    fontSize: controlSizes.text,
    lineHeight: 1.52,
    letterSpacing: controlSizes.tracking,
    color: 'var(--rc-text)',
    backgroundColor: 'var(--rc-tint)',
    border: 0,
    borderRadius: 'var(--rc-panel-radius)',
    padding: '12px 14px',
    '& .MuiAlert-message': { padding: 0 },
    '& .MuiAlert-icon': {
      padding: 0,
      marginTop: '1px',
      marginInlineEnd: '10px',
      '& svg': {
        width: controlSizes.smallIcon,
        height: controlSizes.smallIcon,
      },
    },
  },
  sampleColumns,
  sampleHeading: {
    display: 'grid',
    gridTemplateColumns: { xs: '1fr', md: sampleColumns },
    columnGap: 'var(--rc-page-pad)',
  },
  header: {
    minHeight: 67,
    paddingInline: '28px',
    '@media (max-width:800px)': { paddingInline: '20px' },
    '@media (max-width:550px)': { minHeight: 59, paddingInline: '12px' },
  },
  actionBreakpoints: {
    '@media (max-width:899px)': {
      gridAutoFlow: 'row',
      gridTemplateColumns: '1fr 1fr',
      width: '100%',
    },
    '@media (max-width:599px)': { gridTemplateColumns: '1fr' },
  },
  background:
    'radial-gradient(ellipse 55% 420px at 77% -5%, var(--rc-glow), transparent 87%)',
  wrap: {
    width: 'min(calc(100% - 96px), 1080px)',
    padding: 'clamp(38px, 6.4vh, 74px) 0 48px',
    '@media (max-width:1000px)': { width: 'calc(100% - 64px)' },
    '@media (max-width:800px)': { width: 'calc(100% - 44px)', paddingTop: 36 },
    '@media (max-width:550px)': { width: 'calc(100% - 32px)', paddingTop: 30 },
  },
  title: {
    fontSize: 'clamp(30px, 3vw, 38px)',
    fontWeight: 650,
    lineHeight: 1.24,
    letterSpacing: '-0.045em',
    '@media (max-width:550px)': { fontSize: 29 },
  },
  subtitle: {
    fontSize: 15,
    letterSpacing: controlSizes.tracking,
    lineHeight: 1.45,
    marginTop: productTokens.space.small,
    '@media (max-width:550px)': { fontSize: searchLayout.text },
  },
  actionIcon: 17,
  actions: {
    flex: 1,
    whiteSpace: 'nowrap',
    minHeight: 43,
    fontSize: searchLayout.text,
    paddingInline: 16,
    lineHeight: controlSizes.leading,
    '&.Mui-focusVisible': { outlineWidth: controlSizes.focus },
    '&.MuiButton-contained': {
      minWidth: 140,
      boxShadow: '0 1px 2px #12071514',
    },
    letterSpacing: '-0.018em',
    '&.MuiButton-outlined': {
      borderColor: 'var(--rc-divider)',
      color: 'var(--rc-text)',
      borderRadius: searchLayout.radius,
      backgroundColor: 'var(--rc-panel)',
      boxShadow: searchLayout.shadow,
      '&:hover': { borderColor: 'var(--rc-muted)' },
    },
    '@media (pointer: coarse)': { minHeight: productTokens.minHeight.touch },
  },
  groupGap: 18,
  cardRadius: 15,
  shadow: {
    light: '0 3px 9px #192f5508, 0 1px 2px #132b4d06',
    dark: '0 5px 18px #0001',
  },
  heading: {
    fontFamily: productTokens.font.ui,
    fontSize: 12.5,
    lineHeight: 1.52,
    letterSpacing: controlSizes.tracking,
    fontWeight: 550,
    padding: '11px 23px',
    background: 'color-mix(in srgb, var(--rc-outline) 66%, var(--rc-panel))',
  },
  row: {
    padding: '19px 23px',
    columnGap: productTokens.space.page,
    '@media (max-width:1000px)': {
      paddingInline: 16,
      columnGap: productTokens.space.row,
    },
    '@media (max-width:550px)': { padding: '16px 8px 16px 13px' },
  },
  projectName: { letterSpacing: '-0.026em', lineHeight: 1.4 },
  metadata: {
    fontSize: controlSizes.text,
    lineHeight: 1.52,
    letterSpacing: controlSizes.tracking,
  },
  open: { fontSize: controlSizes.text, fontWeight: 550 },
  artGap: 17,
  artIcon: 26,
  art: {
    position: 'relative',
    flexShrink: 0,
    display: 'grid',
    placeItems: 'center',
    width: 62,
    height: 56,
    borderRadius: 11,
    overflow: 'hidden',
    color: productTokens.accent.light.onFill,
    border: '1px solid #1229420a',
    background: 'linear-gradient(138deg, #58345D, #240E29)',
    '&[data-sample=true]': {
      background: 'linear-gradient(138deg, #37818B, #195059)',
    },
    '&::before': { ...artLayer, bottom: 24, left: 17 },
    '&::after': { ...artLayer, top: 8, right: 11 },
    '& svg': { zIndex: 1, strokeWidth: 1.7 },
    '@media (max-width:1000px)': { width: 50, height: 48 },
    '@media (max-width:550px)': { display: 'none' },
  },
} as const;
