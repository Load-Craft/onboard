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
