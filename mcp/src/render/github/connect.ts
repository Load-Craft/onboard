// The view of `github_connect` and of the lines of its consent card. The card names the repository and the
// branch, the file the token is read from (its path and the key, never a value) and the size and sha256 of
// the whole file. What the result shows of the link are texts of GitHub and of the project: masked and made
// one line by the tool. The token is in none of it: not its value, its length, its prefix or a hash of it.

import type { Translator } from '../../context.js';
import type { CardView } from '../consentCard.js';

/** What the card froze. `repo` is also the slot of the log entry. */
export interface ConnectFacts {
  /** `owner/name`, normalised. */
  readonly repo: string;
  readonly branch: string;
  /** The env file as the workspace spells it (relative). */
  readonly env_file: string;
  readonly token_key: string;
  /** Of the whole file, so a changed file is a new card. */
  readonly size: number;
  readonly sha256: string;
}

export interface ConnectData {
  /** True when the project was linked to this repository and branch already: nothing was sent. */
  readonly already: boolean;
  readonly repo: string;
  readonly branch: string;
  readonly github_login: string | null;
  readonly scopes: readonly string[];
  readonly integration_id: string | null;
  readonly env_file: string;
  readonly token_key: string;
}

const SHA_SHOWN = 16;

export function cardViewGithubConnect(facts: ConnectFacts, t: Translator): CardView {
  return {
    title: t('github_connect.card.title', { repo: facts.repo }),
    lines: [
      t('github_connect.card.repository', { repo: facts.repo }),
      t('github_connect.card.branch', { branch: facts.branch }),
      t('github_connect.card.token_from', { file: facts.env_file, key: facts.token_key }),
      t('github_connect.card.content', {
        size: String(facts.size),
        sha: facts.sha256.slice(0, SHA_SHOWN),
      }),
      t('github_connect.card.replaces'),
      t('github_connect.card.once'),
    ],
    undo: t('github_connect.card.undo'),
  };
}

export function renderGithubConnect(data: ConnectData, t: Translator): string {
  if (data.already) {
    return t('github_connect.already', { repo: data.repo, branch: data.branch });
  }
  return [
    t(data.github_login === null ? 'github_connect.done' : 'github_connect.done_as', {
      repo: data.repo,
      branch: data.branch,
      login: data.github_login ?? '',
    }),
    ...(data.scopes.length === 0
      ? []
      : [t('github_connect.scopes', { scopes: data.scopes.join(', ') })]),
    t('github_connect.undo'),
  ].join('\n');
}
