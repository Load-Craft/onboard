// The reads the LoadCraft mod makes for its panel (`from_panel`): the argument is declared by the catalog on
// reads only, the tool takes it without any other change of its input, and a call that carries it is a pure
// read: no change of the process state (the warnings a read leaves are the model's) and no journal entry.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CATALOG, TOOL_NAMES } from '../../src/catalog.generated.js';
import type { components } from '../../src/http/generated/api.js';
import { ALL_TOOLS } from '../../src/tools/index.js';
import { flowsGet } from '../../src/tools/flows/get.js';
import { flowsList } from '../../src/tools/flows/list.js';
import { FLOW_COLLECTIONS, registerFlowRoutes } from '../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../fake-backend/routes/lookup.js';
import type { Fake } from '../fake-backend/server.js';
import { seedShop } from '../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../golden/index.js';
import { createTestClock } from '../helpers/clock.js';
import { toolRig, type ToolRig } from '../helpers/rig.js';

type FlowDetail = components['schemas']['FlowDetail'];

/** The plain reads of the panel; the reads that handle secrets are held by panelSecretReads.test.ts. */
const PANEL_TOOLS = [
  'project_get_docs',
  'flows_list',
  'flows_get',
  'scenario_list',
  'scenario_list_compositions',
  'data_get_slots',
  'run_get_profiles',
  'run_plan',
  'run_get_saved',
  'run_list',
  'results_compare_runs',
  'project_get_endpoints',
  'project_list_notes',
] as const;

const withFromPanel = TOOL_NAMES.filter((name) =>
  CATALOG[name].arguments?.some((argument) => argument.name === 'from_panel'),
);

describe('from_panel on the reads of the panel', () => {
  it('the catalog gives it to reads only, as an optional boolean that is false by default', () => {
    for (const name of withFromPanel) {
      const tool = CATALOG[name];
      // a read that handles secrets answers the panel a masked shape: test/tools/panelSecretReads.test.ts
      expect(['read', 'read+secret'], name).toContain(tool.class);
      expect(tool.consent.level, name).toBe(1);
      expect(tool.arguments?.find((argument) => argument.name === 'from_panel')).toMatchObject({
        type: 'boolean',
        default: false,
        from_state: null,
      });
    }
    for (const name of PANEL_TOOLS) expect(withFromPanel, name).toContain(name);
    expect(withFromPanel).toContain('process_get_status');
    expect(withFromPanel).toContain('process_watch');
  });

  it.each(PANEL_TOOLS)(
    '%s takes from_panel in its strict input, and nothing else is new',
    (name) => {
      const tool = ALL_TOOLS.find((item) => item.name === name);
      expect(tool, name).toBeDefined();
      const shape = (tool?.input as unknown as { shape: Record<string, unknown> }).shape;
      expect(Object.keys(shape).sort()).toEqual(
        [...(CATALOG[name].arguments ?? []).map((argument) => argument.name), 'format'].sort(),
      );
      // a tool may need other arguments: only the issues about `from_panel` and unknown keys count
      const issues = (value: unknown): string[] =>
        (tool?.input.safeParse(value).error?.issues ?? []).map(
          (issue) => `${issue.code}:${issue.path.join('.')}`,
        );
      expect(issues({ from_panel: true }).filter((i) => i.endsWith('from_panel'))).toEqual([]);
      expect(issues({ from_panel: 'yes' })).toContain('invalid_type:from_panel');
      expect(issues({ from_panel: true, other: 1 })).toContain('unrecognized_keys:');
    },
  );
});

const PROJECT = SHOP_IDS.project;
const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: PROJECT, name: 'shop' },
  }),
};

interface StateFile {
  process: Record<
    string,
    { rev?: number; problems?: { code: string }[]; log: unknown[]; reads: unknown[] }
  >;
}

async function rig(): Promise<ToolRig> {
  return toolRig({
    tools: [flowsList, flowsGet],
    world: (fake: Fake) => {
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      seedShop(fake.store, { stage: 'flows' });
      const items = fake.store.collection<FlowDetail>(FLOW_COLLECTIONS.flows);
      const [first] = items.list((flow) => flow.project_id === PROJECT);
      items.update((first as FlowDetail).id, {
        needs_input: [
          {
            kind: 'auth',
            field: 'auth.token',
            definite: false,
            question: 'Which account logs in?',
            why: 'Replayed.',
          },
        ],
      });
    },
    clock: createTestClock(Date.parse('2026-11-26T12:00:00Z')),
    env: { LOADCRAFT_LOCALE: 'en' },
    files: BOUND,
  });
}

const stateOf = (r: ToolRig): StateFile | undefined => {
  try {
    return JSON.parse(
      readFileSync(join(r.workspace, 'loadcraft', '.cache', 'state.json'), 'utf8'),
    ) as StateFile;
  } catch {
    return undefined;
  }
};
const warnings = (r: ToolRig): number =>
  Object.values(stateOf(r)?.process ?? {})
    .flatMap((process) => process.problems ?? [])
    .filter((problem) => problem.code === 'flows_need_input').length;

describe('a read with from_panel leaves the state alone', () => {
  it('flows_list: the model’s call writes the warning of open questions, the panel’s call does not', async () => {
    const panel = await rig();
    const result = await panel.call('flows_list', { from_panel: true, format: 'data' });
    expect(result.isError, result.text).toBe(false);
    expect(warnings(panel)).toBe(0);
    const entries = Object.values(stateOf(panel)?.process ?? {}).flatMap((process) => [
      ...process.log,
      ...process.reads,
    ]);
    expect(entries).toHaveLength(0);

    const model = await rig();
    await model.call('flows_list', {});
    expect(warnings(model)).toBe(1);
  });
});

describe('flows_get with from_panel', () => {
  it('answers the outline as data, writes no entry and leaves the warning of open questions to the model', async () => {
    const panel = await rig();
    const listed = JSON.parse(
      (await panel.call('flows_list', { from_panel: true, format: 'data' })).text,
    ) as { flows: { id: string }[] };
    const [first] = listed.flows;
    const result = await panel.call('flows_get', {
      flow_id: first?.id,
      from_panel: true,
      format: 'data',
    });
    expect(result.isError, result.text).toBe(false);
    const data = JSON.parse(result.text.split('\n')[0] ?? '') as {
      outline: { steps: { num: string }[] };
    };
    expect(data.outline.steps.length).toBeGreaterThan(0);
    expect(warnings(panel)).toBe(0);
    const entries = Object.values(stateOf(panel)?.process ?? {}).flatMap((process) => [
      ...process.log,
      ...process.reads,
    ]);
    expect(entries).toHaveLength(0);

    const model = await rig();
    const asked = await model.call('flows_get', { flow_id: first?.id });
    expect(asked.isError, asked.text).toBe(false);
    expect(warnings(model)).toBe(1);
  });
});
