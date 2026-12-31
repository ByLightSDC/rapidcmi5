import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import { darkTheme, lightTheme } from '@rapid-cmi5/ui';
import { RC5ActivityTypeEnum } from '@rapid-cmi5/cmi5-build-common';
import LrsHeaderWithDetails from './LrsStatementHelper';

it.each([darkTheme, lightTheme])(
  'uses the theme text on the LRS heading in $palette.mode mode',
  (theme) => {
    render(
      <ThemeProvider theme={theme}>
        <LrsHeaderWithDetails activityType={RC5ActivityTypeEnum.quiz} />
      </ThemeProvider>,
    );
    const label = screen.getByText('Quiz Activity LRS Statements');
    const expected = document.createElement('span');
    expected.style.color = theme.palette.primary.contrastText;
    expect(getComputedStyle(label).color).toBe(expected.style.color);
    fireEvent.click(label);
    expect(getComputedStyle(label).color).toBe(expected.style.color);
  },
);
