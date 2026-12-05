// The few byte conversions the mask needs, written with web APIs only (`TextEncoder`, `TextDecoder`,
// `btoa`, `atob`), so the mask runs where there is no Node `Buffer` (the mod bundle). Each function
// gives what the `Buffer` call it replaces gave, for every input.

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

/** `Buffer.byteLength(text, 'utf8')`. */
export function utf8Length(text: string): number {
  return encoder.encode(text).length;
}

/** `Buffer.from(text, 'utf8').toString('hex')`, lower case. */
export function utf8Hex(text: string): string {
  let out = '';
  for (const byte of encoder.encode(text)) out += byte.toString(16).padStart(2, '0');
  return out;
}

/** `Buffer.from(text, 'utf8').toString('base64')`, with padding. */
export function utf8Base64(text: string): string {
  let binary = '';
  for (const byte of encoder.encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * `Buffer.from(base64, 'base64').toString('utf8')` for a text of the base64 alphabet (`+` and `/`)
 * with at most two `=` at the end and a length that is not one more than a multiple of four. The
 * padding is left off before decoding, as `Buffer` reads it, and a last character that completes no
 * byte is dropped, so a short or odd padding still decodes.
 */
export function base64Utf8(base64: string): string {
  const bare = base64.replace(/=+$/u, '');
  const binary = atob(bare.length % 4 === 1 ? bare.slice(0, -1) : bare);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return decoder.decode(bytes);
}
