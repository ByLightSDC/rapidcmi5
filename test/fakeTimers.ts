import { vi } from 'vitest';

// Testing Library advances the fake clock while it waits only when it finds
// this global, which Jest provides.
Object.assign(globalThis, {
  jest: { advanceTimersByTime: vi.advanceTimersByTime.bind(vi) },
});
