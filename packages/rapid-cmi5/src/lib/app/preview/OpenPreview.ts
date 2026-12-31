import { createContext } from 'react';

export const OpenPreview = createContext<(button: HTMLButtonElement) => void>(
  () => undefined,
);

/** The author goes on from the button that opened Preview, which can be a new one. */
export function focusPreviewButton(trigger: HTMLButtonElement) {
  requestAnimationFrame(() => {
    const button = trigger.isConnected
      ? trigger
      : document.querySelector<HTMLElement>('[data-open-preview]');
    button?.focus({ preventScroll: true });
  });
}
