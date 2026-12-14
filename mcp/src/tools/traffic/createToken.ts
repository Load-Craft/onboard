// `traffic_create_token` (module traffic): Create a push token; its secret is written to a local
// file and never returned.
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the view.
// Consent: level 3, reason `secret`, on the gate of a tool that issues a secret (`asksForSecret`): the
// card in the question the call ends with every time, nothing runs without the user's yes, and the kit refuses a card,
// an answer, a state update or an error that holds the secret. The card reads the tokens (a name an active
// token has is refused before any question) and is bound to the name and the number of active tokens.
// The secret: `callBackend` registers it with the secret scope of the call before the answer is returned;
// it is then written to `loadcraft/secrets/traffic-push-<token id>.env` (mode 0600, created with O_EXCL,
// never overwritten, in a folder git ignores: `workspace/secretFile.ts`) and goes nowhere else. The file is
// named by the token's id, not its prefix: the prefix is a piece of the secret and a name is shown
// everywhere. When the file cannot be written, the token just issued is revoked (best effort) and the
// error says whether that worked; the secret is in no error.
// Log: args "Create a traffic push token", result "token {name} created; secret in {path}": the data of the
// result carries the fields. Undo: `traffic_delete` of kind token (`update.log.undo_args`).
// Card: "Create a traffic push token"; fields: Name, Secret written to.

import * as z from 'zod';

import { canonical } from '../../consent/confirmCard.js';
import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import type { OpOutput } from '../../http/operation.js';
import {
  cardViewCreateToken,
  renderCreateToken,
  type CreateTokenData,
  type CreateTokenFacts,
} from '../../render/traffic/createToken.js';
import { SecretFileError, writeSecretFile } from '../../workspace/secretFile.js';
import { callBackend, content, type BodyOf, type CallContext } from '../moduleCall.js';
import { projectIdOf } from '../moduleState.js';
import { moduleTool } from '../moduleTool.js';
import { withStartLock } from '../run/start.js';
import { revokeIngestToken } from './delete.js';
import { TRAFFIC_CREATE_TOKEN } from './meta.generated.js';

/** POST /projects/{project_id}/production-traffic/tokens (REST API v1) */
export function createIngestToken(
  ctx: CallContext,
  path: { readonly project_id: string },
  body: BodyOf<'create_ingest_token_api_v1_projects__project_id__production_traffic_tokens_post'>,
): Promise<
  OpOutput<'create_ingest_token_api_v1_projects__project_id__production_traffic_tokens_post'>
> {
  return callBackend(
    ctx,
    'create_ingest_token_api_v1_projects__project_id__production_traffic_tokens_post',
    { path, body },
  );
}

/** GET /projects/{project_id}/production-traffic/tokens (REST API v1) */
function listIngestTokens(
  ctx: CallContext,
  path: { readonly project_id: string },
): Promise<
  OpOutput<'list_ingest_tokens_api_v1_projects__project_id__production_traffic_tokens_get'>
> {
  return callBackend(
    ctx,
    'list_ingest_tokens_api_v1_projects__project_id__production_traffic_tokens_get',
    { path },
  );
}

const NAME_LIMIT = 100;
/** A prefix this long is a piece of the secret, not an identifier: only its start is shown. */
const LONG_PREFIX = 14;
const FILE_PREFIX = 'traffic-push-';
const SAFE_ID = /^[0-9a-fA-F-]{36}$/u;

const key = (name: string): string => name.trim().normalize('NFC').toLowerCase();

/** Reads the tokens and refuses a name an active token has: the facts the card is bound to. */
async function assess(
  ctx: ToolContext,
  projectId: string,
  name: string,
): Promise<CreateTokenFacts> {
  const list = await listIngestTokens(ctx, { project_id: projectId });
  const active = (list.tokens ?? []).filter((token) => token.revoked_at == null);
  if (active.some((token) => key(token.label) === key(name))) {
    throw new ToolError('traffic_token_name_taken', {
      params: { name: content(ctx, name.trim(), NAME_LIMIT) },
    });
  }
  return { name: content(ctx, name.trim(), NAME_LIMIT), active: active.length };
}

/** Revokes the token that was just issued; whether that worked, never why it did not. */
async function revoke(ctx: ToolContext, projectId: string, tokenId: string): Promise<boolean> {
  try {
    await revokeIngestToken(ctx, { project_id: projectId, token_id: tokenId });
    return true;
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    ctx.log.warn('the token that was issued could not be revoked', { tokenId });
    return false;
  }
}

export const trafficCreateToken = moduleTool(TRAFFIC_CREATE_TOKEN, {
  title: 'Create a traffic push token',
  input: {
    name: z
      .string()
      .min(1)
      .max(100)
      .describe(
        'A name for the token (shown in the token list), e.g. the system that will push traffic.',
      ),
  },
  async card(ctx, args) {
    const projectId = projectIdOf(ctx, undefined);
    return { facts: await assess(ctx, projectId, args.name) };
  },
  cardView: cardViewCreateToken,
  async run(ctx, args, facts) {
    const projectId = projectIdOf(ctx, undefined);
    return withStartLock(projectId, 'push-token', async () => {
      const now = await assess(ctx, projectId, args.name);
      if (canonical(now) !== canonical(facts)) {
        throw new ToolError('traffic_token_changed', { params: { name: now.name } });
      }
      const issued = await createIngestToken(
        ctx,
        { project_id: projectId },
        { label: args.name.trim() },
      );
      // known to the scope already (`callBackend`); registered again so that nothing below can miss it
      if (issued.secret !== '') ctx.secrets.add(issued.secret);
      const refuse = async (
        code: 'traffic_token_file_failed' | 'traffic_token_no_secret',
        reason: string,
      ): Promise<never> => {
        const revoked = await revoke(ctx, projectId, issued.id);
        throw new ToolError(code, {
          params: {
            reason,
            id: SAFE_ID.test(issued.id) ? issued.id : '(see traffic_get_push_setup)',
            state: ctx.t(
              revoked ? 'traffic_create_token.revoked' : 'traffic_create_token.not_revoked',
              {
                id: SAFE_ID.test(issued.id) ? issued.id : '',
              },
            ),
          },
        });
      };
      if (issued.secret === '') return refuse('traffic_token_no_secret', '');
      if (!SAFE_ID.test(issued.id)) return refuse('traffic_token_file_failed', 'unsafe_name');
      let path: string;
      try {
        path = writeSecretFile(
          ctx.config.workspaceRoot,
          `${FILE_PREFIX}${issued.id}.env`,
          `LOADCRAFT_INGEST_TOKEN=${issued.secret}\n`,
        );
      } catch (error) {
        return refuse(
          'traffic_token_file_failed',
          error instanceof SecretFileError ? error.reason : 'io',
        );
      }
      const data: CreateTokenData = {
        token_id: issued.id,
        name: now.name,
        // a prefix as long as a piece of the secret is not shown at all: the mask of the call hides any start of
        // the secret it knows, so a cut prefix would come out as a mark; a short one is a name, shown whole
        prefix:
          issued.prefix.length >= LONG_PREFIX ? null : content(ctx, issued.prefix, LONG_PREFIX),
        path,
        created_at: issued.created_at,
      };
      return {
        status: 'done' as const,
        data,
        update: {
          log: {
            values: { name: data.name, path },
            undo_args: { undo_tool: 'traffic_delete', kind: 'token', item_id: issued.id },
          },
        },
      };
    });
  },
  render: renderCreateToken,
});
