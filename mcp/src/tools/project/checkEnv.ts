// `project_check_env`: the connection test of the environments of the bound project, from
// LoadCraft's servers: one probe of the API address and one of the frontend address of each
// environment (or of the one named), a few at a time. A private address LoadCraft refuses
// (`blocked`) or a host that does not answer is a result, not an error.

import * as z from 'zod';

import {
  listEnvironmentRecords,
  testConnection,
  type ConnectionCheck,
  type EnvironmentRecord,
} from '../../api/environments.js';
import { getSetupSnapshot, getStoredOpenapi } from '../../api/setup.js';
import type { ToolContext } from '../../context.js';
import { getCompat } from '../../api/status.js';
import { transitionalModuleTool } from '../kit/transitionalConsent.js';
import { PROJECT_CHECK_ENV } from './meta.generated.js';
import {
  renderCheckEnv,
  type CheckEnvData,
  type CheckedEnvironment,
} from '../../render/views/projectSetup.js';
import { createResolver } from '../../resolve/handles.js';
import type { ProcessUpdateInput } from '../../workspace/reducer.js';
import { inBatches, PROBES_AT_ONCE } from './environments.js';
import { checkConformance, conformanceNote } from './setup.js';
import { HEADER_REJECTED, headerVerdict, type HeaderVerdict } from './headerCheck.js';
import { content } from '../moduleCall.js';

const input = z.strictObject({
  environment: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('Environment to test; default: every environment of the project.'),
});

const NOTE_LIMIT = 200;
/** Environments a note names before it says how many more there are. */
const NOTE_NAMES = 3;

/** The status of the first probed address of an environment the call has just probed that did not answer. */
function failedNow(check: ConnectionCheck): string | undefined {
  return [check.api, ...(check.frontend === undefined ? [] : [check.frontend])].find(
    (probe) => probe.status !== 'ok',
  )?.status;
}

/**
 * Why the project does not pass the gate: the environments that did not answer or were never
 * checked, by name (masked), judged from the backend's last probe of every environment of the
 * project, with the ones this call probed taken from its answers. Undefined when all answer.
 */
function unansweredNote(
  all: readonly EnvironmentRecord[],
  probed: ReadonlyMap<string, ConnectionCheck>,
  shown: (name: string) => string,
): string | undefined {
  const lines = all.flatMap((record): string[] => {
    const fresh = probed.get(record.id);
    if (fresh !== undefined) {
      const status = failedNow(fresh);
      return status === undefined ? [] : [`${shown(record.name)}: ${status}`];
    }
    if (record.probe.state === 'ok') return [];
    return [
      record.probe.state === 'never'
        ? `${shown(record.name)}: never checked`
        : `${shown(record.name)}: ${record.probe.code ?? 'unknown'}`,
    ];
  });
  if (lines.length === 0) return undefined;
  const more = lines.length - NOTE_NAMES;
  const list = lines.slice(0, NOTE_NAMES).join(', ');
  return `environments not answering: ${list}${more > 0 ? ` and ${String(more)} more` : ''}`.slice(
    0,
    NOTE_LIMIT,
  );
}

/**
 * Whether the target accepts the fixed headers of the default environment, from the GETs the
 * conformance probe sent with them and the active documentation; undefined when the probe did not
 * run or sent no fixed header. Header names and the operation are masked; no value is ever read.
 */
async function fixedHeaderCheck(
  ctx: ToolContext,
  projectId: string,
  conformance: Awaited<ReturnType<typeof checkConformance>>,
): Promise<HeaderVerdict | undefined> {
  if (conformance?.result.state !== 'checked' || conformance.probes === undefined) return undefined;
  const sent = conformance.result.headersSent ?? [];
  if (sent.length === 0) return undefined;
  const stored = await getStoredOpenapi(ctx, projectId);
  const verdict = headerVerdict(stored?.content, sent, conformance.probes);
  if (verdict === undefined) return undefined;
  const headers = verdict.headers.map((name) => content(ctx, name, 60));
  if (verdict.operation === undefined) return { ...verdict, headers };
  return { ...verdict, headers, operation: content(ctx, verdict.operation, 160) };
}

/** What a verdict on the fixed headers says about `project.env_checked`; undefined: nothing. */
function headerNote(verdict: HeaderVerdict | undefined): string | undefined {
  if (verdict === undefined || verdict.operation === undefined) return undefined;
  const headers = verdict.headers.join(', ');
  const answer = `${verdict.operation} answered ${String(verdict.status)}`;
  if (verdict.state === 'rejected') {
    return `${HEADER_REJECTED}: fixed header ${headers} rejected, ${answer}`;
  }
  if (verdict.state === 'unknown') return `fixed header ${headers} not verified, ${answer}`;
  return undefined;
}

/**
 * What the call changes in the process: whether EVERY environment of the project answers (the ones
 * probed now and the others by the backend's last probe), when the default environment was probed
 * against the documentation, serves every documented GET operation, and whether the target accepts
 * its fixed headers (rejected fails the check; a status that names no cause leaves it undecided).
 */
function checkedUpdate(
  unanswered: string | undefined,
  environments: number,
  probed: ReturnType<typeof conformanceNote>,
  header?: HeaderVerdict,
): ProcessUpdateInput {
  // a project without environments has nothing that answers
  if (environments === 0 || unanswered !== undefined) {
    return {
      checks: {
        project: {
          env_checked: { ok: false, ...(unanswered === undefined ? {} : { note: unanswered }) },
        },
      },
    };
  }
  // an environment that answers but confirmed no documented GET stays undecided (null)
  const docsOk = probed === undefined ? true : probed.ok;
  const fromHeader = headerNote(header);
  const ok =
    header?.state === 'rejected'
      ? false
      : fromHeader !== undefined && docsOk !== false
        ? null
        : docsOk;
  const notes = [
    ...(fromHeader === undefined ? [] : [fromHeader]),
    ...(probed === undefined ? [] : [probed.note]),
  ];
  return {
    checks: {
      project: {
        env_checked: {
          ok,
          ...(notes.length === 0 ? {} : { note: notes.join('; ').slice(0, NOTE_LIMIT) }),
        },
      },
    },
  };
}

export const projectCheckEnv = transitionalModuleTool(PROJECT_CHECK_ENV, {
  title: 'Test the connection of LoadCraft environments',
  description:
    'Check an environment: probe its address; conformance with the docs only once they exist. ' +
    'Sends requests to the target. LoadCraft probes the API address and the frontend address of ' +
    'every environment of the bound project (or of the one named) from its servers and reports ' +
    'whether each answers (blocked: a private address LoadCraft cannot reach; unreachable, a TLS ' +
    'error or too many redirects: the address does not answer properly). When the project has ' +
    'documentation, the default environment is also checked for the documented GET operations ' +
    '(skipped when it is protected), and whether the target accepts its fixed headers ' +
    '(env_header_rejected names the header and the status, never a value). ' +
    'No test can run on an environment that does not answer.',
  input,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  async run(ctx, args) {
    await getCompat(ctx);
    const resolver = createResolver(ctx);
    const project = await resolver.project();
    const named =
      args.environment === undefined
        ? undefined
        : await resolver.environment(project.id, args.environment);
    const all = await listEnvironmentRecords(ctx, project.id);
    const records = all.filter((record) => named === undefined || record.id === named.id);
    const checks = await inBatches(records, PROBES_AT_ONCE, (record) =>
      testConnection(ctx, project.id, record.id),
    );
    // The documentation is probed on the default environment once the project has it; a project
    // being set up gets it with the analysis, and `project_apply_setup` probes it then.
    const probeDocs =
      records.some((record) => record.isDefault) &&
      (await getSetupSnapshot(ctx, project.id)).hasOpenapi;
    const conformance = probeDocs ? await checkConformance(ctx, project.id, records) : undefined;
    const headerCheck = await fixedHeaderCheck(ctx, project.id, conformance);
    const fresh = new Map<string, ConnectionCheck>();
    const environments = records.map((record, index): CheckedEnvironment => {
      const check = checks[index];
      if (check === undefined) throw new Error(`no connection test for ${record.name}`);
      fresh.set(record.id, check);
      // what runs on it are held to: its own protection and limits, or those its parent passes on
      const caps = record.effectiveCaps;
      const hasCaps = caps.maxVu !== undefined || caps.maxRps !== undefined;
      return {
        // the name is shown masked, its secrets registered (FIX-76)
        name: content(ctx, record.name, 120),
        default: record.isDefault,
        protected: record.effectiveProtected,
        ...(hasCaps ? { caps } : {}),
        api: check.api,
        ...(check.frontend === undefined ? {} : { frontend: check.frontend }),
        ...(conformance?.environment === record.name ? { conformance: conformance.result } : {}),
        ...(conformance?.environment === record.name && headerCheck !== undefined
          ? { headerCheck }
          : {}),
      };
    });
    const data: CheckEnvData = { environments };
    // the check is about the project: the environments this call did not probe count by the
    // backend's last probe of them, so one answering environment does not pass the others
    const unanswered = unansweredNote(all, fresh, (name) => content(ctx, name, 120));
    return {
      status: 'done',
      data,
      update: checkedUpdate(unanswered, all.length, conformanceNote(conformance), headerCheck),
    };
  },
  render: renderCheckEnv,
});
