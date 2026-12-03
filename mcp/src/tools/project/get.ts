// `project_get` (module project): the profile of the bound project field by field (the names
// `project_set_profile` takes), the fields the analysis was unsure of, where the applied values came
// from (the provenance the backend recorded at apply: a field applied without the user settling it
// is unsure too), and on request its statistics, the readiness of its setup and its log server.
// Read-only.
// The name, the description, the class, the consent level, the annotations and the log templates
// are the catalog's (meta.generated.ts); this file holds the input, the reads and the view. The
// profile itself is read and shown by `profile.ts`.
// Log: args "include={include}", result "{name}": the log values carry the list of the includes and
// the project's name, masked as the data shows it.

import * as z from 'zod';

import { provenanceOf, unmetSteps, UNSETTLED_STATUSES } from '../../contract/setupGate.js';
import type { ToolContext } from '../../context.js';
import { callOperation, settleAll } from '../../http/operation.js';
import {
  renderProjectGet,
  type ProjectGetData,
  type ProjectStats,
  type ProvenanceLine,
} from '../../render/views/projectProfile.js';
import { projectIdOf } from '../kit/transitional.js';
import { content, masked } from '../moduleCall.js';
import { moduleTool } from '../moduleTool.js';
import { openUncertain, readProfile, shownProfile, type ShownProfile } from './profile.js';
import { PROJECT_GET } from './meta.generated.js';

const INCLUDE = ['stats', 'setup', 'telemetry'] as const;

const options = (ctx: ToolContext) => ({ signal: ctx.signal, secrets: ctx.secrets });

async function statsOf(ctx: ToolContext, projectId: string): Promise<ProjectStats> {
  const data = await callOperation(
    ctx.services.http,
    'get_project_stats_api_v1_projects__project_id__stats_get',
    { path: { project_id: projectId } },
    options(ctx),
  );
  return {
    flows: data.total_flows,
    runs: data.total_executions,
    passRate: data.pass_rate,
    lastRunAt: data.last_executed_at ?? null,
  };
}

/** The readiness of the setup and where the applied profile fields came from. */
async function setupOf(
  ctx: ToolContext,
  projectId: string,
): Promise<{
  readonly setup: NonNullable<ProjectGetData['setup']>;
  readonly provenance: ProvenanceLine[];
}> {
  const data = await callOperation(
    ctx.services.http,
    'get_setup_status_api_v1_projects__project_id__setup_status_get',
    { path: { project_id: projectId } },
    options(ctx),
  );
  const provenance = provenanceOf(data.profile?.field_provenance).map((entry): ProvenanceLine => ({
    field: entry.field,
    sources: entry.sources,
    confidence: entry.confidence,
    status: entry.status,
    ...(UNSETTLED_STATUSES.has(entry.status) && entry.rationale !== null
      ? { rationale: entry.rationale }
      : {}),
  }));
  return { setup: { complete: data.setup_complete, missing: unmetSteps(data) }, provenance };
}

/** The label of the log server only (masked as a third party's name): its address may carry credentials. */
async function telemetryOf(ctx: ToolContext, projectId: string): Promise<{ label: string } | null> {
  const data = await callOperation(
    ctx.services.http,
    'get_telemetry_source_api_v1_projects__project_id__telemetry_source_get',
    { path: { project_id: projectId } },
    options(ctx),
  );
  return data.telemetry_source == null
    ? null
    : { label: content(ctx, data.telemetry_source.label, 120) };
}

/**
 * The profile as a view shows it: the texts the project's own people wrote (notes, endpoints, domains) pass the
 * mask of a third party's text, whole and as they are (no cut, line breaks kept), the other values stay.
 */
function maskedProfile(ctx: ToolContext, profile: ShownProfile): ShownProfile {
  const mask = (value: unknown): unknown => {
    if (typeof value === 'string') return masked(ctx, value);
    if (Array.isArray(value)) return value.map(mask);
    return value;
  };
  return Object.fromEntries(
    Object.entries(profile).map(([field, value]) => [field, mask(value)]),
  ) as ShownProfile;
}

export const projectGet = moduleTool(PROJECT_GET, {
  title: 'Get the profile of a LoadCraft project',
  input: {
    include: z
      .array(z.enum(INCLUDE))
      .max(INCLUDE.length)
      .optional()
      .describe(
        'Also show: stats (flows, runs, pass rate), setup (what setup still misses), telemetry ' +
          '(the log server). Default: the profile only.',
      ),
  },
  async run(ctx, args) {
    const projectId = projectIdOf(ctx, undefined);
    const include = new Set(args.include ?? []);
    const [stored, stats, gate, telemetry] = await settleAll([
      readProfile(ctx, projectId),
      include.has('stats') ? statsOf(ctx, projectId) : undefined,
      setupOf(ctx, projectId),
      include.has('telemetry') ? telemetryOf(ctx, projectId) : undefined,
    ]);
    const recorded = gate.provenance
      .filter((entry) => UNSETTLED_STATUSES.has(entry.status))
      .map((entry) => entry.field);
    // the name is shown masked, its secrets registered (FIX-76)
    const name = content(ctx, stored.name, 120);
    const data: ProjectGetData = {
      project: { id: projectId, name },
      profile: maskedProfile(ctx, shownProfile(stored.stored)),
      uncertain: [...new Set([...openUncertain(ctx.state.process()), ...recorded])],
      ...(gate.provenance.length === 0 ? {} : { provenance: gate.provenance }),
      ...(stats === undefined ? {} : { stats }),
      ...(include.has('setup') ? { setup: gate.setup } : {}),
      ...(telemetry === undefined ? {} : { telemetry }),
    };
    return {
      status: 'done',
      data,
      links: [ctx.services.links.projectProfile(projectId)],
      update: {
        log: { values: { include: [...include].join(','), name } },
      },
    };
  },
  render: renderProjectGet,
});
