/**
 * @jest-environment jsdom
 */
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import RC5LinkEditor from './RC5LinkEditor';

jest.mock('@rapid-cmi5/ui', () => ({
  ButtonTooltip: ({ children }: { children: unknown }) => children,
  EditorIcon: () => null,
  useToaster: () => jest.fn(),
}));

const theme = { ...createTheme(), input: { outlineColor: 'black' } };

it.each([
  ['mailto:author@example.com', false, '_blank'],
  ['MAILTO:author@example.com', false, '_blank'],
  ['https://example.com', true, '_blank'],
  ['#visit', false, ''],
])('the link to %s opens in the right window', (url, isExternal, target) => {
  render(
    <ThemeProvider theme={theme}>
      <RC5LinkEditor
        isOpen
        onEditLink={jest.fn()}
        linkNodeKey="link"
        url={url}
        urlIsExternal={isExternal}
        virtualElement={document.body}
      />
    </ThemeProvider>,
  );
  expect(screen.getByRole('button', { name: 'Edit Link' })).toBeTruthy();
  expect(screen.getByRole('link')).toHaveProperty('target', target);
});
