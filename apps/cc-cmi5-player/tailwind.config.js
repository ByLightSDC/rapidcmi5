const { createGlobPatternsForDependencies } = require('@nx/react/tailwind');
const { join } = require('path');

// Modify your tailwind.config.js
const disabledCss = {
  'blockquote p:first-of-type::before': false,
  'blockquote p:last-of-type::after': false,
  pre: false,
  code: false,
  'pre code': false,
  'code::before': false,
  'code::after': false,
};

// The product colours, by the name of the variable that holds each one. For example,
// bg-rc-panel reads --rc-panel. The colours that Tailwind ships stay as they are,
// because quizzes and other course content use them.
const productColours = Object.fromEntries(
  [
    'canvas',
    'panel',
    'outline',
    'field',
    'subtle',
    'heading',
    'text',
    'muted',
    'inactive',
    'divider',
    'field-border',
    'link',
    'focus',
    'tint',
    'selected',
    'action',
    'action-text',
    'action-hover',
    'action-pressed',
    'success',
    'critical',
    'warning',
  ].map((role) => [role, `var(--rc-${role})`]),
);

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    join(
      __dirname,
      '{src,pages,components}/**/*!(*.stories|*.spec).{ts,tsx,html}',
    ),
    ...createGlobPatternsForDependencies(__dirname),
  ],
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      colors: { rc: productColours },
      animation: {
        wiggle: 'wiggle 2s ease-in-out',
      },
      keyframes: {
        wiggle: {
          '0%, 100%': { transform: 'scale(0.95)', opacity: 0 },
          '50%': { transform: 'scale(1.08)', opacity: 0.75 },
          '100%': { transform: 'scale(1)', opacity: 1 },
        },
      },
      typography: {
        DEFAULT: { css: disabledCss },
        sm: { css: disabledCss },
        lg: { css: disabledCss },
        xl: { css: disabledCss },
        '2xl': { css: disabledCss },
      },
    },
  },
  plugins: [require('@tailwindcss/typography')],
};
