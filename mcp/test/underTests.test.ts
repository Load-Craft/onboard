import { afterEach, describe, expect, it, vi } from 'vitest';

import { runsUnderTests } from '../src/underTests.js';

describe('runsUnderTests', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is true under the test runner', () => {
    expect(runsUnderTests()).toBe(true);
  });

  it('is false for a user who only has NODE_ENV=test in the shell', () => {
    vi.stubEnv('VITEST', '');
    delete process.env['VITEST'];
    vi.stubEnv('NODE_ENV', 'test');
    expect(runsUnderTests()).toBe(false);
  });
});
