// What a recorded request may show of itself. A trace of a request holds what the test sent and
// what the target answered: passwords in bodies, tokens in headers and addresses, cookies, keys. None
// of it was registered with the plugin, so a secret is told by the name of the field it comes in
// (`isSecretField`, `isSecretParameter`) or by its shape (a provider key, a key block, a token of
// high entropy). The mask fails closed:
// - header values are never shown, only their names;
// - a body is shown only in a format the mask reads (JSON, also cut short; a form; a multipart form;
//   XML or HTML; plain text); any other body is hidden whole, only its type and size are shown;
// - every string value is read again after decoding (JSON in a string, a form, an address, percent
//   and base64 encoding), so a secret one level down is found as well;
// - in a JSON body cut short by the length limit of the record, everything from the first secret
//   name to the end is hidden.
// Every value replaced is returned as well, so the caller registers it with the secret scope of the
// call and the same value is masked wherever else it appears.

import { readableText } from '../render/primitives.js';
import { REDACTED } from '../redacted.js';
import { base64Utf8, utf8Length } from './bytes.js';
import {
  VARIABLE_REFERENCE,
  holdsOwnSecret,
  isSecretField,
  isSecretParameter,
  SCHEMA_CONTAINERS,
} from './secretFields.js';

export interface Masked {
  readonly text: string;
  /** The values that were replaced, each once, to register with the secret scope. */
  readonly secrets: readonly string[];
}

/** A body as the mask lets it out: shown masked, or hidden whole with only its type and size. */
export type MaskedBody =
  | { readonly kind: 'shown'; readonly text: string; readonly secrets: readonly string[] }
  | { readonly kind: 'hidden'; readonly type: string | null; readonly bytes: number };

/** What the backend puts in place of a header value it already masked; nothing to register. */
const BACKEND_MASK = '<redacted>';
/** Headers whose value is a credential whatever their name says to `isSecretField`. */
const CREDENTIAL_HEADERS: ReadonlySet<string> = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
]);
/** A header or cookie value shorter than this is not registered: `true` or `1234` would go everywhere. */
const LONG_VALUE = 8;
/** How many times a value is decoded and read again. */
const MAX_DEPTH = 3;

class Found {
  readonly #values = new Set<string>();

  /**
   * The text is documentation of LoadCraft's own contract (a summary, a description): a word of a
   * sentence after a keyword is a word, not a value. Text of a third party (a log line, a body, an
   * error of the target) is read without this, by the stricter rule.
   */
  constructor(
    readonly documentation = false,
    /**
     * Names the same answer shows as names (the steps a question of the generator is about): such a
     * word after a keyword is the name, not a value, and is neither masked nor registered.
     */
    readonly names: ReadonlySet<string> = new Set(),
  ) {}

  add(value: string): void {
    const trimmed = value.trim();
    if (trimmed === '' || trimmed === REDACTED || trimmed.includes(BACKEND_MASK)) return;
    this.#values.add(trimmed);
  }

  get size(): number {
    return this.#values.size;
  }

  done(text: string): Masked {
    return { text, secrets: [...this.#values] };
  }
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text.replaceAll('+', ' '));
  } catch {
    return text;
  }
}

// ---- headers ------------------------------------------------------------------------------------

interface HeaderLine {
  readonly name: string;
  readonly value: string;
}

/**
 * `Name: value` lines of a recorded request or answer. A line without `: ` was cut inside its name
 * by the length limit of the record and carries no value.
 */
function headerLines(text: string): HeaderLine[] {
  return text
    .split(/\r?\n/u)
    .map((line) => {
      const at = line.indexOf(': ');
      return at <= 0 ? null : { name: line.slice(0, at).trim(), value: line.slice(at + 2) };
    })
    .filter((line): line is HeaderLine => line !== null && line.name !== '');
}

/** The names of the headers, in the order they came, each once whatever its case. */
export function headerNames(text: string): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const { name } of headerLines(text)) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

/** The media type of a body (`application/json`), from its `Content-Type` line; `null` without one. */
export function contentType(headers: string): string | null {
  const line = headerLines(headers).find(({ name }) => name.toLowerCase() === 'content-type');
  const type = line?.value.split(';')[0]?.trim().toLowerCase() ?? '';
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/u.test(type) ? type : null;
}

/** `a=1; session=xyz; Path=/` → the values of the pairs that look like credentials. */
function cookieSecrets(value: string, found: Found): void {
  for (const pair of value.split(/[;,]/u)) {
    const at = pair.indexOf('=');
    if (at <= 0) continue;
    const name = pair.slice(0, at).trim();
    const item = pair.slice(at + 1).trim();
    if (isSecretField(name) || item.length >= LONG_VALUE) {
      found.add(item);
      found.add(decoded(item));
    }
  }
}

/**
 * The values of the headers that carry a credential (`Authorization` without its scheme, every
 * cookie that looks like a session, any header whose name says it holds a secret). They are never
 * shown; they are returned to be masked wherever else the trace repeats them.
 */
export function headerSecrets(text: string): string[] {
  const found = new Found();
  for (const { name, value } of headerLines(text)) {
    const key = name.toLowerCase();
    if (key === 'cookie' || key === 'set-cookie') {
      found.add(value);
      cookieSecrets(value, found);
    } else if (CREDENTIAL_HEADERS.has(key) || isSecretField(name)) {
      const [scheme, ...rest] = value.trim().split(/\s+/u);
      if (value.trim().length >= LONG_VALUE) found.add(value);
      if (scheme !== undefined && rest.length > 0) found.add(rest.join(' '));
    }
  }
  return [...found.done('').secrets];
}

// ---- values that are a secret by their shape ----------------------------------------------------

/** A block of a key or a certificate, also one cut short before its end line. */
const PEM_BLOCK = /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?(?:-----END [A-Z0-9 ]+-----|$)/gu;
/** Keys of known providers: the prefix says what they are. */
const PROVIDER_KEY =
  /\b(?:(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|xox[abposr]-[A-Za-z0-9-]{8,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|glpat-[A-Za-z0-9_-]{16,})/gu;
/** Three base64url parts: the shape of a JSON Web Token, wherever it stands. */
const JWT = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*/gu;
/** A run of token characters long enough to be a generated secret. */
const TOKEN_RUN = /[A-Za-z0-9_+/=-]{32,}/gu;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const HEX = /^[0-9a-f]+$/iu;
/** The lengths of a SHA-1, a SHA-256 and a SHA-512 in hex. */
const DIGEST_LENGTHS: ReadonlySet<number> = new Set([40, 64, 128]);
/** What stands right before a hash that is named as one: `digest`, `checksum`, `sha256:`. */
const DIGEST_LABEL = /(?:digest|checksum|sha(?:1|256|512))\s*[:=]?\s*$/iu;
/** How far before a hash the text is read for its name and for a credential word. */
const DIGEST_CONTEXT = 48;
/** A run that is a name, `=` and a value (`sha256=3b0c…`); base64's own `=` only pads its end. */
const NAMED_VALUE = /^([A-Za-z][A-Za-z0-9_-]*=)([^=].*)$/u;
/** The longest name, its `=` included, a run of a name and a value may start with. */
const NAME_LIMIT = 33;
/** A word that makes a named hash a credential (`apikey sha256=…`, `refresh token digest …`). */
const CREDENTIAL_WORD = /key|token|secret|session|passw|auth|bearer|cookie|cred|sign/iu;

/** Shannon entropy of the text, in bits per character. */
function entropy(text: string): number {
  const counts = new Map<string, number>();
  for (const ch of text) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / text.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

/**
 * Whether a run of token characters looks generated: letters of both cases and digits, spread
 * evenly, or hex longer than an identifier. A UUID, a number, a hex id of up to 32 digits and a
 * word stay.
 */
function looksGenerated(run: string, minLength: number): boolean {
  if (run.length < minLength || UUID.test(run) || /^\d+$/u.test(run)) return false;
  if (HEX.test(run)) return run.length > 32;
  const classes = [/[a-z]/u, /[A-Z]/u, /\d/u].filter((re) => re.test(run)).length;
  return classes === 3 && entropy(run) >= 3.5;
}

function hasProviderKey(text: string): boolean {
  PROVIDER_KEY.lastIndex = 0;
  const found = PROVIDER_KEY.test(text);
  PROVIDER_KEY.lastIndex = 0;
  return found;
}

/** 13 to 19 digits standing alone: the length of a card number. */
const DIGIT_RUN = /(?<!\d)\d{13,19}(?!\d)/gu;

/** The check digit of a card number (Luhn): a random number of that length passes it one time in ten. */
export function passesLuhn(digits: string): boolean {
  let sum = 0;
  [...digits].reverse().forEach((ch, index) => {
    let digit = Number(ch);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  });
  return sum % 10 === 0;
}

/** What a backend puts between the name of a dataset and the time it saved an edit to a copy: `<name>_edit_<stamp>`. */
const COPY_STAMP_PREFIX = '_edit_';
/** The years a copy's time stamp may carry. */
const COPY_STAMP_FIRST_YEAR = 2000;
const COPY_STAMP_LAST_YEAR = 2099;

/**
 * The time stamp a backend gives a copy of a dataset (`<name>_edit_<UTC yyyyMMddHHmmss>`): 14 digits right after
 * `_edit_` that read as a real time. One such stamp in ten passes the card check, and the name of the copy would
 * lose it. 14 digits are also the length of some card numbers, so any other run of them is still checked as a card.
 */
function copyStamp(digits: string, before: string): boolean {
  if (digits.length !== 14 || !before.endsWith(COPY_STAMP_PREFIX)) return false;
  const [year, month, day, hour, minute, second] = [0, 4, 6, 8, 10, 12].map((at, index) =>
    Number(digits.slice(at, index === 0 ? 4 : at + 2)),
  );
  // a backend writes the time of the save: a year far from now is a card number, not a stamp
  if (year === undefined || year < COPY_STAMP_FIRST_YEAR || year > COPY_STAMP_LAST_YEAR)
    return false;
  const at = new Date(Date.UTC(year, (month ?? 0) - 1, day, hour, minute, second));
  return (
    at.getUTCFullYear() === year &&
    at.getUTCMonth() + 1 === month &&
    at.getUTCDate() === day &&
    at.getUTCHours() === hour &&
    at.getUTCMinutes() === minute &&
    at.getUTCSeconds() === second
  );
}

/**
 * A hash the text itself calls one (`artifact digest 3b0c…`, `sha256:…`) at the length of a SHA-1,
 * SHA-256 or SHA-512: a fingerprint of a build, which says nothing that opens a door. The same run
 * of hex after any other word, of another length, or named so after a credential word on its line
 * (`apikey sha256=…`, `refresh token digest …`), is still masked.
 */
function namedDigest(run: string, before: string): boolean {
  if (!HEX.test(run) || !DIGEST_LENGTHS.has(run.length)) return false;
  // the text on the hash's own line: a digest on the next line of a header is no part of it
  const line = before.slice(before.lastIndexOf('\n') + 1);
  const label = DIGEST_LABEL.exec(line);
  return label !== null && !CREDENTIAL_WORD.test(line.slice(0, label.index));
}

/** Key blocks, provider keys, tokens, long generated runs and card numbers replaced, wherever they stand. */
function maskShapes(text: string, found: Found): string {
  const replace = (value: string): string => {
    found.add(value);
    return REDACTED;
  };
  return text
    .replace(PEM_BLOCK, replace)
    .replace(PROVIDER_KEY, replace)
    .replace(JWT, replace)
    .replace(TOKEN_RUN, (run, offset: number, whole: string) => {
      const before = (at: number): string => whole.slice(Math.max(0, at - DIGEST_CONTEXT), at);
      // `sha256=<hex>` is one run to the pattern (`=` pads base64): its value is read on its own,
      // after its name, so a hash named after a credential word is masked like one standing apart.
      // Only a short name that is no generated run itself counts as a name.
      const named = NAMED_VALUE.exec(run);
      const name = named?.[1] ?? '';
      const value = named?.[2] ?? '';
      if (
        name.length > 1 &&
        name.length <= NAME_LIMIT &&
        !looksGenerated(name.slice(0, -1), 16) &&
        looksGenerated(value, 32) &&
        !namedDigest(value, before(offset + name.length))
      ) {
        return name + replace(value);
      }
      // never weaker than the whole run read as one
      return looksGenerated(run, 32) && !namedDigest(run, before(offset)) ? replace(run) : run;
    })
    .replace(DIGIT_RUN, (digits, offset: number, whole: string) =>
      passesLuhn(digits) &&
      !copyStamp(digits, whole.slice(Math.max(0, offset - COPY_STAMP_PREFIX.length), offset))
        ? replace(digits)
        : digits,
    );
}

// ---- pairs in a text ----------------------------------------------------------------------------

/** `"name": "value"` (also cut at the end of the text) and `"name": 123` of a JSON text. */
const JSON_PAIR = /"((?:[^"\\]|\\.)*)"(\s*:\s*)("(?:[^"\\]|\\.)*(?:"|$)|-?\d[\d.eE+-]*)/gu;
/** A quoted value, or a bare one up to the end of the line (a password may hold commas and spaces). */
const QUOTED = String.raw`"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?`;
/**
 * `name=value` and `name = value` in a query, a form or a line; a bare value ends at `&` or `;`. A
 * name may follow a slash (`conf/token=…` in a path a sender wrote): without it there the pair was
 * not read and a value with text after it was masked only in part.
 */
const EQUALS_PAIR = new RegExp(
  String.raw`(^|[\s\p{Cc}\p{Cf}?&;,("'#{[/])([\w.[\]-]+)(\s*=\s*)(${QUOTED}|[^\s&;"'][^\n\r&;]*)`,
  'gu',
);
/** `name: value` in a log line, YAML or a header written into a text. */
const COLON_PAIR = new RegExp(
  String.raw`(^|[\s\p{Cc}\p{Cf},{([])([\w.-]+)(\s*:\s*)(${QUOTED}|[^\s"'][^\n\r]*)`,
  'gu',
);
/** The scheme of an `Authorization` value: what follows it is the credential. */
const AUTH_SCHEME =
  /^(?:Bearer|Basic|Token|ApiKey|Api-Key|Digest|Negotiate|NTLM|HMAC|MAC|AWS4-HMAC-SHA256)$/iu;
/** A word that names the credential, not the credential (`Bearer token missing`). */
const SCHEME_NOUN = /^(?:token|key|secret|password|credentials?|auth|header|value)$/iu;
/** Bearer, Basic, Token and ApiKey take one word as the credential. */
const WORD_CREDENTIAL =
  /\b(Bearer|Basic|Token|ApiKey|Api-Key)\s+(?!<[A-Za-z_ -]+>)([^\s"',;)]{4,})/gu;
/** Digest, Negotiate, NTLM and the signed schemes take the rest of the line. */
const LINE_CREDENTIAL = /\b(Digest|Negotiate|NTLM|HMAC|MAC|AWS4-HMAC-SHA256)\s+([^\n\r]+)/gu;
/** The password of an address (`scheme://user:password@host`). */
const USERINFO = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:)([^\s/@]+)(@)/giu;
/**
 * An address inside a text, read as an address. No word boundary before the scheme: a letter glued
 * to it (where a control character stood) hides nothing.
 */
const URL_IN_TEXT = /https?:\/\/[^\s"'<>\\]+/giu;

function unquoted(value: string): string {
  const quote = value.startsWith('"') || value.startsWith("'") ? value.charAt(0) : '';
  if (quote === '') return value.trim();
  const body = value.slice(1);
  return body.endsWith(quote) ? body.slice(0, -1) : body;
}

/** The value replaced, its quotes kept, so the reader sees that a value was there. */
function redactedValue(value: string): string {
  const quote = value.startsWith('"') || value.startsWith("'") ? value.charAt(0) : '';
  return quote === '' ? REDACTED : `${quote}${REDACTED}${quote}`;
}

/** A word that says the next one is a secret: `code 493021`, `password is X`, `hasło: X`. */
const KEYWORD =
  /(?<![\p{L}\p{N}_])(?:code|pin|otp|password|passcode|passwd|hasło|haslo|kod|token|key|secret)(?![\p{L}\p{N}_])/giu;
/** Words between a keyword and its value that are not the value (`is`, `your`, `jest`, …). */
const FILLER = new Set([
  'is',
  'was',
  'are',
  'be',
  'been',
  'has',
  'have',
  'for',
  'your',
  'the',
  'a',
  'an',
  'to',
  'of',
  'new',
  'jest',
  'to',
  'twój',
  'twoj',
  'nowy',
  'must',
  'not',
  'required',
  'invalid',
  'incorrect',
  'wrong',
  'expired',
  'missing',
  'too',
  'should',
  'cannot',
  'can',
  'will',
  'did',
  'does',
  'and',
  'or',
  'with',
  'nieprawidłowy',
  'nieprawidłowe',
  'błędny',
  'wymagany',
  'wygasł',
]);
/** A segment of an address path: up to the next `/`, query, fragment, space or quote. */
const PATH_SEGMENT = /^[^/?#\s"'<>]*/u;
/** A word of a route (`reset`, `forgot-password`, `v2`), digits only as a short suffix. */
const ROUTE_WORD = /^[A-Za-z]+(?:[-_.][A-Za-z]+)*\d{0,3}$/u;
const ROUTE_WORD_MAX = 32;
const MIXED_CASE_MIN = 16;

/**
 * Whether the segment after a keyword in a path names a route, not a value: nothing (the end of the
 * path), a parameter (`{token}`, `:token`) or a route word. A long word of mixed case is a random
 * value, not a route.
 */
function isRouteSegment(segment: string): boolean {
  if (segment === '' || segment.startsWith('{') || segment.startsWith(':')) return true;
  if (!ROUTE_WORD.test(segment) || segment.length > ROUTE_WORD_MAX) return false;
  return !(segment.length >= MIXED_CASE_MIN && /[a-z]/u.test(segment) && /[A-Z]/u.test(segment));
}

/**
 * A word of a sentence (`should`, `payload`, `Same`): letters only, lowercase after its first. In the
 * documentation of LoadCraft's own contract ("the token payload contains…", "Password should be a
 * string", DOKTOR-03) such a word after a keyword is a word; a value has a digit, a sign or a capital
 * inside. Text of a third party keeps the stricter rule: there `password is hunter` is a password.
 */
const PLAIN_WORD = /^[A-Za-z][a-z]*$/u;

/**
 * Words that name a mechanism or a part of a request in prose (`token CSRF`, `api key header`,
 * `password field`), compared in lowercase. Any other word after a keyword (`password letmein`,
 * `token payload`) may be a value and is replaced: a plain word is no proof that it is no password.
 */
const PROSE_NOUNS = new Set([
  'csrf',
  'xsrf',
  'jwt',
  'jwks',
  'otp',
  'totp',
  'hotp',
  'sso',
  'saml',
  'oidc',
  'oauth',
  'http',
  'https',
  'cors',
  'hmac',
  'rsa',
  'api',
  'sms',
  'tls',
  'ssl',
  'field',
  'fields',
  'header',
  'headers',
  'cookie',
  'cookies',
  'manager',
  'parameter',
  'parameters',
  'param',
  'input',
  'column',
  'prefix',
  'format',
  'authorization',
  'pole',
  'pola',
  'polu',
  'nagłówek',
  'nagłówka',
  'parametr',
  'ciasteczko',
]);

/**
 * Whether a word that only stands next to a keyword (no `is`, no `:`, no `=`, no quote between)
 * names a mechanism or a part of a request: `token CSRF`, `password field`. After a stated
 * assignment (`password is field`) the word is the value and this does not apply.
 */
function isProseWord(value: string): boolean {
  return PROSE_NOUNS.has(value.toLowerCase());
}

/** The method of an operation: `the token POST /auth/session returns` names the operation. */
const HTTP_METHOD = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE|CONNECT)$/u;
/** What follows the method of an operation: its path, a template of it or an address. */
const OPERATION_PATH = /^\s+(?:\/|\{|https?:\/\/)/u;
/**
 * The rest of a compound word the keyword starts (`password-reset`, `token-based`): words of a
 * sentence joined by hyphens, nothing of a value (a digit, a sign, a capital inside) glued to them.
 */
const COMPOUND_TAIL = /^((?:-[A-Za-z][a-z]*)+)(?![\p{L}\p{N}_+/=-]|\.[\p{L}\p{N}])/u;
/**
 * The words that make a compound of a keyword in prose (`password-reset`, `token-based`,
 * `password-protected`), compared in lowercase. In the text of a third party only a compound that
 * starts with one of them is a word: any other word glued to a keyword (`password-letmein`) may be
 * the secret. LoadCraft's own text keeps every compound of plain words.
 */
const COMPOUND_WORDS = new Set([
  'based',
  'protected',
  'less',
  'free',
  'reset',
  'resets',
  'change',
  'changed',
  'recovery',
  'forgotten',
  'expired',
  'expiry',
  'expiration',
  'policy',
  'strength',
  'rotation',
  'refresh',
  'exchange',
  'auth',
  'authentication',
  'authenticated',
  'login',
  'grant',
  'flow',
  'endpoint',
  'field',
  'form',
  'header',
  'cookie',
  'manager',
  'storage',
  'store',
  'holder',
  'required',
  'validation',
  'verification',
  'confirmation',
  'request',
  'response',
  'secured',
  'hash',
  'hashed',
  'hashing',
]);

/** Whether the text right after a keyword (`-reset e-mail`) ends a compound word of prose, not a value. */
function isCompoundTail(rest: string, documentation: boolean): boolean {
  const tail = COMPOUND_TAIL.exec(rest)?.[1];
  if (tail === undefined) return false;
  return documentation || COMPOUND_WORDS.has(tail.slice(1).split('-')[0]?.toLowerCase() ?? '');
}

/** How many filler words may stand between a keyword and its value. */
const FILLER_WORDS = 3;
const WORD = /[\p{L}\p{N}_+/=.-]+/gu;

/**
 * The first word after a keyword that is not a filler word (up to FILLER_WORDS of them), four
 * characters or more, replaced: a value a text names without a pattern (`Your code is 493021`).
 */
function maskNearKeywords(text: string, found: Found): string {
  const hits: [number, number][] = [];
  for (const keyword of text.matchAll(KEYWORD)) {
    const at = keyword.index ?? 0;
    const from = at + keyword[0].length;
    // A segment of an address path (`/auth/password/reset`): the slash is no separator of a value.
    // The segment after the keyword is a route word, a parameter or nothing; anything else (the
    // code of `/verify/token/9f8e7d6c5b4a3928`) is the secret itself and is replaced alone.
    // A property of a path into a document (`$.token`, `response.token`) is a name, not a keyword.
    if (text.charAt(at - 1) === '.') continue;
    // The first part of a compound word (`password-reset e-mail`) names no value.
    if (isCompoundTail(text.slice(from), found.documentation)) continue;
    if (text.charAt(at - 1) === '/' || text.charAt(from) === '/') {
      if (text.charAt(from) === '/') {
        const segment = PATH_SEGMENT.exec(text.slice(from + 1))?.[0] ?? '';
        if (!isRouteSegment(segment)) hits.push([from + 1, from + 1 + segment.length]);
      }
      continue;
    }
    WORD.lastIndex = from;
    // An assignment is stated: a filler word (`password is X`), a `:`, `=` or a quote before the word.
    let stated = false;
    for (let words = 0; words <= FILLER_WORDS; words += 1) {
      const word = WORD.exec(text);
      if (word === null) break;
      const gap = text.slice(from, word.index);
      // Only spaces and punctuation of a sentence may stand between the words.
      if (!/^[\s:=,'"()]*$/u.test(gap.replace(/[\p{L}\p{N}_+/=.-]+/gu, ' '))) break;
      if (/[:='"]/u.test(gap)) stated = true;
      const value = word[0].replace(/[.,]+$/u, '');
      if (FILLER.has(value.toLowerCase())) {
        stated = true;
        continue;
      }
      // An operation (`POST /auth/session`) or a name the same answer shows: no value.
      const operation =
        HTTP_METHOD.test(value) && OPERATION_PATH.test(text.slice(word.index + word[0].length));
      if (operation || found.names.has(value)) break;
      if (
        value.length >= 4 &&
        (stated || !isProseWord(value)) &&
        !AUTH_SCHEME.test(value) &&
        !value.includes(REDACTED.slice(1, -1)) &&
        !(found.documentation && PLAIN_WORD.test(value))
      ) {
        hits.push([word.index, word.index + value.length]);
      }
      break;
    }
  }
  if (hits.length === 0) return text;
  let out = '';
  let at = 0;
  for (const [start, end] of hits.sort((a, b) => a[0] - b[0])) {
    if (start < at) continue;
    // A plain word after a keyword is masked here, in this text, but not registered: registered, it
    // was scrubbed from every text of the call (a check state "passed" after "token" in generated
    // code turned the state of the scenario into "[redacted]", DOKTOR-03 S1).
    const value = text.slice(start, end);
    if (!PLAIN_WORD.test(value)) found.add(value);
    out += `${text.slice(at, start)}${REDACTED}`;
    at = end;
  }
  return out + text.slice(at);
}

/** A value that only refers to a variable (`#{password}`, `{{token}}`): a name, never a secret. */
const isReference = (value: string): boolean => VARIABLE_REFERENCE.test(unquoted(value));

function maskPairs(text: string, found: Found, depth: number): string {
  const credential = (all: string, scheme: string, value: string): string => {
    if (isReference(value)) return all;
    found.add(value);
    return `${scheme} ${REDACTED}`;
  };
  return text
    .replace(URL_IN_TEXT, (url) => maskAddress(url, found, depth + 1))
    .replace(JSON_PAIR, (all, key: string, colon: string, value: string) => {
      if (!isSecretField(key) || isReference(value)) return all;
      found.add(unquoted(value));
      return `"${key}"${colon}"${REDACTED}"`;
    })
    .replace(WORD_CREDENTIAL, (all, scheme: string, value: string) =>
      value === REDACTED || SCHEME_NOUN.test(value) ? all : credential(all, scheme, value),
    )
    .replace(LINE_CREDENTIAL, (all, scheme: string, value: string) =>
      value === REDACTED ? all : credential(all, scheme, value),
    )
    .replace(EQUALS_PAIR, (all, before: string, key: string, eq: string, value: string) => {
      const bare = unquoted(value);
      if (!isSecretParameter(decoded(key)) || bare === REDACTED || isReference(bare)) return all;
      found.add(bare);
      found.add(decoded(bare));
      return `${before}${key}${eq}${redactedValue(value)}`;
    })
    .replace(COLON_PAIR, (all, before: string, key: string, colon: string, value: string) => {
      const bare = unquoted(value);
      const first = bare.split(/\s+/u)[0] ?? '';
      if (
        !isSecretField(key) ||
        bare === REDACTED ||
        bare === `"${REDACTED}"` ||
        isReference(bare)
      ) {
        return all;
      }
      // `Authorization: Bearer [redacted]`: the scheme stays, its credential is already hidden.
      if (AUTH_SCHEME.test(first) && bare.endsWith(REDACTED)) return all;
      found.add(bare);
      return `${before}${key}${colon}${redactedValue(value)}`;
    });
}

/**
 * A text with the values of secret fields replaced by the marker: JSON pairs, `name=value`,
 * `name: value` (quoted, or up to the end of the line), a credential after its scheme, the secrets
 * of an address inside the text, values that decode to a secret and values of a secret shape.
 */
export interface MaskTextOptions {
  /** The text is LoadCraft's own documentation: a plain word after a keyword is a word. */
  readonly documentation?: boolean;
  /** Names the same answer shows as names: after a keyword they stay, and are not registered. */
  readonly names?: readonly string[];
}

export function maskText(text: string, options: MaskTextOptions = {}): Masked {
  const found = new Found(options.documentation === true, new Set(options.names ?? []));
  // Terminal sequences go and other controls become spaces first: a control never hides a name.
  return found.done(maskString(readableText(text), found, 0));
}

// ---- strings read again after decoding ----------------------------------------------------------

/** `a=1&b=2`: a form sent as `application/x-www-form-urlencoded`. */
const FORM = /^[^\s=&]+=[^\s&]*(?:&[^\s=&]+=[^\s&]*)*$/u;
const BASE64 = /^[A-Za-z0-9+/_-]{12,}={0,2}$/u;
/** `user:password`, as a Basic credential holds it. */
const CREDENTIAL_PAIR = /^[^\s:]{1,64}:\S{3,}$/u;
const PRINTABLE = /^[\x20-\x7e\t\r\n]+$/u;

function decodedBase64(value: string): string | null {
  if (!BASE64.test(value) || value.length % 4 === 1) return null;
  const text = base64Utf8(value.replaceAll('-', '+').replaceAll('_', '/'));
  return text.length >= 4 && PRINTABLE.test(text) ? text : null;
}

/** A base64 value that holds a credential or a secret field: hidden whole; `null` when it holds none. */
function maskBase64(value: string, found: Found, depth: number): string | null {
  const plain = decodedBase64(value);
  if (plain === null) return null;
  if (CREDENTIAL_PAIR.test(plain)) {
    found.add(value);
    found.add(plain);
    return REDACTED;
  }
  const inner = new Found(found.documentation, found.names);
  if (maskString(plain, inner, depth) !== plain || inner.size > 0) {
    found.add(value);
    return REDACTED;
  }
  return null;
}

/**
 * A string value read as what it may hold: JSON, an address, a form, percent or base64 encoding,
 * each masked again (up to MAX_DEPTH levels), then its pairs and shapes. A value whose decoded form
 * held a secret is shown decoded and masked; a base64 value that held one is hidden whole.
 */
function maskString(value: string, found: Found, depth: number): string {
  const trimmed = value.trim();
  if (depth < MAX_DEPTH && trimmed !== '') {
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const json = parsedJson(trimmed);
      if (json !== undefined) return JSON.stringify(hideInJson(json, found, depth + 1));
    }
    if (/^https?:\/\/\S+$/iu.test(trimmed)) return maskAddress(trimmed, found, depth + 1);
    // base64 before a form: its padding (`…==`) reads as an empty form field.
    const base64 = maskBase64(trimmed, found, depth + 1);
    if (base64 !== null) return base64;
    if (FORM.test(trimmed)) return maskParams(trimmed, found, depth + 1);
    if (/%[0-9A-Fa-f]{2}/u.test(trimmed)) {
      const plain = decoded(trimmed);
      const before = found.size;
      const masked = maskString(plain, found, depth + 1);
      if (plain !== trimmed && (found.size > before || masked !== plain)) return masked;
    }
  }
  return maskShapes(maskNearKeywords(maskPairs(value, found, depth), found), found);
}

// ---- addresses ----------------------------------------------------------------------------------

/** A path segment that looks like a token: a generated run of 20 characters or more, a key, a JWT. */
function tokenSegment(segment: string): boolean {
  const plain = decoded(segment);
  return looksGenerated(plain, 20) || hasProviderKey(plain) || /^eyJ/u.test(plain);
}

/** `a=1&b=2` of a query, a fragment or a form: parameters of a secret name, and secrets one level down. */
function maskParams(params: string, found: Found, depth: number): string {
  return params
    .split('&')
    .map((pair) => {
      const at = pair.indexOf('=');
      if (at < 0) return pair;
      const name = pair.slice(0, at);
      const value = pair.slice(at + 1);
      if (isSecretParameter(decoded(name)) && !isReference(decoded(value))) {
        found.add(value);
        found.add(decoded(value));
        return `${name}=${REDACTED}`;
      }
      const plain = decoded(value);
      const masked = depth < MAX_DEPTH ? maskString(plain, found, depth) : maskShapes(plain, found);
      return masked === plain ? pair : `${name}=${masked}`;
    })
    .join('&');
}

/**
 * An address with its password, the secret parameters of its query and fragment, every parameter
 * that holds a secret one level down, and the segments of its path that look like tokens replaced.
 * A fragment that is not a list of parameters is kept only as a short plain anchor.
 */
function maskAddress(url: string, found: Found, depth: number): string {
  const hashAt = url.indexOf('#');
  const head = hashAt < 0 ? url : url.slice(0, hashAt);
  const fragment = hashAt < 0 ? null : url.slice(hashAt + 1);
  const queryAt = head.indexOf('?');
  const base = queryAt < 0 ? head : head.slice(0, queryAt);
  const query = queryAt < 0 ? null : head.slice(queryAt + 1);
  const userless = base.replace(USERINFO, (_all, start: string, password: string, at: string) => {
    found.add(password);
    found.add(decoded(password));
    return `${start}${REDACTED}${at}`;
  });
  const path = userless.replace(/\/([^/]+)/gu, (all, segment: string) => {
    if (!tokenSegment(segment)) return all;
    found.add(segment);
    return `/${REDACTED}`;
  });
  const shownQuery = query === null ? '' : `?${maskParams(query, found, depth)}`;
  let shownFragment = '';
  if (fragment !== null) {
    if (fragment.includes('=')) shownFragment = `#${maskParams(fragment, found, depth)}`;
    else if (/^[A-Za-z][\w-]{0,39}$/u.test(fragment) && !looksGenerated(fragment, 12)) {
      shownFragment = `#${fragment}`;
    } else {
      found.add(fragment);
      shownFragment = `#${REDACTED}`;
    }
  }
  return `${path}${shownQuery}${shownFragment}`;
}

/** An address with its secrets replaced (see `maskAddress`). */
export function maskUrl(url: string): Masked {
  const found = new Found();
  return found.done(maskAddress(url, found, 0));
}

// ---- bodies -------------------------------------------------------------------------------------

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function isRecord(value: Json): value is { [key: string]: Json } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Every number and string under a secret field, replaced; a flag and a `null` say nothing. */
function redactAll(value: Json, found: Found): Json {
  if (typeof value === 'string' || typeof value === 'number') {
    found.add(String(value));
    return REDACTED;
  }
  if (Array.isArray(value)) return value.map((item) => redactAll(item, found));
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, redactAll(item, found)]),
    );
  }
  return value;
}

/** Keys of a login exchange: beside one of them, `code` is the authorization code. */
const OAUTH_KEYS = /^(?:grant_type|redirect_uri|code_verifier|client_id)$/iu;
/** Keys of a payment card: beside one of them, the number of the card is a secret. */
const CARD_KEYS = /^(?:cvv2?|cvc2?|expiry|expiration|exp_month|exp_year|expiry_date)$/iu;
const CARD_NUMBER = /^(?:card[_-]?number|number|pan|card)$/iu;

/** Whether a key holds a secret in this object: by its name, or by the keys beside it. */
function secretIn(record: { readonly [key: string]: Json }, key: string): boolean {
  if (isSecretField(key)) return true;
  const keys = Object.keys(record);
  if (key.toLowerCase() === 'code' && keys.some((other) => OAUTH_KEYS.test(other))) return true;
  return CARD_NUMBER.test(key) && keys.some((other) => CARD_KEYS.test(other));
}

function hideInJson(value: Json, found: Found, depth: number, names = false): Json {
  if (typeof value === 'string') return maskString(value, found, depth);
  if (typeof value === 'number') {
    const digits = String(value);
    if (/^\d{13,19}$/u.test(digits) && passesLuhn(digits)) {
      found.add(digits);
      return REDACTED;
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => hideInJson(item, found, depth));
  if (!isRecord(value)) return value;
  // In LoadCraft's own documentation the keys of a schema container are names, and a field of a
  // secret name that holds names (`session_vars`, `locals`) is not redacted (DOKTOR-03 S2).
  const secret = (key: string, item: Json): boolean =>
    found.documentation
      ? !names && holdsOwnSecret(key, item)
      : secretIn(value, key) && !(typeof item === 'string' && isReference(item));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      secret(key, item)
        ? redactAll(item, found)
        : hideInJson(item, found, depth, found.documentation && SCHEMA_CONTAINERS.has(key)),
    ]),
  );
}

function parsedJson(text: string): Json | undefined {
  try {
    return JSON.parse(text) as Json;
  } catch {
    return undefined;
  }
}

/** A key of a JSON text, also inside a string of it (`\"password\":`). */
const JSON_KEY = /\\*"((?:[^"\\]|\\.){1,100}?)\\*"\s*:/gu;

/**
 * A JSON text that no longer parses (cut by the length limit of the record): from the first key of
 * a secret name to the end everything is hidden, as the extent of its value is not known; the part
 * before it is masked as a text.
 */
function maskCutJson(text: string, found: Found): string {
  for (const match of text.matchAll(JSON_KEY)) {
    if (!isSecretField(match[1] ?? '')) continue;
    const end = (match.index ?? 0) + match[0].length;
    return `${maskString(text.slice(0, end), found, MAX_DEPTH)}"${REDACTED}"…`;
  }
  return maskString(text, found, MAX_DEPTH);
}

/** A part of a multipart form: its head (with the field name) and its content up to the next boundary. */
const MULTIPART_PART =
  /(Content-Disposition:[^\r\n]*\bname="([^"]*)"[^\r\n]*\r?\n(?:[^\r\n]+\r?\n)*\r?\n)([\s\S]*?)(?=\r?\n--|$)/giu;

function maskMultipart(text: string, found: Found): string {
  return text.replace(MULTIPART_PART, (_all, head: string, name: string, content: string) => {
    if (isSecretParameter(name)) {
      found.add(content);
      return `${head}${REDACTED}`;
    }
    return `${head}${maskString(content, found, 1)}`;
  });
}

/** An element with text content and its closing tag, or one cut at the end of the body. */
const ELEMENT = /<((?:[\w.-]+:)?([\w.-]+))(\s[^<>]*)?>([^<]*)(<\/\1\s*>|$)/gu;
/** An attribute with a quoted value. */
const ATTRIBUTE = /([\w:.-]+)(\s*=\s*)("[^"]*"|'[^']*')/gu;
/** A tag with its attributes. */
const TAG = /<[\w:.-]+\s[^<>]*>/gu;

function maskTag(tag: string, found: Found): string {
  // A form field or a meta tag names its value by `name` or `id`: `<input name="csrf" value="…">`.
  const named = [...tag.matchAll(ATTRIBUTE)].some(
    ([, attribute = '', , value = '']) =>
      ['name', 'id', 'property'].includes(attribute.toLowerCase()) &&
      isSecretParameter(value.slice(1, -1)),
  );
  return tag.replace(ATTRIBUTE, (all, attribute: string, eq: string, value: string) => {
    const valued = ['value', 'content'].includes(attribute.toLowerCase());
    if (!isSecretField(attribute) && !(named && valued)) return all;
    found.add(value.slice(1, -1));
    return `${attribute}${eq}${value.charAt(0)}${REDACTED}${value.charAt(0)}`;
  });
}

/** XML or HTML: elements and attributes of a secret name, form fields and meta tags, then the text. */
function maskMarkup(text: string, found: Found): string {
  const elements = text.replace(
    ELEMENT,
    (
      all,
      tag: string,
      local: string,
      attributes: string | undefined,
      content: string,
      close: string,
    ) => {
      if (!isSecretField(local) || content.trim() === '') return all;
      found.add(content);
      return `<${tag}${attributes ?? ''}>${REDACTED}${close}`;
    },
  );
  return maskString(
    elements.replace(TAG, (tag) => maskTag(tag, found)),
    found,
    MAX_DEPTH,
  );
}

/**
 * A body as the trace recorded it, shown with the values of secret fields replaced, or hidden whole
 * when its format is not one the mask reads. `type` is the media type of its `Content-Type` line;
 * a plain text body is shown only when that line says `text/plain`.
 */
/** One word of eight characters or more: a body that is nothing but a value, a token most often. */
const SINGLE_TOKEN = /^\S{8,}$/u;

export function maskBody(
  text: string,
  type: string | null = null,
  side: 'request' | 'response' = 'response',
  options: { readonly documentation?: boolean } = {},
): MaskedBody {
  const found = new Found(options.documentation === true);
  const trimmed = text.trim();
  const hidden = (): MaskedBody => ({
    kind: 'hidden',
    type,
    bytes: utf8Length(text),
  });
  const shown = (masked: string): MaskedBody => ({ kind: 'shown', ...found.done(masked) });
  if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('"')) {
    const json = parsedJson(trimmed);
    if (json === undefined) return shown(maskCutJson(trimmed, found));
    // A bare string is a text: one word of it is a value, not a message.
    if (typeof json === 'string' && SINGLE_TOKEN.test(json.trim())) return hidden();
    return shown(JSON.stringify(hideInJson(json, found, 1)));
  }
  if (FORM.test(trimmed)) return shown(maskParams(trimmed, found, 1));
  if (/Content-Disposition:\s*form-data/iu.test(text)) return shown(maskMultipart(text, found));
  if (trimmed.startsWith('<')) return shown(maskMarkup(text, found));
  // Plain text the test sent has no shape to mask by and tells the diagnosis nothing the answer
  // does not; an answer that is one word is a value.
  if (type === 'text/plain' && side === 'response' && !SINGLE_TOKEN.test(trimmed)) {
    return shown(maskString(text, found, 0));
  }
  return hidden();
}
