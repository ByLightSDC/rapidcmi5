import {
  ContentWidthEnum,
  DefaultAlignmentEnum,
} from '@rapid-cmi5/cmi5-build-common';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { renderHook } from '@testing-library/react';
import { useLessonStyles } from './useLessonStyles';

let mockIsReadOnly = false;

// The hook reads one value of the slide editor, which Jest cannot load.
jest.mock('@mdxeditor/editor', () => ({
  readOnly$: 'readOnly',
  useCellValue: () => mockIsReadOnly,
}));
jest.mock('../mdx', () => ({ maxSlideWidth$: { value: null } }));
jest.mock('../mdx/plugins/shared/useGutterRight', () => ({
  useGutterRight: () => ({ gutterRef: { current: null }, gutterRight: '0px' }),
}));

const getStyles = (
  isPlayback: boolean,
  lesson?: ContentWidthEnum,
  width?: ContentWidthEnum,
) =>
  renderHook(
    () =>
      useLessonStyles(
        {
          contentWidth: lesson,
          defaultActivityAlignment: DefaultAlignmentEnum.Right,
        },
        width,
        undefined,
        undefined,
        '#161118',
        isPlayback,
      ),
    {
      wrapper: ({ children }) => (
        <ThemeProvider theme={createTheme()}>{children}</ThemeProvider>
      ),
    },
  ).result.current;

const getCard = (isPlayback: boolean) => getStyles(isPlayback).innerActivitySx;

it.each([true, false])(
  'does not draw a band outside an activity during playback %s',
  (playback) => {
    const { outerSx } = getStyles(playback);
    expect(outerSx).not.toHaveProperty('boxShadow');
    expect(outerSx).not.toHaveProperty('backgroundColor');
  },
);

describe('the card of an activity', () => {
  it.each([
    { name: 'in Preview', isPlayback: true, isReadOnly: false },
    {
      name: 'in a slide that is read only',
      isPlayback: false,
      isReadOnly: true,
    },
  ])('gives its links a colour for its own fill $name', (view) => {
    mockIsReadOnly = view.isReadOnly;
    expect(getCard(view.isPlayback)).toMatchObject({
      backgroundColor: '#161118',
      '--rc-link-on-fill': '#BDE6EB',
    });
  });

  it('leaves its links the colour of the page while it is edited', () => {
    mockIsReadOnly = false;
    const card = getCard(false);
    expect(card).toMatchObject({ backgroundColor: 'background.default' });
    expect(card).not.toHaveProperty('--rc-link-on-fill');
  });
});

it('lets the column constrain an activity once, even with right alignment', () => {
  const inherited = getStyles(false, ContentWidthEnum.Small);
  expect(inherited.outerStyle ?? {}).not.toHaveProperty('data-block-override');
  expect(inherited.innerActivitySx).not.toHaveProperty('maxWidth');
  const own = getStyles(false, ContentWidthEnum.Small, ContentWidthEnum.Medium);
  expect(own.outerStyle).toMatchObject({ 'data-block-override': 'true' });
  expect(own.innerActivitySx).toMatchObject({
    maxWidth: '75%',
    marginRight: 0,
  });
});
