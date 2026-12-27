import { type DeliveryState, statusText } from './deliveryStatus';

jest.mock('@rapid-cmi5/ui', () => ({
  config: {},
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));

const states = Object.keys(statusText) as DeliveryState[];
/** These rest on an accepted save or on a read of the stored record. */
const confirmed: DeliveryState[] = ['saved', 'savedAgain'];

const textsOf = (state: DeliveryState) =>
  [statusText[state].toolbar, statusText[state].exit].filter(Boolean);

describe('the texts about the progress that the LMS holds', () => {
  it.each(states)('claim no more than what is known: %s', (state) => {
    expect(statusText[state].exit).not.toBe('');

    textsOf(state).forEach((text) => {
      expect(
        /(is|are|been) saved\b/.test(text) && !/Nothing is/.test(text),
      ).toBe(confirmed.includes(state));
      expect(text).not.toMatch(/not saved|not be saved|lost/);
    });
  });

  it.each(states.filter((state) => statusText[state].isWarning))(
    'say that the newest work is not confirmed: %s',
    (state) => {
      textsOf(state).forEach((text) =>
        expect(text).toMatch(/not (be )?confirmed/),
      );
      expect(statusText[state].exit).toMatch(/you may have to repeat/i);
    },
  );

  it.each(confirmed)('promise completion and scores only: %s', (state) => {
    textsOf(state).forEach((text) => {
      expect(text).toMatch(/completion and scores are saved\./);
      expect(text).toMatch(/may have to enter your answers again/);
    });
  });

  it.each(states.filter((state) => statusText[state].toolbar))(
    'begin with what matters, because a small screen cuts the rest: %s',
    (state) => {
      expect(statusText[state].toolbar).toMatch(
        /^(Progress not confirmed|Saved again)\b/,
      );
    },
  );

  it.each(states)('promise no way to save the work: %s', (state) => {
    textsOf(state).forEach((text) =>
      expect(text).not.toMatch(/again to save|try|reload the|open the unit/i),
    );
  });
});
