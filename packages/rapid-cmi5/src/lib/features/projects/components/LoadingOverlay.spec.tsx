import { createTheme, ThemeProvider } from '@mui/material';
import { render, screen } from '@testing-library/react';
import { LoadingState } from '../../../../state/store/repoManagerReducer';
import { CloneLoadingOverlay } from './LoadingOverlay';

const theme = createTheme();

function renderOverlay(overlay: JSX.Element) {
  const view = render(<ThemeProvider theme={theme}>{overlay}</ThemeProvider>);
  return {
    rerender: (next: JSX.Element) =>
      view.rerender(<ThemeProvider theme={theme}>{next}</ThemeProvider>),
  };
}

it('renders the overlay with the theme while loading and hides it once loaded', () => {
  const { rerender } = renderOverlay(
    <CloneLoadingOverlay loadingVariant={LoadingState.loaded} />,
  );
  expect(screen.queryByText('Cloning repository...')).toBeNull();

  rerender(<CloneLoadingOverlay loadingVariant={LoadingState.cloningRepo} />);
  expect(screen.getByText('Cloning repository...')).toBeTruthy();

  rerender(<CloneLoadingOverlay loadingVariant={LoadingState.loaded} />);
  expect(screen.queryByText('Cloning repository...')).toBeNull();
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
