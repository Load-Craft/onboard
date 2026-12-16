// Columns the run's environment supplies in a fixed header are not data columns: the plan neither
// counts them as a secret of the slot, nor asks for them in a file, nor sends them to a generator.

import { describe, expect, it } from 'vitest';

import {
  compositionVerdicts,
  scenarioVerdicts,
  withSuppliedColumns,
  type PlanAction,
  type ScenarioSlots,
  type SlotSpec,
  type SlotVerdictState,
} from '../../../src/api/data.js';
import { createTranslator } from '../../../src/render/i18n/index.js';
import { renderDataPlan } from '../../../src/render/views/data.js';
import { composePlan, dataSlotRemedy } from '../../../src/tools/data/plan.js';
import { rulesProblem, withoutSupplied } from '../../../src/tools/data/suggestion.js';

const SLOT = 'order_data';
const KEY = { column: 'api_token', header: 'x-api-key', environment_name: 'local' };

const slot = (columns: readonly string[]): SlotSpec => ({
  slot: SLOT,
  label: null,
  columns: [...columns],
  strategy: 'circular',
  identityKind: null,
  role: 'data',
  specs: columns.map((name) => ({ name, type: null, cardNetworks: [], min: null, max: null })),
});

const scenario = (columns: readonly string[]): ScenarioSlots => ({
  id: 'scenario-orders',
  name: 'Orders',
  slots: [slot(columns)],
  bindings: {},
});

/** The pre-flight's answer for the slot; `required` is what the backend lists in it. */
function preflight(required: readonly string[], supplied: readonly (typeof KEY)[]) {
  return {
    ready: false,
    verdicts: [
      {
        slot: SLOT,
        status: 'missing' as const,
        blocking: true,
        message: 'no dataset',
        required_columns: [...required],
      },
    ],
    ...(supplied.length === 0 ? {} : { environment_columns: { [SLOT]: [...supplied] } }),
  };
}

function reads(required: readonly string[], supplied: readonly (typeof KEY)[]) {
  const verdicts = scenarioVerdicts(preflight(required, supplied));
  const members = withSuppliedColumns([scenario(['api_token', 'locale', 'quantity'])], verdicts);
  return { verdicts, members };
}

const remedyOf = (facts: {
  verdicts: readonly SlotVerdictState[];
  members: readonly ScenarioSlots[];
  environmentId?: string | null;
}) => dataSlotRemedy(SLOT, { ...facts, proposed: [], hubReply: null });

const ENVIRONMENT = 'environment-local';

describe('columns the environment supplies', () => {
  it('are taken out of the required columns while the backend still lists them', () => {
    const [verdict] = scenarioVerdicts(preflight(['api_token', 'locale', 'quantity'], [KEY]));
    expect(verdict?.columns).toEqual(['locale', 'quantity']);
    expect(verdict?.supplied).toEqual([
      { column: 'api_token', header: 'x-api-key', environment: 'local' },
    ]);
  });

  it('are taken out of the slot the scenario declares, which keeps them by name', () => {
    const { members } = reads(['api_token', 'locale', 'quantity'], [KEY]);
    expect(members[0]?.slots[0]?.columns).toEqual(['locale', 'quantity']);
    expect(members[0]?.slots[0]?.specs.map((spec) => spec.name)).toEqual(['locale', 'quantity']);
    expect(members[0]?.slots[0]?.supplied).toEqual(['api_token']);
  });

  it.each([
    [
      'today, the backend lists the key among the required columns',
      ['api_token', 'locale', 'quantity'],
    ],
    ['after the backend fix, it does not', ['locale', 'quantity']],
  ])('ask for a file without the key, never for a secret: %s', (_, required) => {
    const remedy = remedyOf(reads(required, [KEY]));
    // The backend's generation of the slot makes every declared column, the key too, and refuses
    // to invent it: the rows come from a file (or a rule set) with the data columns alone.
    expect(remedy).toEqual({
      kind: 'file_only',
      reason: 'environment_columns',
      columns: ['locale', 'quantity'],
      supplied: ['api_token'],
    });
  });

  it.each([
    [
      'today, the backend lists the key among the required columns',
      ['api_token', 'locale', 'quantity'],
    ],
    ['after the backend fix, it does not', ['locale', 'quantity']],
  ])(
    'let the slot be generated without the key when the environment is known: %s',
    (_, required) => {
      // Told the environment, the backend leaves its columns out of the generation (backend #2719).
      const remedy = remedyOf({ ...reads(required, [KEY]), environmentId: ENVIRONMENT });
      expect(remedy).toEqual({
        kind: 'slot_generates',
        scenarioId: 'scenario-orders',
        environmentId: ENVIRONMENT,
      });
    },
  );

  it('still leave a secret data column to a file when the environment is known', () => {
    const verdicts = scenarioVerdicts(preflight(['api_token', 'password', 'quantity'], [KEY]));
    const members = withSuppliedColumns(
      [scenario(['api_token', 'password', 'quantity'])],
      verdicts,
    );
    expect(remedyOf({ verdicts, members, environmentId: ENVIRONMENT })).toMatchObject({
      kind: 'file_only',
      reason: 'secret_columns',
      columns: ['password', 'quantity'],
    });
  });

  it('leave a slot whose environment supplies nothing as it was: a secret column', () => {
    const remedy = remedyOf(reads(['api_token', 'locale', 'quantity'], []));
    expect(remedy).toEqual({
      kind: 'file_only',
      reason: 'secret_columns',
      columns: ['api_token', 'locale', 'quantity'],
    });
  });

  it('do not stop the generation when none of them is secret', () => {
    const verdicts = scenarioVerdicts({
      ...preflight(['tenant', 'locale'], []),
      environment_columns: {
        [SLOT]: [{ column: 'tenant', header: 'x-tenant', environment_name: 'local' }],
      },
    });
    const members = withSuppliedColumns([scenario(['tenant', 'locale'])], verdicts);
    expect(remedyOf({ verdicts, members })).toEqual({
      kind: 'slot_generates',
      scenarioId: 'scenario-orders',
    });
    // Told the environment, the backend leaves the supplied column out of the rows too.
    expect(remedyOf({ verdicts, members, environmentId: ENVIRONMENT })).toEqual({
      kind: 'slot_generates',
      scenarioId: 'scenario-orders',
      environmentId: ENVIRONMENT,
    });
  });

  it('are shown with their header and environment, and the file names only the data columns', () => {
    const { verdicts, members } = reads(['api_token', 'locale', 'quantity'], [KEY]);
    const view = composePlan({
      target: { kind: 'scenario', name: 'Orders' },
      environment: 'local',
      verdicts,
      backendReady: false,
      specs: members[0]?.slots.map((spec) => ({ ...spec, usedBy: [] })) ?? [],
      scenarioIds: ['scenario-orders'],
      members,
      datasets: [],
      proposed: [],
      hubReply: null,
    });
    expect(view.slots[0]?.supplied).toEqual([
      { column: 'api_token', header: 'x-api-key', environment: 'local' },
    ]);
    const pl = renderDataPlan(view, createTranslator('pl')).replace(/\s+/gu, ' ');
    expect(pl).toContain('api_token: z nagłówka x-api-key środowiska local');
    expect(pl).toContain('podaj plik CSV z kolumnami locale, quantity');
    expect(pl).not.toContain('kolumnę z sekretem');
    const en = renderDataPlan(view, createTranslator('en')).replace(/\s+/gu, ' ');
    expect(en).toContain('api_token: from header x-api-key of environment local');
    expect(en).toContain('give a CSV file with the columns locale, quantity');
  });

  describe('of a composition', () => {
    /** The composition pre-flight's answer: a check per slot, and the environment's columns. */
    function compositionPreflight(required: readonly string[], supplied: readonly (typeof KEY)[]) {
      return {
        ready: false,
        checks: [
          {
            slot: SLOT,
            status: 'missing' as const,
            required_columns: [...required],
            feeder_id: null,
          },
        ],
        ...(supplied.length === 0 ? {} : { environment_columns: { [SLOT]: [...supplied] } }),
      };
    }

    const member = (id: string): ScenarioSlots => ({
      ...scenario(['api_token', 'locale', 'quantity']),
      id,
    });

    it('are taken out of the columns of the check and named as supplied', () => {
      const [verdict] = compositionVerdicts(
        compositionPreflight(['api_token', 'locale', 'quantity'], [KEY]),
      );
      expect(verdict).toMatchObject({ slot: SLOT, status: 'missing' });
      expect(verdict?.columns).toEqual(['locale', 'quantity']);
      expect(verdict?.supplied).toEqual([
        { column: 'api_token', header: 'x-api-key', environment: 'local' },
      ]);
    });

    it('are taken out of the slot of every member that declares it, and ask for a file without them', () => {
      const verdicts = compositionVerdicts(
        compositionPreflight(['api_token', 'locale', 'quantity'], [KEY]),
      );
      const members = withSuppliedColumns([member('scenario-a'), member('scenario-b')], verdicts);
      for (const each of members) {
        expect(each.slots[0]?.columns).toEqual(['locale', 'quantity']);
        expect(each.slots[0]?.supplied).toEqual(['api_token']);
      }
      expect(remedyOf({ verdicts, members })).toEqual({
        kind: 'file_only',
        reason: 'environment_columns',
        columns: ['locale', 'quantity'],
        supplied: ['api_token'],
      });
      expect(remedyOf({ verdicts, members, environmentId: ENVIRONMENT })).toEqual({
        kind: 'slot_generates',
        scenarioId: 'scenario-a',
        environmentId: ENVIRONMENT,
      });
    });

    it('leave a check whose environment supplies nothing as it was', () => {
      const [verdict] = compositionVerdicts(
        compositionPreflight(['api_token', 'locale', 'quantity'], []),
      );
      expect(verdict?.columns).toEqual(['api_token', 'locale', 'quantity']);
      expect(verdict).not.toHaveProperty('supplied');
    });
  });

  it("are taken out of the data hub's rule set, which then is no secret one", () => {
    const { verdicts, members } = reads(['api_token', 'locale', 'quantity'], [KEY]);
    const action = {
      kind: 'create_dataset',
      slot: SLOT,
      name: 'orders',
      rows: 10,
      columns: [
        { column_name: 'api_token', generator: 'string' },
        { column_name: 'locale', generator: 'locale' },
        { column_name: 'quantity', generator: 'integer' },
      ],
    } as unknown as PlanAction;
    expect(rulesProblem(action as never, { scenarios: members })).toBe('secret_columns');
    const kept = withoutSupplied(action, { verdicts });
    expect(
      (kept as { columns: { column_name: string }[] }).columns.map((c) => c.column_name),
    ).toEqual(['locale', 'quantity']);
    expect(rulesProblem(kept as never, { scenarios: members })).toBeUndefined();
  });
});
