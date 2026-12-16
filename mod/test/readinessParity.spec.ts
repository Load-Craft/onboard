// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The mod's own table of hints (`READY_HINTS` / `SETUP_HINTS`) is only the stand-in for a server that
// does not state the phase (contract v:0). It must say what the server's rule says for the facts that
// produce each hint, so the two cannot drift apart.
import { describe, expect, it } from 'vitest';

import { READY_HINTS, SETUP_HINTS } from '../src/band/mode.js';
import { phaseOf, type PhaseFacts } from '../../mcp/src/render/views/getStatus.js';

const BASE: PhaseFacts = {
  bound: true,
  workSince: false,
  setupComplete: true,
  flows: 0,
  scenarios: 0,
  compositions: 0,
  runs: 0,
};

/** The facts a project has when the server words its next step with this hint (see `nextStep` there). */
const FACTS: Readonly<Record<string, PhaseFacts>> = {
  unbound: { ...BASE, bound: false, setupComplete: false },
  setup_incomplete: { ...BASE, setupComplete: false },
  analysis_done: { ...BASE, setupComplete: false },
  no_flows: BASE,
  no_compositions: { ...BASE, flows: 1 },
  composition_drifted: { ...BASE, flows: 1, compositions: 1, scenarios: 1 },
  needs_data: { ...BASE, flows: 1, compositions: 1, scenarios: 1 },
  no_runs: { ...BASE, flows: 1, compositions: 1, scenarios: 1 },
  no_analysis: { ...BASE, flows: 1, compositions: 1, scenarios: 1, runs: 1 },
  passed_no_diagnosis: {
    ...BASE,
    flows: 1,
    compositions: 1,
    scenarios: 1,
    runs: 1,
  },
  all_done: { ...BASE, flows: 1, compositions: 1, scenarios: 1, runs: 1 },
};

describe('the fallback table of hints agrees with the server phase', () => {
  const hints = [...READY_HINTS, ...SETUP_HINTS];

  it('has facts for every hint of the table, and no other', () => {
    expect([...hints].sort()).toEqual(Object.keys(FACTS).sort());
  });

  it.each(Object.entries(FACTS))('%s', (hint, facts) => {
    expect(READY_HINTS.includes(hint)).toBe(phaseOf(facts) === 'work');
  });
});
