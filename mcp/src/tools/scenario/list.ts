// `scenario_list` (module scenario): List the project's scenarios: name, source flow, version,
// self-check state.
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the
// view. The names are what a person or the generator wrote, so they pass the mask of a third
// party's text (`content`); the artifact and the slot detail of the answer are never read.
// Log: args "", result "{count} scenarios": the data of the result carries the field.

import * as z from 'zod';

import type { OpOutput } from '../../http/operation.js';
import {
  renderScenarioList,
  type ScenarioItem,
  type ScenarioListData,
} from '../../render/scenario/list.js';
import { OLD_DOCS_CODE } from '../../flow/oldDocs.js';
import {
  itemFields,
  problemFlowIds,
  problemRefs,
  scenarioState,
  withRunning,
} from '../../status/itemStatus.js';
import { matchesQuery } from '../listQuery.js';
import { callBackend, content, type CallContext, type QueryOf } from '../moduleCall.js';
import { projectIdOf } from '../moduleState.js';
import { moduleTool } from '../moduleTool.js';
import { FROM_PANEL_INPUT, liveNamesOf } from '../panelRead.js';
import { DRIFT_PROBLEM } from './driftProblem.js';
import { SCENARIO_LIST } from './meta.generated.js';

/** GET /projects/{project_id}/gatling/scenarios (REST API v1) */
export function listScenarios(
  ctx: CallContext,
  path: { readonly project_id: string },
  query?: QueryOf<'list_scenarios_api_v1_projects__project_id__gatling_scenarios_get'>,
): Promise<OpOutput<'list_scenarios_api_v1_projects__project_id__gatling_scenarios_get'>> {
  return callBackend(ctx, 'list_scenarios_api_v1_projects__project_id__gatling_scenarios_get', {
    path,
    ...(query === undefined ? {} : { query }),
  });
}

const NAME_LIMIT = 120;

/** Most scenarios the list asks for; with a `query` the filter reads that many, whatever `limit` says. */
const MOST_SCENARIOS = 200;

type Summary =
  OpOutput<'list_scenarios_api_v1_projects__project_id__gatling_scenarios_get'>['scenarios'][number];

/** The operations that work on a scenario: its generation and its checks. */
const SCENARIO_OPERATIONS = ['scenario_generation', 'self_check', 'drift_check'] as const;

/** What the status of a row is read from beside the list: what the state file holds, and the live operations. */
interface PanelFacts {
  readonly drifted: ReadonlySet<string>;
  readonly staleFlows: ReadonlySet<string>;
  readonly live: ReadonlySet<string>;
}

function statusOf(
  scenario: Summary,
  name: string,
  facts: PanelFacts,
): ReturnType<typeof itemFields> {
  const check = scenario.self_check;
  const missing = new Set(check?.missing_slots ?? []);
  return itemFields(
    withRunning(
      scenarioState(
        {
          sourceFlowId: scenario.source_flow_id,
          slotMissing: scenario.feeder_slots.some(
            (slot) => slot.slot !== undefined && missing.has(slot.slot),
          ),
          selfCheck: check?.status ?? null,
          selfCheckOld: check !== null && check.scenario_version < scenario.current_version,
          drifted: facts.drifted.has(scenario.id),
        },
        facts.staleFlows,
      ),
      facts.live.has(name),
    ),
  );
}

function itemOf(ctx: CallContext, scenario: Summary, panel?: PanelFacts): ScenarioItem {
  const check = scenario.self_check;
  const name = content(ctx, scenario.name, NAME_LIMIT);
  return {
    id: scenario.id,
    name,
    source_flow_id: scenario.source_flow_id,
    source_flow_version: scenario.source_flow_version,
    version: scenario.current_version,
    self_check: check === null ? null : { status: check.status, version: check.scenario_version },
    generator_state: scenario.generator_state,
    slots: scenario.feeder_slots.length,
    updated_at: scenario.updated_at,
    ...(panel === undefined ? {} : statusOf(scenario, name, panel)),
  };
}

export const scenarioList = moduleTool(SCENARIO_LIST, {
  title: "List the project's scenarios",
  input: {
    limit: z
      .number()
      .int()
      .min(1)
      .max(200)
      .default(50)
      .describe('How many scenarios to return (1-200).'),
    query: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('Only the scenarios whose name contains this text (case and accents ignored).'),
    ...FROM_PANEL_INPUT,
  },
  async run(ctx, args) {
    const projectId = projectIdOf(ctx, undefined);
    const { query } = args;
    // the filter reads the names the view shows (masked), so a text found is a text the user can see
    const answer = await listScenarios(
      ctx,
      { project_id: projectId },
      { limit: query === undefined ? args.limit : MOST_SCENARIOS },
    );
    // the status of a row (the panel's reads only) comes from the list and from the state file: no request is added
    const problems = ctx.state.process()?.problems;
    const panel: PanelFacts | undefined = args.from_panel
      ? {
          drifted: problemRefs(problems, DRIFT_PROBLEM),
          staleFlows: problemFlowIds(problems, OLD_DOCS_CODE),
          live: liveNamesOf(ctx, SCENARIO_OPERATIONS),
        }
      : undefined;
    const read = answer.scenarios.map((scenario) => itemOf(ctx, scenario, panel));
    const found =
      query === undefined ? read : read.filter((item) => matchesQuery(query, [item.name]));
    const scenarios = query === undefined ? found : found.slice(0, args.limit);
    const data: ScenarioListData = {
      project_id: projectId,
      count: query === undefined ? answer.total : found.length,
      shown: scenarios.length,
      scenarios,
      ...(query === undefined ? {} : { filtered: true as const }),
      ...(query !== undefined && answer.total > read.length
        ? { searched: { read: read.length, total: answer.total } }
        : {}),
    };
    return { status: 'done', data };
  },
  render: renderScenarioList,
});
