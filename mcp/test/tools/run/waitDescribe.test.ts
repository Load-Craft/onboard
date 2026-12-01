// What a snapshot of a running test names of the run, from what the run saved when it started: the
// target and the environment (names a third party chose, so masked and cut), the handle of the run and
// the address of its live view. Nothing is read from the backend for them.

import { describe, expect, it } from 'vitest';

import { createLogger } from '../../../src/log.js';
import { describeRun } from '../../../src/tools/run/wait.js';
import type { TestRunSaved } from '../../../src/tools/run/saved.js';
import { CallSecretScope } from '../../../src/workspace/secrets.js';
import { CANARY } from '../../helpers/canary.js';

const PROJECT = '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61';
const RUN = '3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';

const scope = (): CallSecretScope =>
  new CallSecretScope(createLogger({ level: 'error', sink: () => undefined }));

const links = {
  executionLive: (project: string, run: string) => ({
    url: `https://app.example.test/projects/${project}/gatling/executions/${run}/live`,
  }),
};

function saved(target: string, environment: string, protectedEnv = false): TestRunSaved {
  return {
    project: { id: PROJECT, name: 'shop' },
    target: { kind: 'scenario', id: 'sc-1', name: target },
    environment: { id: 'env-1', name: environment, protected: protectedEnv, caps: {} },
    label: 'run',
    requested: { type: 'ramp_concurrency', vusers: 10 },
    effective: { type: 'ramp_concurrency', vusers: 10 },
    clamped: false,
    thresholds: [],
    dataCheck: [],
    startedAt: 1,
  };
}

describe('describeRun', () => {
  it('names the target, the environment, the handle and the live address of the run', () => {
    const facts = describeRun(
      { secrets: scope(), services: { links } as never },
      RUN,
      saved('Guest checkout', 'qa', true),
    );
    expect(facts).toEqual({
      target: { kind: 'scenario', name: 'Guest checkout' },
      environment: { name: 'qa', protected: true },
      run: 'e-3f9a12c4',
      liveUrl: `https://app.example.test/projects/${PROJECT}/gatling/executions/${RUN}/live`,
    });
  });

  it('masks the names (a registered secret, a token of a known shape) and cuts them to one short line', () => {
    const secrets = scope();
    const jwt = [
      'eyJhbGciOiJIUzI1NiJ9',
      'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
      'c2lnbmF0dXJlMTIzNDU2',
    ].join('.');
    const facts = describeRun(
      { secrets, services: { links } as never },
      RUN,
      saved(`Checkout ${CANARY}\nline two ${jwt} ${'x'.repeat(400)}`, `qa ${jwt}`),
    );
    const shown = JSON.stringify(facts);
    expect(shown).not.toContain(CANARY);
    expect(shown).not.toContain('eyJzdWIi');
    expect(shown).not.toContain('\\n');
    expect(facts.target.name).toContain('Checkout');
    expect([...facts.target.name].length).toBeLessThanOrEqual(120);
    expect(facts.environment.name).toContain('qa');
  });
});
