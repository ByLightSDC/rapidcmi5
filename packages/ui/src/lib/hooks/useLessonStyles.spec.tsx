import { createTheme, ThemeProvider } from '@mui/material/styles';
import { renderHook } from '@testing-library/react';
import { useLessonStyles } from './useLessonStyles';

let mockIsReadOnly = false;

// The hook reads one value of the slide editor, which Jest cannot load.
jest.mock('@mdxeditor/editor', () => ({
  readOnly$: 'readOnly',
  useCellValue: () => mockIsReadOnly,
}));
jest.mock('../cmi5/mdx', () => ({ maxSlideWidth$: { value: null } }));
jest.mock('../cmi5/mdx/plugins/shared/useGutterRight', () => ({
  useGutterRight: () => ({ gutterRef: { current: null }, gutterRight: '0px' }),
}));

const getCard = (isPlayback: boolean) =>
  renderHook(
    () =>
      useLessonStyles(
        undefined,
        undefined,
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
  ).result.current.innerActivitySx;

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
