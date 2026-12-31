import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { startVisit, type UnitVisit } from '../delivery/testSupport/unitVisit';
import { cmi5Instance } from '../session/cmi5';
import ExitSlide from './ExitSlide';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('./testSupport/controls').controls,
  ButtonMainUi: jest.requireActual(
    '../../../../../packages/ui/src/lib/utility/buttons',
  ).ButtonMainUi,
  config: {},
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));

let visit: UnitVisit;
const press = () =>
  visit.step(() => fireEvent.click(screen.getByRole('button')));
const returnURL = new URL('#lms', window.location.href).href;

function setReturnAddress() {
  const data = cmi5Instance.getLaunchData();
  Object.assign(cmi5Instance, {
    getLaunchData: () => ({ ...data, returnURL }),
  });
}

beforeEach(async () => {
  jest.spyOn(window, 'close').mockImplementation(() => undefined);
  visit = startVisit();
  render(<ExitSlide />);
  await visit.openUnit();
});

afterEach(async () => {
  cleanup();
  await visit.end();
  jest.restoreAllMocks();
  window.location.hash = '';
});

async function returnBeforeRefusal() {
  const end = visit.lms.hold('terminated');
  await press();
  cleanup();
  render(<ExitSlide />);
  await visit.step(() => end.answer(403));
  expect(screen.getByRole('button').textContent).toBe('Exit lesson');
  expect(window.close).not.toHaveBeenCalled();
  expect(window.location.href).not.toBe(returnURL);
}

it('closes on a new press after coming back even if both ends are refused', async () => {
  visit.lms.answerAll('terminated', 403);
  await returnBeforeRefusal();
  await press();
  expect(window.close).toHaveBeenCalledTimes(1);
});

it('keeps showing Exiting while the LMS page takes time to open', async () => {
  setReturnAddress();
  visit.lms.answerAll('terminated', 403);
  await press();
  expect(window.location.href).toBe(returnURL);
  await visit.wait(1500);
  expect(screen.getByRole('button').textContent).toBe('Exiting...');
  expect(screen.getByRole('status').textContent).toBe('');
});

it('returns to the LMS when the new press after coming back succeeds', async () => {
  setReturnAddress();
  await returnBeforeRefusal();
  await press();
  expect(window.location.href).toBe(returnURL);
  expect(window.close).not.toHaveBeenCalled();
  expect(
    visit.lms.log.filter((entry) => entry.endsWith('terminated')),
  ).toHaveLength(2);
});
