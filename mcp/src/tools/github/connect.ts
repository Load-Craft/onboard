// `github_connect` (module github): Connect the project to a GitHub repository with a personal access token
// read from an env file.
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the view.
// Log: args "Connect the project to {repo}", result "linked to {repo}": the data of the result carries `repo`.
// Consent: level 3, the reason `secret`, and the secret goes IN (the kit's `takesSecretIn`): the model gives
// the path of an env file and the name of a key, never a token (a `token` argument is refused by the strict
// schema). The plugin reads the value from the file inside the project directory (`workspace/envFile.ts`) the
// moment the card or the run needs it, registers it in the secret scope first, and sends it once, as the body
// of POST .../github/connect/token. The card holds the repository, the branch, the file, the key and the size
// and sha256 of the WHOLE file (never a hash of the token alone); a changed file is a new card.
// The first call reads the link (`github_get_status`'s read): linked to the same repository and branch ->
// `unchanged`, no card, nothing sent; linked to another repository -> `github_already_linked` (disconnect first).
// The yes: POST .../github/connect {repo_url, branch, hostname, auth_method: pat} (the backend stores the
// repository and makes no call to GitHub; it never touches an existing token), then POST .../connect/token.
// It replaces the token LoadCraft has for the project (said on the card). A token the backend rejects ->
// `github_token_rejected` with the backend's reason (masked); when the first step made a NEW link
// (`awaiting_token`) it is disconnected again, best effort, and the error says whether that worked; on a
// link that existed the old token still works and is left alone.
// Undo: `github_disconnect` (the log entry names it).

import * as z from 'zod';

import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import type { OpOutput } from '../../http/operation.js';
import {
  cardViewGithubConnect,
  renderGithubConnect,
  type ConnectData,
  type ConnectFacts,
} from '../../render/github/connect.js';
import { checkKey, readEnvEntries } from '../../workspace/envFile.js';
import { fileChanged } from '../../workspace/fileRead.js';
import { callBackend, content, type CallContext } from '../moduleCall.js';
import { projectIdOf } from '../moduleState.js';
import { moduleTool } from '../moduleTool.js';
import { LIMITS, refuseRule, thirdParty, thirdPartyOrNull } from '../kit/transitional.js';
import { disconnectGithub } from './disconnect.js';
import { getGithubStatus } from './getStatus.js';
import { isLinked } from './link.js';
import { GITHUB_CONNECT } from './meta.generated.js';

/** POST /projects/{project_id}/github/connect (REST API v1) */
export function connectGithub(
  ctx: CallContext,
  path: { readonly project_id: string },
  body: {
    readonly repo_url: string;
    readonly branch: string;
    readonly hostname: string;
    readonly auth_method: 'pat';
  },
): Promise<OpOutput<'connect_github_api_v1_projects__project_id__github_connect_post'>> {
  return callBackend(ctx, 'connect_github_api_v1_projects__project_id__github_connect_post', {
    path,
    body,
  });
}

/** POST /projects/{project_id}/github/connect/token (REST API v1) */
export function connectWithToken(
  ctx: CallContext,
  path: { readonly project_id: string },
  body: { readonly token: string },
): Promise<OpOutput<'connect_with_token_api_v1_projects__project_id__github_connect_token_post'>> {
  return callBackend(
    ctx,
    'connect_with_token_api_v1_projects__project_id__github_connect_token_post',
    { path, body },
  );
}

const HOST = 'github.com';
const NAME_PART = /^[A-Za-z0-9_.-]{1,100}$/u;
/** A branch name git accepts, near enough: no space, control character or any of ~ ^ : ? * [ \\ , and no `..`. */
function isBranchName(name: string): boolean {
  if (name.length < 1 || name.length > 200 || name.includes('..')) return false;
  return [...name].every((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code > 0x20 && code !== 0x7f && !'~^:?*[\\'.includes(char);
  });
}
const REASON_LIMIT = 200;

/** `owner/name` from `owner/name` or an https address on github.com; any other text is refused. */
function parseRepo(given: string): string {
  const text = given.trim();
  let path = text;
  if (/^[a-z][a-z0-9+.-]*:/iu.test(text)) {
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      return refuseRule('github_connect_repo');
    }
    if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== HOST) {
      return refuseRule('github_connect_repo');
    }
    // no userinfo (a token in the address), query or fragment
    if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
      return refuseRule('github_connect_repo');
    }
    path = url.pathname.replace(/^\/+|\/+$/gu, '');
  }
  const [owner, name, ...rest] = path.split('/');
  const bare = name?.replace(/\.git$/iu, '');
  if (
    owner === undefined ||
    bare === undefined ||
    rest.length > 0 ||
    !NAME_PART.test(owner) ||
    !NAME_PART.test(bare)
  ) {
    return refuseRule('github_connect_repo');
  }
  return `${owner}/${bare}`;
}

/** `owner/name` of the address the backend keeps, lower case, or null when it is not one on github.com. */
function repoOfLink(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  try {
    const parts = new URL(raw).pathname.replace(/^\/+|\/+$/gu, '').split('/');
    const [owner, name] = parts;
    return owner === undefined || name === undefined
      ? null
      : `${owner}/${name.replace(/\.git$/iu, '')}`.toLowerCase();
  } catch {
    return null;
  }
}

interface Args {
  readonly repo: string;
  readonly branch: string;
  readonly env_file: string;
  readonly token_key: string;
}

interface Prepared {
  readonly facts: ConnectFacts;
  /** The token as the file holds it, already in the secret scope; it never goes into a text. */
  readonly token: string;
  readonly projectId: string;
}

/** What the call checks locally and reads: the arguments, the file (the token goes into the scope at once), the link. */
async function prepare(ctx: ToolContext, args: Args): Promise<Prepared> {
  checkKey(args.token_key);
  // the file first: from here on the token is in the secret scope, so a call that carries it elsewhere (in the
  // address of the repository, say) has it hidden in every text and entry it makes
  const read = await readEnvEntries(ctx.config.workspaceRoot, args.env_file, ctx.secrets);
  const repo = parseRepo(args.repo);
  const branch = args.branch.trim();
  if (!isBranchName(branch)) refuseRule('github_connect_branch');
  const secret = read.entries.get(args.token_key);
  const shown = thirdParty(ctx, read.shown, LIMITS.name);
  if (secret === undefined) {
    throw new ToolError('env_key_missing', {
      details: { file: shown, keys: [args.token_key] },
      params: { file: shown, names: thirdParty(ctx, args.token_key, LIMITS.word) },
    });
  }
  const projectId = projectIdOf(ctx, undefined);
  return {
    token: secret.reveal(),
    projectId,
    facts: {
      repo,
      branch: thirdParty(ctx, branch, LIMITS.label),
      env_file: shown,
      token_key: thirdParty(ctx, args.token_key, LIMITS.word),
      size: read.size,
      sha256: read.sha256,
    },
  };
}

/** The link of the project now: the same repository and branch, another one, or none. */
async function linkNow(
  ctx: ToolContext,
  projectId: string,
  facts: ConnectFacts,
): Promise<'same' | 'other' | 'none'> {
  const status = await getGithubStatus(ctx, { project_id: projectId });
  if (!isLinked(status)) return 'none';
  const linked = repoOfLink(status.repo_url);
  if (linked !== facts.repo.toLowerCase()) return 'other';
  const branch = (status.branch ?? '').trim();
  return branch === '' || branch === facts.branch ? 'same' : 'other';
}

export const githubConnect = moduleTool(GITHUB_CONNECT, {
  title: 'Connect the project to a GitHub repository with a token from an env file',
  input: {
    repo: z
      .string()
      .min(1)
      .max(300)
      .describe('The repository: owner/name or its https URL on github.com.'),
    branch: z
      .string()
      .min(1)
      .max(200)
      .default('main')
      .describe('The branch to sync with; default: main.'),
    env_file: z
      .string()
      .min(1)
      .max(260)
      .describe(
        'An env file of the project directory (relative path) holding the access token; its values are never shown.',
      ),
    token_key: z
      .string()
      .min(1)
      .max(100)
      .default('GITHUB_TOKEN')
      .describe('The name of the key in env_file that holds the token; default: GITHUB_TOKEN.'),
  },
  async card(ctx, args) {
    const { facts, projectId } = await prepare(ctx, args);
    const link = await linkNow(ctx, projectId, facts);
    if (link === 'other') throw new ToolError('github_already_linked');
    if (link === 'same') {
      const data: ConnectData = {
        already: true,
        repo: facts.repo,
        branch: facts.branch,
        github_login: null,
        scopes: [],
        integration_id: null,
        env_file: facts.env_file,
        token_key: facts.token_key,
      };
      return { unchanged: data };
    }
    return { facts };
  },
  cardView: cardViewGithubConnect,
  async run(ctx, args, facts) {
    const prepared = await prepare(ctx, args);
    // the file as the person saw it on the card: another file, another card
    if (prepared.facts.sha256 !== facts.sha256 || prepared.facts.size !== facts.size) {
      throw fileChanged(facts.env_file);
    }
    const { projectId, token } = prepared;
    const path = { project_id: projectId };
    if ((await linkNow(ctx, projectId, facts)) !== 'none') {
      throw new ToolError('github_already_linked');
    }
    const first = await connectGithub(ctx, path, {
      repo_url: `https://${HOST}/${facts.repo}`,
      branch: facts.branch,
      hostname: HOST,
      auth_method: 'pat',
    });
    // a link this call made: the backend has no token for it yet; undone when the token is refused
    const created = first.status === 'awaiting_token';
    let answer: OpOutput<'connect_with_token_api_v1_projects__project_id__github_connect_token_post'>;
    try {
      answer = await connectWithToken(ctx, path, { token });
    } catch (error) {
      if (!(error instanceof LoadcraftApiError)) throw error;
      let undone: 'undone' | 'failed' | 'kept' = 'kept';
      if (created) {
        try {
          await disconnectGithub(ctx, path);
          undone = 'undone';
        } catch (failure) {
          if (ctx.signal.aborted || !(failure instanceof LoadcraftApiError)) throw failure;
          undone = 'failed';
        }
      }
      if (error.status !== 400 && error.status !== 422) throw error;
      // the words of LoadCraft's own error (it quotes GitHub's reason): a plain word after a colon is a word
      const reason = content(ctx, error.message, REASON_LIMIT, { documentation: true });
      const undoneText = ctx.t(`error.github_token_rejected.undone.${undone}`);
      throw new ToolError('github_token_rejected', {
        params: { reason, repo: facts.repo, undone: undoneText },
        cause: error,
      });
    }
    const data: ConnectData = {
      already: false,
      repo: facts.repo,
      branch: facts.branch,
      github_login: thirdPartyOrNull(ctx, answer.github_login, LIMITS.name),
      scopes: (answer.scopes ?? []).map((scope) => thirdParty(ctx, scope, LIMITS.word)),
      integration_id: answer.integration_id,
      env_file: facts.env_file,
      token_key: facts.token_key,
    };
    return {
      status: 'done',
      data,
      update: {
        checks: { github: { connected: { ok: true } } },
        log: { values: { repo: facts.repo }, undo_args: { undo_tool: 'github_disconnect' } },
      },
    };
  },
  render: renderGithubConnect,
});
