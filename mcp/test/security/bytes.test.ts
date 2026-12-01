import { describe, expect, it } from 'vitest';

import { base64Utf8, utf8Base64, utf8Hex, utf8Length } from '../../src/security/bytes.js';

const TEXTS = [
  '',
  'a',
  'ab',
  'abc',
  'abcd',
  'Pw-hunter2-Zq9!',
  'zażółć gęślą jaźń',
  '😀 emoji',
  'x\u0000y',
  'lone \ud800 surrogate',
];
const BASE64 = [
  '',
  'YQ==',
  'YQ',
  'YWI=',
  'YWJj',
  'YWJjZA==',
  'YWJjZA=',
  'YWJjZA',
  'YWJjZ',
  'YWJjZ=',
  'Pw+/ab==',
  '4pyT',
  '/+8=',
];

describe('bytes: what the Buffer call gave', () => {
  it.each(TEXTS)('encodes %j as Buffer does', (text) => {
    expect(utf8Hex(text)).toBe(Buffer.from(text, 'utf8').toString('hex'));
    expect(utf8Base64(text)).toBe(Buffer.from(text, 'utf8').toString('base64'));
    expect(utf8Length(text)).toBe(Buffer.byteLength(text, 'utf8'));
  });

  it.each(BASE64)('decodes %j as Buffer does', (value) => {
    expect(base64Utf8(value)).toBe(Buffer.from(value, 'base64').toString('utf8'));
  });
});
