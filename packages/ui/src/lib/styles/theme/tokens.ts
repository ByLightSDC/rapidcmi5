// Edit shared design values here. Product artwork and course data are separate.
export type ProductMode = 'light' | 'dark';
export type ProductPreference = ProductMode | 'system';

type AccentRoles = {
  fill: string;
  hover: string;
  pressed: string;
  onFill: string;
  interactive: string;
  tint: string;
  selected: string;
};

type SurfaceRoles = {
  canvas: string;
  panel: string;
  outline: string;
  field: string;
  wordmark: string;
  inactive: string;
  seam: string;
  glow: string;
  subtle: string;
  heading: string;
  text: string;
  muted: string;
  divider: string;
  fieldBorder: string;
  success: string;
  successFill: string;
  critical: string;
  warning: string;
  shadow: string;
  added: string;
  addedLine: string;
  removed: string;
  removedLine: string;
  removedText: string;
  different: string;
  scrollbar: string;
};

export interface ProductTokens {
  accent: Record<ProductMode, AccentRoles>;
  surface: Record<ProductMode, SurfaceRoles>;
  font: {
    ui: string;
    heading: string;
    mono: string;
    headingWeight: number;
    buttonWeight: number;
    size: {
      xl: number;
      l: number;
      m: number;
      s: number;
      xs: number;
      tip: number;
    };
  };
  radius: { control: number; panel: number };
  space: { small: number; row: number; panel: number; page: number };
  minHeight: { control: number; touch: number };
  focusWidth: number;
}

// Plum and Ice. Dark writing and navigation surfaces are the locked 50% tint.
// Each is an opaque sRGB mix of #120715 and its own neutral base.
export const productTokens: ProductTokens = {
  accent: {
    light: {
      fill: '#240E29',
      hover: '#35173B',
      pressed: '#120715',
      onFill: '#FFFFFF',
      interactive: '#165F6C',
      tint: '#E9F6F6',
      selected: '#CEEBEE',
    },
    dark: {
      fill: '#BDE6EB',
      hover: '#D0EFF2',
      pressed: '#9ED0D7',
      onFill: '#120715',
      interactive: '#BDE6EB',
      tint: '#24232A',
      selected: '#31333A',
    },
  },
  surface: {
    light: {
      canvas: '#FFFFFF',
      panel: '#FFFFFF',
      outline: '#F8F6F3',
      field: '#FFFFFF',
      subtle: '#F2EFED',
      wordmark: '#120715',
      heading: '#240E29',
      text: '#413647',
      muted: '#685D6B',
      inactive: '#736D77',
      divider: '#E4DFE3',
      seam: '#E4DFE3',
      fieldBorder: '#847684',
      glow: '#D4EFF1',
      success: '#05714E',
      successFill: '#E9F8F0',
      critical: '#AC372B',
      warning: '#78350F',
      shadow: '0 2px 8px rgb(18 7 21 / 7%)',
      added: '#DCEFE4',
      addedLine: '#3F9A6C',
      removed: '#F8E3E0',
      removedLine: '#CF6A5E',
      removedText: '#7D4A45',
      different: '#E3F1F2',
      scrollbar: 'rgb(38 15 38 / 22%)',
    },
    dark: {
      // The canvas mixes the plum with the neutral base #0F0F0F.
      canvas: '#110B12',
      // The panel mixes the plum with the neutral base #1A1A1A.
      panel: '#161118',
      outline: '#161118',
      field: '#130E15',
      subtle: '#1D171E',
      wordmark: '#FFFFFF',
      heading: '#F6F5F7',
      text: '#DFDEE1',
      muted: '#BCBAC1',
      inactive: '#9AA7B8',
      divider: '#2D292F',
      seam: '#241F26',
      fieldBorder: '#8D8992',
      glow: '#1D171E',
      success: '#72DFB6',
      successFill: '#11342E',
      critical: '#FFB4A5',
      warning: '#FCD34D',
      shadow: '0 2px 8px rgb(0 0 0 / 25%)',
      added: '#173A29',
      addedLine: '#58B688',
      removed: '#44211F',
      removedLine: '#DD8277',
      removedText: '#E9AAA2',
      different: '#1D3437',
      scrollbar: 'rgb(255 255 255 / 24%)',
    },
  },
  font: {
    ui: 'Inter, system-ui, sans-serif',
    heading: 'Manrope, Inter, system-ui, sans-serif',
    // The stack that the brand kit uses for code and addresses. No font file ships for it.
    mono: "ui-monospace, 'SFMono-Regular', Consolas, 'Liberation Mono', monospace",
    headingWeight: 600,
    buttonWeight: 600,
    // Type sizes in pixels that the brand kit itself uses, cited from its source files:
    // 28 for a lesson title (player.css line 885), 24 for h2 (style.css line 490), 20
    // for h3 (style.css line 709), 18 and 16 for editor headings (editor.css lines 237
    // and 240) and 13 for a selection tip (editor.css line 138).
    size: { xl: 28, l: 24, m: 20, s: 18, xs: 16, tip: 13 },
  },
  radius: { control: 8, panel: 12 },
  space: { small: 8, row: 12, panel: 20, page: 24 },
  minHeight: { control: 40, touch: 44 },
  focusWidth: 2,
};

/** Diagram nodes and edges follow the reading surface. */
export const diagramColours = (mode: ProductMode) => {
  const surface = productTokens.surface[mode];
  const accent = productTokens.accent[mode];
  return {
    darkMode: mode === 'dark',
    background: surface.canvas,
    primaryColor: accent.tint,
    primaryTextColor: surface.heading,
    primaryBorderColor: accent.interactive,
    secondaryColor: accent.selected,
    tertiaryColor: surface.subtle,
    lineColor: accent.interactive,
    textColor: surface.text,
    edgeLabelBackground: surface.panel,
    fontFamily: productTokens.font.ui,
  };
};
