// The text every masked value is replaced with. A module of its own, with no imports, so the mask
// code that runs in the server and in the mod bundle does not reach `secret.ts` (which needs Node).

/** The text every masked value is replaced with. */
export const REDACTED = '[redacted]';
