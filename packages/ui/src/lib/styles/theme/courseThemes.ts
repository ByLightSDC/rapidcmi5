import { deepmerge } from '@mui/utils';
import { lightTheme } from '../muiTheme';
import { darkTheme } from '../muiThemeDark';
import { controlSizes } from './controls';
import { learnerLayout } from './learner';
import { ProductMode, productTokens } from './tokens';

/*
 * The look that every course starts from, in the learner player and on the
 * course editor's canvas, layered over the shared themes.
 *
 * The shared light and dark themes already take their colours and fonts from the
 * product tokens and keep the older control sizes. This adds only the choices
 * that differ from them, and takes each value from a token role. An organisation
 * or course theme is merged on top of these by CoursePresentationProvider.
 */

// The tokens hold no letter spacing, so the heading spacing of the brand kit stays
// here. The player's rc5-styles.css and the editor's RC5VisualEditor.css set the same
// values for the headings of a slide.
const title = { letterSpacing: '-0.048em' };
const heading = { letterSpacing: '-0.035em' };

function createCourseBase(mode: ProductMode) {
  const base = mode === 'dark' ? darkTheme : lightTheme;
  const surface = productTokens.surface[mode];
  const accent = productTokens.accent[mode];

  return deepmerge(base, {
    palette: {
      // Callouts put lesson text on mid-grey and violet fills, where the softer
      // text role is too faint to read.
      text: { primary: surface.heading },
      action: { disabled: surface.muted },
    },
    activity: {
      backgroundColor: surface.panel,
    },
    // The slide list sits on the outline surface, apart from the page. The row
    // under the pointer and the progress track share the selected tint, and the
    // current slide is a filled row like a primary button.
    nav: {
      tabPanel: surface.outline,
      tabHover: accent.selected,
      progressBar: accent.selected,
      progressBarFill: accent.fill,
    },
    typography: {
      h1: title,
      h2: heading,
      h3: heading,
      h4: heading,
      h5: heading,
      h6: heading,
    },
    components: {
      MuiTabs: {
        styleOverrides: {
          root: {
            '&.lab-tabs': {
              containerType: 'inline-size',
              [learnerLayout.phone.query]: {
                '& .MuiTab-root': {
                  marginInlineEnd: learnerLayout.actionText,
                  fontSize: controlSizes.smallText,
                },
                '& .MuiTab-icon': { display: 'none' },
                '& .MuiTab-root:last-child': { marginInlineEnd: 0 },
              },
              minHeight: productTokens.minHeight.control,
              borderBottom: 'var(--rc-learner-rule)',
              marginBottom: controlSizes.headerIcon,
              '& .MuiTabs-indicator': { backgroundColor: 'var(--rc-link)' },
              '& .MuiTab-root': {
                paddingInline: 1,
                lineHeight: controlSizes.leading,
                letterSpacing: controlSizes.tracking,
                '& svg': { strokeWidth: controlSizes.stroke },
                minWidth: 0,
                marginInlineEnd: learnerLayout.labTabGap,
                minHeight: controlSizes.touch,
                fontSize: productTokens.font.size.tip,
                border: 0,
                borderRadius: 0,
                backgroundColor: 'transparent',
                color: 'var(--rc-muted)',
                '&:hover': { backgroundColor: 'var(--rc-tint)' },
                '&.Mui-selected': {
                  color: 'var(--rc-link)',
                  backgroundColor: 'transparent',
                },
              },
            },
          },
        },
      },
      // Buttons are flat, with the product corner.
      MuiButton: {
        styleOverrides: {
          root: {
            borderRadius: productTokens.radius.control,
            boxShadow: 'none',
            '&:hover': { boxShadow: 'none' },
          },
        },
      },
    },
    shape: { borderRadius: productTokens.radius.control },
    // Cards and panels use the first three shadow levels, which share one soft
    // shadow in place of the heavier default ones.
    shadows: base.shadows.map((shadow, level) =>
      level >= 1 && level <= 3 ? surface.shadow : shadow,
    ),
  });
}

export const courseLightTheme = createCourseBase('light');
export const courseDarkTheme = createCourseBase('dark');
