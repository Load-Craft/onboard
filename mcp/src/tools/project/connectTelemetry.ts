// `project_connect_telemetry`: connects the customer's log server as a source of evidence for the
// diagnosis. The server is probed from the LoadCraft side first (nothing is stored when it does not
// answer); then the person says yes in the dialog of the client (`confirmOnce`), and only then is it
// saved with the tools the backend will call. The model chose the address, and what that server
// answers goes into the diagnosis, so a person approves it: the question names the origin of the
// address (never its path), the label, the source it replaces and the tools; no value of a secret.
// The probe comes before the question: it stores nothing and sends only the address, and it gives the
// question the tools the server really offers (and spares the person a question about a server that
// does not answer).

import type { ToolContext } from '../../context.js';
import * as z from 'zod';

import { getCompat } from '../../api/status.js';
import {
  probeTelemetrySource,
  readTelemetrySource,
  saveTelemetrySource,
  type TelemetryToolInfo,
} from '../../api/telemetry.js';
import { confirmOnce } from '../../consent/ask.js';
import { ToolError } from '../../errors.js';
import { LoadcraftApiError, quotesBackendText } from '../../http/apiError.js';
import { transitionalModuleTool } from '../kit/transitionalConsent.js';
import { PROJECT_CONNECT_TELEMETRY } from './meta.generated.js';
import { inline } from '../../render/primitives.js';
import {
  renderSetTelemetrySource,
  type TelemetryData,
  type TelemetryToolView,
} from '../../render/views/setTelemetrySource.js';
import { createResolver, type Handle } from '../../resolve/handles.js';
import { content } from '../moduleCall.js';

/** Longest backend sentence quoted back to the model. */
const DETAIL_LIMIT = 200;
/** Longest name or label the question shows. */
const MAX_LABEL = 120;

/** Scheme, host and port of an address: never its path, which may carry a secret; null for no address. */
function originOf(address: string): string | null {
  try {
    return new URL(address).origin;
  } catch {
    return null;
  }
}

/**
 * The person's yes before the source is saved, in the dialog of the client: the project, the origin and
 * the label of the server, the source it replaces, the tools the backend may call. A no, a closed dialog
 * or a client that cannot ask ends with `consent_missing` and nothing is saved.
 */
async function askBeforeSaving(
  ctx: ToolContext,
  project: Handle,
  source: { readonly label: string; readonly url: string },
  enabled: readonly string[],
): Promise<void> {
  const current = await readTelemetrySource(ctx, project.id);
  const server = (address: string, label: string): Record<string, string> => ({
    origin: content(ctx, originOf(address) ?? '—', MAX_LABEL),
    label: content(ctx, label, MAX_LABEL),
  });
  const lines = [
    ctx.t('project_connect_telemetry.question', {
      project: content(ctx, project.name, MAX_LABEL),
    }),
    ctx.t('project_connect_telemetry.question.server', server(source.url, source.label)),
    ...(current === null
      ? []
      : [ctx.t('project_connect_telemetry.question.replaces', server(current.url, current.label))]),
    enabled.length === 0
      ? ctx.t('project_connect_telemetry.question.no_tools')
      : ctx.t('project_connect_telemetry.question.tools', {
          tools: enabled.map((name) => content(ctx, name, MAX_LABEL)).join(', '),
        }),
    ctx.t('project_connect_telemetry.question.no_credentials'),
  ];
  const question = ctx.secrets.scrub(lines.join('\n'));
  const refusal = new ToolError('consent_missing', {
    params: { link: ctx.services.links.projects().url },
  });
  confirmOnce(ctx, `project_connect_telemetry:${project.id}`, question, refusal);
}

const input = z.object({
  label: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe('Short name of the log server, 1-60 characters.'),
  url: z
    .string()
    .describe(
      'Address (https) of the log server that speaks MCP over HTTP and is reachable from the ' +
        'internet; no sign-in details in the address.',
    ),
  enabled_tools: z
    .array(z.string().min(1))
    .optional()
    .describe(
      'Names of the server tools the diagnosis may call; default: every tool that needs only ' +
        'the start and end of the test.',
    ),
});

/** Rejects, before anything is sent, an address that carries sign-in details or is not https. */
function checkUrl(raw: string): void {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new ToolError('telemetry_url_invalid', {
      message: 'The address is not a valid address.',
    });
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new ToolError('telemetry_url_credentials', {
      message: 'The address must not contain sign-in details.',
    });
  }
  // A secret may ride in the query or the fragment as well; the backend refuses both for the same reason.
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new ToolError('telemetry_url_query', {
      message: 'The address must not carry a query or a fragment.',
    });
  }
  if (parsed.protocol !== 'https:') {
    throw new ToolError('telemetry_url_scheme', { message: 'The address must use https.' });
  }
}

/** The tools of the view: what the server offers, then enabled names it does not offer. */
function toolViews(
  ctx: ToolContext,
  offered: readonly TelemetryToolInfo[],
  enabled: readonly string[],
): TelemetryToolView[] {
  const on = new Set(enabled);
  const known = new Set(offered.map((tool) => tool.name));
  const fromServer = offered.map((tool): TelemetryToolView => {
    const isOn = on.has(tool.name);
    return {
      // the telemetry server's names are a third party's text, shown masked (FIX-76)
      name: content(ctx, tool.name, 120),
      eligible: tool.eligible,
      enabled: isOn,
      ...(tool.eligible ? {} : { reason: 'extra_input' as const }),
    };
  });
  const missing = enabled
    .filter((name) => !known.has(name))
    .map((name): TelemetryToolView => ({
      name: content(ctx, name, 120),
      eligible: false,
      enabled: true,
      reason: 'not_offered',
    }));
  return [...fromServer, ...missing];
}

export const projectConnectTelemetry = transitionalModuleTool(PROJECT_CONNECT_TELEMETRY, {
  title: 'Connect a log server',
  description:
    "Connects the customer's log server (MCP over HTTP, reachable from the internet) as a source " +
    'of evidence for the diagnosis, and checks the connection. The backend calls only the tools ' +
    'whose required inputs are start and end, for the whole test plus two minutes on each side. ' +
    'Replaces the source the project had. A local (stdio) server cannot be used. Before it is ' +
    'saved the server asks the user in the dialog of the client (the server address without its ' +
    'path, the label, the source it replaces, the tools); a no saves nothing (consent_missing): ' +
    'do not repeat the call on your own.',
  input,
  annotations: { idempotentHint: true },
  async run(ctx, args) {
    checkUrl(args.url);
    const url = args.url.trim();
    // Fails with `backend_too_old` before anything is stored on a server the plugin cannot work with.
    await getCompat(ctx);
    const project = await createResolver(ctx).project();
    const { id } = project;
    let offered: TelemetryToolInfo[];
    try {
      offered = await probeTelemetrySource(ctx, id, url);
    } catch (error) {
      // 422: the address is refused (private network, not HTTP); 502: the server did not answer.
      if (error instanceof LoadcraftApiError && (error.status === 422 || error.status === 502)) {
        // A 502 carries the text of the log server's failure: not shown; only a 422 refusal is.
        const detail = quotesBackendText(error.status)
          ? inline(error.message, DETAIL_LIMIT)
          : ctx.t('error.detail.withheld');
        throw new ToolError('telemetry_unreachable', {
          message: 'LoadCraft could not reach the log server.',
          params: { detail },
          cause: error,
        });
      }
      throw error;
    }
    const requested =
      args.enabled_tools === undefined ? undefined : [...new Set(args.enabled_tools)];
    const enabled = requested ?? offered.filter((tool) => tool.eligible).map((tool) => tool.name);
    await askBeforeSaving(ctx, project, { label: args.label, url }, enabled);
    await saveTelemetrySource(ctx, id, { label: args.label, url, enabledTools: enabled });
    const data: TelemetryData = {
      label: args.label,
      connected: true,
      tools: toolViews(ctx, offered, enabled),
      window: 'whole_run_±120s',
    };
    return { status: 'done', data };
  },
  render: renderSetTelemetrySource,
});
