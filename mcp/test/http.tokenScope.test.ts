// An API token carries scopes (read, run, write). A request the token's scopes do not cover is refused
// with 403 and `{"detail": "This API token does not carry the '<scope>' scope"}`: the plugin names the
// missing scope and how to get a token that has it, instead of the generic refusal of the token.

import { describe, expect, it } from 'vitest';

import { apiErrorInit, LoadcraftApiError } from '../src/http/apiError.js';
import { toToolError } from '../src/http/errors.js';
import { createTranslator } from '../src/render/i18n/index.js';

const refusal = (scope: string): string =>
  JSON.stringify({ detail: `This API token does not carry the '${scope}' scope` });

describe('apiErrorInit: a token without the scope a request needs', () => {
  it.each(['read', 'run', 'write'])('403 naming the %s scope is token_scope_missing', (scope) => {
    const init = apiErrorInit(403, refusal(scope));
    expect(init.code).toBe('token_scope_missing');
    expect(init.status).toBe(403);
    expect(init.details).toEqual({ scope });
  });

  it('any other 403 stays forbidden, its text quoted', () => {
    const init = apiErrorInit(
      403,
      JSON.stringify({ detail: 'Editor role in the project is required' }),
    );
    expect(init.code).toBe('forbidden');
    expect(init.message).toBe('Editor role in the project is required');
  });

  it('a scope the plugin does not know is not taken for one', () => {
    expect(apiErrorInit(403, refusal('admin')).code).toBe('forbidden');
    expect(apiErrorInit(422, refusal('run')).code).toBe('invalid');
  });
});

describe('toToolError: the missing scope in words', () => {
  const scoped = (scope: string): LoadcraftApiError =>
    new LoadcraftApiError(apiErrorInit(403, refusal(scope)));

  it.each([
    ['write', /creat|chang/iu],
    ['run', /start|bind/iu],
  ])('en: names the %s scope, what needs it and how to get a token with it', (scope, needs) => {
    const result = toToolError(scoped(scope), createTranslator('en'));
    expect(result.code).toBe('token_scope_missing');
    expect(result.message).toContain(`"${scope}"`);
    expect(result.message).toMatch(needs);
    expect(result.hint).toContain('API tokens');
    expect(result.hint).toContain(`"${scope}"`);
    expect(result.hint).toContain('/loadcraft:doctor');
    // a new token without chosen scopes gets read and run only
    expect(result.hint).toMatch(/read.*run/u);
    expect(result.hint).not.toMatch(/retry with/iu);
  });

  it('pl: names the scope and the way to a token with it', () => {
    const result = toToolError(scoped('write'), createTranslator('pl'));
    expect(result.message).toContain('„write”');
    expect(result.hint).toContain('Tokeny API');
    expect(result.hint).toContain('/loadcraft:doctor');
  });
});

describe('the refused token in words', () => {
  it.each(['en', 'pl'] as const)(
    '401 says a token may have expired and how long a new one lives (%s)',
    (locale) => {
      const error = new LoadcraftApiError({ status: 401, code: 'unauthorized', message: 'x' });
      const result = toToolError(error, createTranslator(locale));
      expect(result.message).toMatch(locale === 'en' ? /expired/u : /wygasł/u);
      expect(result.hint).toContain('365');
    },
  );
});

// Since the backend's access rule of 3ef608766 an API token cannot delete a project, manage the team,
// GitHub, the traffic tokens or an environment's protection: those need a person signed in to the web
// app. The backend answers 403 with one sentence for all of them; another token cannot help.
const SESSION_ONLY = JSON.stringify({
  detail:
    "An API token cannot do this; sign in to manage the team, the tokens, the integrations, an environment's protection or the project itself",
});

describe('apiErrorInit: an action only a signed-in person may do', () => {
  it('403 with the session-only sentence is needs_browser_session', () => {
    const init = apiErrorInit(403, SESSION_ONLY);
    expect(init.code).toBe('needs_browser_session');
    expect(init.status).toBe(403);
  });

  it('the sentence on another status is not taken for it', () => {
    expect(apiErrorInit(409, SESSION_ONLY).code).toBe('conflict');
  });
});

describe('toToolError: the action is done in the web app, not with another token', () => {
  const refused = (): LoadcraftApiError => new LoadcraftApiError(apiErrorInit(403, SESSION_ONLY));

  it('en: says it is done in the LoadCraft web app, and where', () => {
    const result = toToolError(refused(), createTranslator('en'));
    expect(result.code).toBe('needs_browser_session');
    expect(result.message).toMatch(/API token/u);
    expect(result.message).toMatch(/signed in/u);
    expect(result.hint).toMatch(/LoadCraft web app/u);
    for (const place of [
      'Team Access',
      'GitHub Sync',
      'Production traffic',
      'Environments',
      'Project settings',
    ]) {
      expect(result.hint).toContain(place);
    }
    expect(result.hint).toMatch(/Do not retry/u);
    expect(result.hint).toMatch(/another token|new token/u);
    expect(result.hint).not.toMatch(/\/plugin|api_token|\/loadcraft:doctor/u);
  });

  it('pl: mówi, że to się robi w aplikacji LoadCraft po zalogowaniu, i gdzie', () => {
    const result = toToolError(refused(), createTranslator('pl'));
    expect(result.code).toBe('needs_browser_session');
    expect(result.message).toMatch(/token API/iu);
    expect(result.hint).toMatch(/aplikacji LoadCraft/u);
    for (const place of [
      'Team Access',
      'GitHub Sync',
      'Production traffic',
      'Environments',
      'Project settings',
    ]) {
      expect(result.hint).toContain(place);
    }
    expect(result.hint).toMatch(/Nie ponawiaj/u);
    expect(result.hint).not.toMatch(/\/plugin|api_token|\/loadcraft:doctor/u);
  });
});
