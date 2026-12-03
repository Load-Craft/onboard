/**
 * What the mod keeps of the connection to the server: the code of a tool result that says the
 * server cannot be reached or does not let the user in, and the reads of the status that failed
 * one after another. Pure: no `$`, no clock (the time comes in), no exception. The band raises its
 * alarm from these facts (`bandMode`) and drops it at the first answer that went through.
 *
 * Only codes are kept, never the text of an error: what the server wrote in it may carry a secret.
 */

import { ALERT_CODES, FAILURES_TO_ALERT, type ConnectionFacts } from '../band/mode.js';
import { parseDataBlock } from './signal.js';

export interface Connection {
  /** Reads of the status that failed one after another. */
  readonly failures: number;
  /** The alarm code of the last tool result that failed; a code the band does not raise on is never kept. */
  readonly code?: string;
  /** The alarm code of the last failed read; counts only once the failures make an alarm. */
  readonly readCode?: string;
  /** Epoch milliseconds of the first failure of this outage. */
  readonly since?: number;
}

export const INITIAL_CONNECTION: Connection = { failures: 0 };

/**
 * What a read of the status came to: the server answered (the data, or an error of its own that is
 * no outage), or it did not (nothing came, the answer was not one, or it carried the code of an
 * outage: then the code is named).
 */
export type ReadOutcome = { readonly ok: true } | { readonly ok: false; readonly code?: string };

const isAlertCode = (code: string | undefined): code is string =>
  code !== undefined && ALERT_CODES.includes(code);

const ERROR_CODE = /^\[([a-z][a-z0-9_]*)\]/;

/** `isError` answer of the server: the `[code]` its text starts with, nothing else of it. */
function codeOfError(answer: unknown): string | undefined {
  if (typeof answer !== 'object' || answer === null) return undefined;
  const { content } = answer as { content?: unknown };
  if (!Array.isArray(content)) return undefined;
  const [first] = content as unknown[];
  if (typeof first !== 'object' || first === null) return undefined;
  const body = (first as { text?: unknown }).text;
  return typeof body === 'string' ? ERROR_CODE.exec(body)?.[1] : undefined;
}

/**
 * The outcome of one answer of `process_get_status` (what `$.mcp.call` resolved to). An error the
 * server wrote with a code that is not an outage (an operation it does not know, an argument it
 * refused) is an answer: the server was reached.
 */
export function outcomeOfRead(answer: unknown): ReadOutcome {
  if (parseDataBlock(answer) !== undefined) return { ok: true };
  const code = codeOfError(answer);
  if (code === undefined) return { ok: false };
  return isAlertCode(code) ? { ok: false, code } : { ok: true };
}

const isCalm = (connection: Connection): boolean =>
  connection.failures === 0 && connection.code === undefined;

/**
 * After a finished call of a LoadCraft tool whose result started with `errorCode` (none: it went
 * through). An alarm code raises the alarm at once; any other answer means the server was reached,
 * so it ends the outage, whatever the error was about.
 */
export function afterTool(
  connection: Connection,
  errorCode: string | undefined,
  now: number,
): Connection {
  if (isAlertCode(errorCode)) {
    return { ...connection, code: errorCode, since: connection.since ?? now };
  }
  return isCalm(connection) && connection.readCode === undefined ? connection : INITIAL_CONNECTION;
}

/** After one read of the status. A success ends the outage; a failure counts toward the alarm. */
export function afterRead(connection: Connection, outcome: ReadOutcome, now: number): Connection {
  if (outcome.ok) {
    return isCalm(connection) && connection.readCode === undefined
      ? connection
      : INITIAL_CONNECTION;
  }
  return {
    failures: connection.failures + 1,
    ...(connection.code === undefined ? {} : { code: connection.code }),
    ...(isAlertCode(outcome.code) ? { readCode: outcome.code } : {}),
    since: connection.since ?? now,
  };
}

/** The input `bandMode` takes. The code of a read is named only when the failures make an alarm of it. */
export function connectionFacts(connection: Connection): ConnectionFacts {
  const code =
    connection.code ?? (connection.failures >= FAILURES_TO_ALERT ? connection.readCode : undefined);
  return {
    failures: connection.failures,
    ...(code === undefined ? {} : { code }),
    // When the outage began matters only once it is one (the second row of the alarm says it).
    ...(connection.since === undefined ||
    (code === undefined && connection.failures < FAILURES_TO_ALERT)
      ? {}
      : { since: connection.since }),
  };
}
