import { expect, it } from 'vitest';
import { findLab } from './findLab';

it('does not use an exact match when the search exceeds the page limit', async () => {
  const lookup = findLab('Lake', 'Intro', async (offset) => ({
    totalPages: 10_001,
    data: [
      { name: offset === 0 ? 'Lake' : 'Lake shore', uuid: String(offset) },
    ],
  }));
  await expect(lookup).rejects.toThrow(/Could not check all labs.*Lake.*Intro/);
});

it('reports a repeated page even if the repeated lab is a partial match', async () => {
  const lookup = findLab('Lake', 'Intro', async (offset) => ({
    totalCount: 3,
    data: [
      offset === 1
        ? { name: 'Lake', uuid: 'one' }
        : { name: 'Lake shore', uuid: 'two' },
    ],
  }));
  await expect(lookup).rejects.toThrow(/Could not check all labs.*Lake.*Intro/);
});
