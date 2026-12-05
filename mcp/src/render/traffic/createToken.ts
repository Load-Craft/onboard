// The view of `traffic_create_token` and of the lines of its consent card. The view names the file the secret is
// in and never the secret: the data holds the public prefix of the token (cut when it is as long as a piece of
// the secret) and the path, nothing else of it.

import type { Translator } from '../../context.js';
import type { CardView } from '../consentCard.js';

/** What the card froze: the name and how many tokens are active now. */
export interface CreateTokenFacts {
  readonly name: string;
  readonly active: number;
}

export interface CreateTokenData {
  readonly token_id: string;
  readonly name: string;
  /** The public prefix as the backend gives it; null when it is as long as 14 characters, a piece of the secret. */
  readonly prefix: string | null;
  /** The file the secret is in, relative to the project directory. */
  readonly path: string;
  readonly created_at: string;
}

export function cardViewCreateToken(facts: CreateTokenFacts, t: Translator): CardView {
  return {
    title: t('traffic_create_token.card.title'),
    lines: [
      t('traffic_create_token.card.name', { name: facts.name }),
      t('traffic_create_token.card.file'),
      t('traffic_create_token.card.active', { count: String(facts.active) }),
    ],
    undo: t('traffic_create_token.card.undo'),
  };
}

export function renderCreateToken(data: CreateTokenData, t: Translator): string {
  return [
    t('traffic_create_token.done', { name: data.name, path: data.path }),
    t('traffic_create_token.revoke', { id: data.token_id }),
  ].join('\n');
}
