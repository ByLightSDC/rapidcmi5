import { createTheme, ThemeProvider } from '@mui/material';
import { render, screen } from '@testing-library/react';
import { BlockTools } from './BlockTools';

it.each(['light', 'dark'] as const)(
  'takes the colours of the %s theme',
  (mode) => {
    const theme = createTheme({
      palette: {
        mode,
        background: { paper: 'rgb(1, 2, 3)' },
        divider: 'rgb(4, 5, 6)',
      },
    });
    render(
      <ThemeProvider theme={theme}>
        <BlockTools data-testid="tools" sx={{ top: 12 }}>
          <button type="button">delete</button>
        </BlockTools>
      </ThemeProvider>,
    );

    const tools = getComputedStyle(screen.getByTestId('tools'));
    expect(tools.backgroundColor).toBe('rgb(1, 2, 3)');
    expect(tools.borderTopColor).toBe('rgb(4, 5, 6)');
    expect(tools.position).toBe('absolute');
    expect(tools.top).toBe('12px');
  },
);
