import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Rendered instead of the default message when a child throws */
  fallback?: React.ReactNode;
  /** Changing this value clears the error and re-renders the children */
  resetKey?: unknown;
  /** Called after a child has thrown */
  onCrash?: () => void;
}

/**
 * ErrorBoundary prevents script error
 * renders a message instead
 */
export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  { hasError: boolean; resetKey?: unknown }
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, resetKey: props.resetKey };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Editor crashed:', error, info);
    this.props.onCrash?.();
  }

  // The parent loads the new slide in an effect that needs the editor mounted.
  static getDerivedStateFromProps(
    { resetKey }: ErrorBoundaryProps,
    state: { resetKey?: unknown },
  ) {
    return resetKey === state.resetKey ? null : { hasError: false, resetKey };
  }

  override render() {
    if (this.state.hasError) {
      return this.props.fallback ?? <div>Editor failed to load</div>;
    }

    return this.props.children;
  }
}
