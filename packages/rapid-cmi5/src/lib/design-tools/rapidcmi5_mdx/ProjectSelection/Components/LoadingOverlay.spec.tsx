import { createTheme, ThemeProvider } from '@mui/material';
import { render, screen } from '@testing-library/react';
import { LoadingState } from '../../../../redux/repoManagerReducer';
import { CloneLoadingOverlay } from './LoadingOverlay';

const theme = createTheme();

function renderOverlay(overlay: JSX.Element) {
  const view = render(<ThemeProvider theme={theme}>{overlay}</ThemeProvider>);
  return {
    rerender: (next: JSX.Element) =>
      view.rerender(<ThemeProvider theme={theme}>{next}</ThemeProvider>),
  };
}

afterEach(() => {
  jest.restoreAllMocks();
});

it('shows and hides the overlay as loading starts and ends', () => {
  const consoleError = jest.spyOn(console, 'error');
  const { rerender } = renderOverlay(
    <CloneLoadingOverlay loadingVariant={LoadingState.loaded} />,
  );
  expect(screen.queryByText('Cloning repository...')).toBeNull();

  rerender(<CloneLoadingOverlay loadingVariant={LoadingState.cloningRepo} />);
  expect(screen.getByText('Cloning repository...')).toBeTruthy();

  rerender(<CloneLoadingOverlay loadingVariant={LoadingState.loaded} />);
  expect(screen.queryByText('Cloning repository...')).toBeNull();

  expect(consoleError).not.toHaveBeenCalled();
});

it('shows the overlay when forced even though loading has ended', () => {
  renderOverlay(
    <CloneLoadingOverlay
      loadingVariant={LoadingState.loaded}
      forceShow
      overrideMessage="Preparing course..."
    />,
  );
  expect(screen.getByText('Preparing course...')).toBeTruthy();
});
