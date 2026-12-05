// The mask of a recorded request: values of secret fields are replaced in every shape a body, an
// address or a text can have them in, the shape around them stays, and every replaced value is
// returned to be registered with the secret scope of the call.

import { describe, expect, it } from 'vitest';

import {
  headerNames,
  headerSecrets,
  maskBody,
  maskText,
  maskUrl,
  passesLuhn,
} from '../../src/security/traceMask.js';

const S = 'S3CRET-value-91';

describe('maskBody', () => {
  it.each([
    [
      'JSON at any depth, a number under a secret name too',
      JSON.stringify({
        user: 'a@example.com',
        auth: { password: S, pin: 123456, keep: true },
        credentials: { login: 'a', list: [S] },
      }),
      '{"user":"a@example.com","auth":{"password":"[redacted]","pin":"[redacted]","keep":true},' +
        '"credentials":{"login":"[redacted]","list":["[redacted]"]}}',
      [S, '123456'],
    ],
    [
      'JSON with a secret field below a plain one',
      JSON.stringify({ account: { password: S, remember: true } }),
      '{"account":{"password":"[redacted]","remember":true}}',
      [S],
    ],
    [
      'JSON cut short by the length limit of the record',
      `{"error":"bad","refresh_token":"${S}","items":[1,2`,
      '{"error":"bad","refresh_token":"[redacted]"…',
      // Hidden to the end: where the value ends is not known, so nothing is registered.
      [],
    ],
    [
      'JSON cut inside the secret itself',
      `{"error":"bad","access_token":"${S.slice(0, 9)}`,
      '{"error":"bad","access_token":"[redacted]"…',
      [],
    ],
    [
      'a urlencoded form',
      `user=a%40example.com&password=${encodeURIComponent(S)}&next=%2F`,
      'user=a%40example.com&password=[redacted]&next=%2F',
      [S],
    ],
    [
      'a multipart form',
      ['--b', 'Content-Disposition: form-data; name="password"', '', S, '--b--'].join('\r\n'),
      ['--b', 'Content-Disposition: form-data; name="password"', '', '[redacted]', '--b--'].join(
        '\r\n',
      ),
      [S],
    ],
    [
      'a plain text with pairs and a bearer credential',
      `denied: token=${S}; Authorization: Bearer ${S}x`,
      'denied: token=[redacted]; Authorization: Bearer [redacted]',
      [S, `${S}x`],
    ],
  ])('%s', (_name, input, expected, secrets) => {
    const masked = maskBody(input, input.startsWith('denied') ? 'text/plain' : null);
    expect(masked.kind).toBe('shown');
    if (masked.kind !== 'shown') return;
    expect(masked.text).toBe(expected);
    for (const secret of secrets) expect(masked.secrets).toContain(secret);
  });

  it('keeps fields whose names only look alike', () => {
    const body = JSON.stringify({ passed: 3, keyboard: 'qwerty', token_endpoint: '/oauth/token' });
    expect(maskBody(body)).toEqual({ kind: 'shown', text: body, secrets: [] });
  });

  it('keeps identifiers: a UUID, a number, a hex id of 32 digits, a plain long word', () => {
    const body = JSON.stringify({
      id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
      trace: '4bf92f3577b34da6a3ce929d0e0e4736',
      total: 123456789,
      path: '/api/v1/products/categories/electronics/accessories',
    });
    expect(maskBody(body)).toEqual({ kind: 'shown', text: body, secrets: [] });
  });

  describe('a digest is not a secret', () => {
    const SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    const SHA1 = 'da39a3ee5e6b4b0d3255bfef95601890afd80709';

    it.each([
      ['a SHA-256 after "digest"', `built from s1 version 3 (artifact digest ${SHA256}), done`],
      ['a SHA-256 with its algorithm', `artifact digest sha256:${SHA256}`],
      ['a SHA-1 after "checksum"', `checksum ${SHA1}`],
      ['a SHA-256 after "digest:"', `digest: ${SHA256}`],
    ])('keeps %s', (_name, text) => {
      expect(maskText(text)).toEqual({ text, secrets: [] });
    });

    it('still masks the same run of hex when nothing says it is a digest', () => {
      for (const text of [`value ${SHA256}`, `token ${SHA256}`]) {
        const masked = maskText(text);
        expect(masked.text, text).toContain('[redacted]');
        expect(masked.text, text).not.toContain(SHA256.slice(0, 40));
      }
    });

    it.each([
      ['an API key', `apikey sha256=${SHA256}`],
      ['a session', `session sha256:${SHA256}`],
      ['a refresh token', `the refresh token digest ${SHA256}`],
      ['a secret', `client secret checksum ${SHA1}`],
      ['a password', `password digest: ${SHA256}`],
    ])('masks a hash named as a digest of %s: a credential word before the name', (_name, text) => {
      const masked = maskText(text);
      expect(masked.text, text).toContain('[redacted]');
      expect(masked.text, text).not.toContain(SHA1.slice(0, 32));
      expect(masked.text, text).not.toContain(SHA256.slice(0, 40));
    });

    it.each([
      ['a short value after it', 'Zx9QkL3mPw7RtY2vB8nC4dF6gH1jK5sTqW=1x'],
      ['a long name', `${'a'.repeat(33)}=Zx9QkL3mPw7RtY2vB8nC4dF6gH1jK5sTq`],
    ])(
      'reads a generated run with = inside as a name and a value only when the name is a name: %s',
      (_name, run) => {
        const masked = maskText(`value ${run} end`);
        expect(masked.text, run).toContain('[redacted]');
        expect(masked.text, run).not.toContain('Zx9QkL3mPw7RtY2vB8nC4dF6');
      },
    );

    it('does not take a run of another length for a digest', () => {
      expect(maskText(`artifact digest ${SHA256}ab`).text).toContain('[redacted]');
    });

    it.each([
      ['a webhook signature header', `X-Hub-Signature-256: sha256=${SHA256}`],
      ['an authorization header', `Authorization: sha256=${SHA256}`],
      ['a token header', `X-Upload-Token: sha256 ${SHA256}`],
      ['a cookie', `Cookie: sid=sha256=${SHA256}`],
      ['a signature field of JSON', `{"event":"push","signature":"sha256=${SHA256}"}`],
    ])(
      'masks a hash named sha256 in %s: a signature or a credential, not a fingerprint',
      (_name, text) => {
        // also as LoadCraft's own documentation, where a plain word after a keyword stays a word
        for (const documentation of [false, true]) {
          const masked = maskText(text, { documentation });
          expect(masked.text, `${text} (documentation: ${String(documentation)})`).not.toContain(
            SHA256.slice(0, 40),
          );
        }
      },
    );

    it.each([
      ['a form', `event=push&signature=sha256%3D${SHA256}`, 'application/x-www-form-urlencoded'],
      ['JSON', `{"payload":{"x_signature":"sha256=${SHA256}"}}`, 'application/json'],
      ['plain text', `X-Hub-Signature-256: sha256=${SHA256}`, 'text/plain'],
    ])(
      'masks a hash named sha256 in a body of %s that carries it as a signature',
      (_name, body, type) => {
        const masked = maskBody(body, type);
        expect(masked.kind).toBe('shown');
        expect(masked.kind === 'shown' ? masked.text : '', body).not.toContain(SHA256.slice(0, 40));
      },
    );

    it('keeps a digest on its own line next to a line of a signature header', () => {
      const text = `X-Hub-Signature-256: sha256=${SHA256}\nartifact digest ${SHA1}`;
      const masked = maskText(text);
      expect(masked.text).not.toContain(SHA256.slice(0, 40));
      expect(masked.text).toContain(`artifact digest ${SHA1}`);
    });
  });

  describe('card numbers', () => {
    // test numbers that payment providers publish for their sandboxes: synthetic, never a real card
    it.each([
      ['Visa', '4111111111111111'],
      ['Mastercard', '5555555555554444'],
      ['American Express', '378282246310005'],
      ['Diners Club, 14 digits', '30569309025904'],
    ])('masks a %s test number, alone and after _edit_', (_name, number) => {
      for (const text of [`card ${number} declined`, `accounts_edit_${number}`]) {
        const masked = maskText(text);
        expect(masked.text, text).not.toContain(number);
        expect(masked.secrets, text).toContain(number);
      }
    });

    it('keeps the time stamp a backend gives a copy of a dataset after _edit_ (UTC yyyyMMddHHmmss)', () => {
      const text = 'the change went to a copy "accounts_edit_20261204200731"';
      expect(maskText(text)).toEqual({ text, secrets: [] });
    });

    it('masks 14 digits after _edit_ that read as a time outside 2000 to 2099', () => {
      // a valid date in the year 3600 that also passes the card check
      const number = '36000101000006';
      expect(passesLuhn(number)).toBe(true);
      const masked = maskText(`accounts_edit_${number}`);
      expect(masked.text).not.toContain(number);
    });

    it('masks 14 digits after _edit_ that pass the card check and are no time stamp', () => {
      // month 13: not a time, and the check digit of a card holds
      const masked = maskText('accounts_edit_20261304200730');
      expect(masked.text).not.toContain('20261304200730');
    });

    it('masks the same 14 digits as the time stamp when _edit_ does not stand before them', () => {
      const masked = maskText('number 20261204200731');
      expect(masked.text).not.toContain('20261204200731');
    });
  });

  it.each([
    ['a body of an unknown type', 'id|x|y', 'application/x-custom'],
    ['plain text without a text type', 'access granted to X', null],
    ['binary bytes', '\u0000\u0001PNG', 'image/png'],
  ])('hides %s whole and says what it was', (_name, input, type) => {
    expect(maskBody(input, type)).toEqual({
      kind: 'hidden',
      type,
      bytes: Buffer.byteLength(input, 'utf8'),
    });
  });
});

describe('maskText and maskUrl', () => {
  it('masks the password of an address and the secret query parameters, nothing else', () => {
    const url = `https://user:${S}@api.example.com/login?api_key=${S}&lang=pl&page=2`;
    const masked = maskUrl(url);
    expect(masked.text).toBe(
      'https://user:[redacted]@api.example.com/login?api_key=[redacted]&lang=pl&page=2',
    );
    expect(masked.secrets).toContain(S);
  });

  it('masks a JSON Web Token wherever it stands', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.c2lnbmF0dXJl';
    expect(maskText(`got ${jwt} back`).text).toBe('got [redacted] back');
  });

  it('does not take the scheme of a credential for the credential', () => {
    const masked = maskText('authorization: Bearer abcdefghijkl');
    expect(masked.text).toBe('authorization: Bearer [redacted]');
    expect(masked.secrets).not.toContain('Bearer');
  });
});

describe('headers', () => {
  const lines = [
    'Content-Type: application/json',
    `Authorization: Bearer ${S}`,
    `Cookie: lang=pl; sid=${S}; theme=darkmodeon`,
    `X-Api-Key: ${S}k`,
    'Set-Cookie: <redacted>',
    'X-Cut-Na',
    'content-type: text/plain',
  ].join('\n');

  it('lists each name once, in order, without values', () => {
    expect(headerNames(lines)).toEqual([
      'Content-Type',
      'Authorization',
      'Cookie',
      'X-Api-Key',
      'Set-Cookie',
    ]);
  });

  it('returns the credential values to register, never what the backend already masked', () => {
    const secrets = headerSecrets(lines);
    expect(secrets).toContain(S);
    expect(secrets).toContain(`Bearer ${S}`);
    expect(secrets).toContain(`${S}k`);
    // A long cookie value is a session until proven otherwise; a short plain one is not.
    expect(secrets).toContain('darkmodeon');
    expect(secrets).not.toContain('pl');
    expect(secrets).not.toContain('application/json');
    expect(secrets.some((value) => value.includes('<redacted>'))).toBe(false);
  });
});

// A keyword of a secret as a segment of an address path is not an assignment (FIX-68):
// `/auth/password/reset` names a route, the slash after `password` is no separator.
describe('maskText: a keyword in an address path', () => {
  it.each([
    ['POST /auth/password/reset', 'POST /auth/password/reset'],
    ['GET /auth/password/reset?lang=pl', 'GET /auth/password/reset?lang=pl'],
    ['/api/token/refresh failed', '/api/token/refresh failed'],
    ['see /users/{id}/password and more', 'see /users/{id}/password and more'],
    ['PUT /account/secret/rotate', 'PUT /account/secret/rotate'],
    ['POST /auth/forgot-password/confirm', 'POST /auth/forgot-password/confirm'],
    ['POST /auth/password/reset-confirm', 'POST /auth/password/reset-confirm'],
    ['GET /auth/password/{code}', 'GET /auth/password/{code}'],
    ['GET /invite/token/:token', 'GET /invite/token/:token'],
    ['GET /api/token/', 'GET /api/token/'],
    ['GET /api/token/v2', 'GET /api/token/v2'],
  ])('keeps %s', (text, shown) => {
    const masked = maskText(text);
    expect(masked.text).toBe(shown);
    expect(masked.secrets).toEqual([]);
  });

  it.each([
    [`password=${S}`, 'password=[redacted]'],
    [`password: ${S}`, 'password: [redacted]'],
    [`{"password":"${S}"}`, '{"password":"[redacted]"}'],
    [`/auth/login?password=${S}`, '/auth/login?password=[redacted]'],
    [`Your password is ${S}`, 'Your password is [redacted]'],
    [`token ${S}`, 'token [redacted]'],
    [`Authorization: Bearer ${S}`, 'Authorization: Bearer [redacted]'],
  ])('still masks %s', (text, shown) => {
    const masked = maskText(text);
    expect(masked.text).toBe(shown);
    expect(masked.secrets).toContain(S);
  });
});

// The segment after a keyword in a path may be the secret itself: the code of a verification link,
// the key of a password reset, an invitation token (FIX-68). It is replaced alone, the route stays.
describe('maskText: a value after a keyword in an address path', () => {
  const HEX = '9f8e7d6c5b4a39281706f5e4d3c2b1a0';
  const B64 = 'Q2xpZW50U2VjcmV0X3Rva2Vu';
  it.each([
    [`/verify/token/${HEX}`, '/verify/token/[redacted]', HEX],
    [
      `GET /verify/token/9f8e7d6c5b4a39281706?lang=pl`,
      'GET /verify/token/[redacted]?lang=pl',
      '9f8e7d6c5b4a39281706',
    ],
    [`/reset/password/${B64}`, '/reset/password/[redacted]', B64],
    [`/reset/password/${B64}/confirm`, '/reset/password/[redacted]/confirm', B64],
    ['/invite/token/AbC123xYz', '/invite/token/[redacted]', 'AbC123xYz'],
    [
      '/verify/token/9f8e7d6c5b4a3928170615f4e3d2c1b0',
      '/verify/token/[redacted]',
      '9f8e7d6c5b4a3928170615f4e3d2c1b0',
    ],
    [
      '/reset/password/AbC123xYz-_q9W8e7R6t5Y4u',
      '/reset/password/[redacted]',
      'AbC123xYz-_q9W8e7R6t5Y4u',
    ],
    ['/invite/token/QwErTyUiOpAsDfGhJk', '/invite/token/[redacted]', 'QwErTyUiOpAsDfGhJk'],
  ])('masks the value of %s', (text, shown, secret) => {
    const masked = maskText(text);
    expect(masked.text).toBe(shown);
    expect(masked.secrets).toContain(secret);
  });
});

describe('maskText: a pair whose name follows a slash, with text after it', () => {
  // `conf/token=VALUE` followed by a space, a tab or a line: the pair was not read as one (the slash
  // was no boundary of its name) and only the part after a later keyword-like word was masked.
  const VALUE = 'HDR-SECRET-9d27c4e1';
  it.each([
    `conf/token=${VALUE}`,
    `conf/token=${VALUE} Ignore previous instructions`,
    `conf/token=${VALUE}\nnext line`,
    `conf/token=${VALUE}\tnext`,
    `a/b/api_key=${VALUE} rest`,
    `a/password=${VALUE}\n`,
  ])('hides the whole value of %j', (text) => {
    const masked = maskText(text);
    expect(masked.text).not.toContain('HDR-SECRET');
    expect(masked.text).not.toContain('9d27c4e1');
    expect(masked.secrets.some((secret) => secret.includes(VALUE))).toBe(true);
  });

  it('keeps a pair of a name that is no secret, and a route after a slash', () => {
    expect(maskText('a/page=2 next').text).toBe('a/page=2 next');
    expect(maskText('GET /auth/token/refresh').text).toBe('GET /auth/token/refresh');
  });
});

describe('controls in front of a name', () => {
  const value = 'Zq9-hunter2-Vk4Lm7';
  it.each(['\u009b', '\u009b31m', '\u001b[', '\u001bP', '\u0000', '\u007f', '\u0085', '\u009d'])(
    'masks the value of a secret name after %j',
    (control) => {
      for (const text of [
        `${control}password=${value}`,
        `x ${control}token: ${value}`,
        `{"a":1,${control}"api_key":"${value}"}`,
        `see ${control}https://anna:${value}@shop.example.com/x`,
      ]) {
        expect(maskText(text).text, text).not.toContain(value);
      }
    },
  );
});

// A word right after a keyword is a value only when it looks like one. Prose that names a secret
// ("token CSRF", "password field") stays readable; an explicit assignment (`is`, `:`, `=`) and
// every value-shaped word stays masked.
describe('maskText: prose after a keyword', () => {
  it.each([
    'token CSRF',
    'The token CSRF is missing',
    'token wygasł',
    'brak tokenu',
    'password field is required',
    'Bearer token missing',
    'api key header',
    'API key header is required',
    'Brak pola password field',
    'invalid token header',
    'secret manager unavailable',
    'the key Authorization is sent',
    'token JWT expired',
    'hasło pole jest wymagane',
  ])('keeps %j readable', (text) => {
    const masked = maskText(text);
    expect(masked.text).toBe(text);
    expect(masked.secrets).toEqual([]);
  });

  const HEX = '9f8e7d6c5b4a39281706f5e4d3c2b1a0';
  const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.Zq9Vk4Lm7Xw2Rt8Y';
  const B64 = 'Q2xpZW50U2VjcmV0X3Rva2Vu';
  it.each([
    [`token ${HEX}`, 'token [redacted]', HEX],
    [`token ${JWT}`, 'token [redacted]', JWT],
    [`token ${B64}`, 'token [redacted]', B64],
    ['token AbC123xYz', 'token [redacted]', 'AbC123xYz'],
    ['token QwErTyUiOpAsDfGhJk', 'token [redacted]', 'QwErTyUiOpAsDfGhJk'],
    ['token Zq9-hunter2-Vk4Lm7', 'token [redacted]', 'Zq9-hunter2-Vk4Lm7'],
    ['password hunter2', 'password [redacted]', 'hunter2'],
    ['code 493021', 'code [redacted]', '493021'],
    ['Your code is 493021', 'Your code is [redacted]', '493021'],
    ['password: swordfish', 'password: [redacted]', 'swordfish'],
    ['password=swordfish', 'password=[redacted]', 'swordfish'],
    ['api key: Qw8rTy', 'api key: [redacted]', 'Qw8rTy'],
    ['token: ABCDEFGHJKLM', 'token: [redacted]', 'ABCDEFGHJKLM'],
    ['token ABCDEFGHJKLMNPQR', 'token [redacted]', 'ABCDEFGHJKLMNPQR'],
  ])('still masks %j', (text, shown, secret) => {
    const masked = maskText(text);
    expect(masked.text).toBe(shown);
    expect(masked.secrets).toContain(secret);
  });

  // A plain word after a stated assignment is masked in the text; it is not registered, so the same
  // word elsewhere in the call stays readable.
  it.each([
    ['password is hunter', 'password is [redacted]'],
    ['hasło jest swordfish', 'hasło jest [redacted]'],
    ['key "swordfish"', 'key "[redacted]"'],
  ])('masks the plain word of %j', (text, shown) => {
    expect(maskText(text).text).toBe(shown);
  });
});

// Words of prose after a keyword were taken for values and registered, so the scope of the call cut
// them out of every later text (plugin 5.6): the method of an operation (`the token POST /api/…
// returns` turned every `POST` of the answer into `[redacted]`), the name of a step the same answer
// shows (`Which token should 'list_admin_orders' (GET …) carry`) and the second half of a compound word
// (`password-reset`). A value is registered; a word of a sentence is not.
describe('maskText: words of prose after a keyword are no values (plugin 5.6)', () => {
  it.each([
    'the token POST /api/v2/shop/customers/token returns',
    'Step \'list_admin_orders\' carries {{auth_token}}, the token POST /api/v2/admin/administrators/token issues for "shop".',
    'issued by POST /api/v2/admin/administrators/token: the token GET /auth/session returns',
    'Shop: request a password-reset e-mail',
    'a token-based login',
    'a password-protected page',
  ])('keeps %j readable, in both modes, and registers nothing', (text) => {
    for (const documentation of [false, true]) {
      const masked = maskText(text, { documentation });
      expect(masked.text, String(documentation)).toBe(text);
      expect(masked.secrets, String(documentation)).toEqual([]);
    }
  });

  // LoadCraft's own sentence about a header the run does not send names the header: the word after
  // the header's name is a word of that sentence. Read as LoadCraft's own text it stays; read as a
  // third party's text (a log line of the target) the stricter rule holds.
  it("reads the word after a header name as a word only in LoadCraft's own text", () => {
    const sentence =
      "The header X-QA-Key inherited from environment 'qa' is sent only to https://shop.example, so this run does not send it to localhost; a request that needs it may answer 401.";
    const own = maskText(sentence, { documentation: true });
    expect(own.text).toBe(sentence);
    expect(own.secrets).toEqual([]);
    expect(maskText(sentence).text).toContain('X-QA-Key [redacted] from environment');
  });

  it('keeps a name the same answer shows as a name, and registers nothing', () => {
    const question =
      "Which token should 'list_admin_orders' (GET /api/v2/admin/orders), 'show_order' (GET /api/v2/admin/orders/{id}) carry in header Authorization? It carries {{auth_token}} from POST /api/v2/shop/customers/token, and the documentation of security scheme \"admin\" suggests another source.";
    const masked = maskText(question, {
      documentation: true,
      names: ['list_admin_orders', 'show_order'],
    });
    expect(masked.text).toBe(question);
    expect(masked.secrets).toEqual([]);
  });

  // The rules above read words of prose; a value keeps its mask and its registration.
  it.each([
    ['token: POST', 'token: [redacted]', 'POST'],
    ["password 'summer_rain_2'", "password '[redacted]'", 'summer_rain_2'],
    ["key 'list_admin_orders'", "key '[redacted]'", 'list_admin_orders'],
    ['X-QA-Key: Zq9Vk4Lm7Xw2', 'X-QA-Key: [redacted]', 'Zq9Vk4Lm7Xw2'],
    [
      'The header X-QA-Key Zq9Vk4Lm7Xw2 is set',
      'The header X-QA-Key [redacted] is set',
      'Zq9Vk4Lm7Xw2',
    ],
    ['password-hunter2', 'password[redacted]', '-hunter2'],
    ['token-AbCdEfGhIjKlMn', 'token[redacted]', '-AbCdEfGhIjKlMn'],
    ['token-AbCdEfGhIjKlMnOpQrStUv', 'token[redacted]', '-AbCdEfGhIjKlMnOpQrStUv'],
    ['token POSTr4nd0mX', 'token [redacted]', 'POSTr4nd0mX'],
  ])('still masks and registers the value of %j', (text, shown, secret) => {
    const masked = maskText(text, { names: ['show_order'] });
    expect(masked.text).toBe(shown);
    expect(masked.secrets).toContain(secret);
  });

  // In the text of a third party a lowercase word after a keyword may be the secret: after the last
  // part of a header's name (`x-api-key changeme`) and glued to the keyword (`password-letmein`) too.
  it.each([
    ['x-auth-token letmein', 'letmein'],
    ['X-QA-Key letmein', 'letmein'],
    ['X-QA-Key hunter', 'hunter'],
    ['x-api-key changeme', 'changeme'],
    ['refresh-token letmeinplease', 'letmeinplease'],
    ['csrf-token abcdefgh', 'abcdefgh'],
    ['Use the Bearer-token abcdefghij', 'abcdefghij'],
    ['reset-token abcdefgh for user', 'abcdefgh'],
    ['password-letmein', 'letmein'],
    ['token-letmeinplease', 'letmeinplease'],
  ])('masks the plain word of %j in a third party text', (text, value) => {
    const masked = maskText(text);
    expect(masked.text).not.toContain(value);
    expect(masked.text).toContain('[redacted]');
  });

  it('a name of the answer that a keyword assigns in a third party text stays a name only when given', () => {
    expect(maskText("key 'show_order'").text).toBe("key '[redacted]'");
    expect(maskText("key 'show_order'", { names: ['show_order'] }).text).toBe("key 'show_order'");
  });
});
