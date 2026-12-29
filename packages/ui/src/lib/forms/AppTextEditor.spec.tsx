import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

import { AppTextEditor } from './AppTextEditor';

test('the player keeps showing plain text on later slides when both editors failed', async () => {
  let fail: (error: Error) => void = () => undefined;
  let requests = 0;
  // The scripts of an editor run only once in a page. The loader does not answer
  // when the player asks for an editor again after both of them have failed.
  const loader = Object.assign(
    () => {
      requests += 1;
      if (requests <= 2) fail(new Error('A file of the editor is missing.'));
    },
    {
      config: ({ onError }: { onError: (error: Error) => void }) => {
        fail = onError;
      },
      reset: () => undefined,
    },
  );
  Object.assign(window, { require: loader });
  const slide = (code: string) => (
    <AppTextEditor playerBase="https://example.com/" value={code} />
  );

  const first = render(slide('print(42)'));
  expect(await screen.findByRole('textbox')).toHaveValue('print(42)');
  first.unmount();

  render(slide('public class Maps {}'));
  expect(await screen.findByRole('textbox')).toHaveValue(
    'public class Maps {}',
  );
  expect(requests).toBe(2);
});
