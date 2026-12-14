// In-process MCP client for tool tests. `current` speaks the 2026-07-28 revision over Streamable HTTP
// with a substituted fetch (what Claude Code negotiates); `legacy` uses the linked in-memory pair.
//
// A test that gives `elicit` plays the agent and the user: when a call ends with the question for the
// user (`consent/ask.ts`), the session asks `elicit` and calls again with the token on a yes, with
// `confirm: "no"` on any other answer, as the skill tells the agent to.

import {
  Client,
  InMemoryTransport,
  StreamableHTTPClientTransport,
  type ElicitResult,
  type Transport,
} from '@modelcontextprotocol/client';
import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server';

import { consentEn, consentPl } from '../../src/render/i18n/consent.js';
import { createServer, type ServerDeps } from '../../src/server.js';

export type Era = 'current' | 'legacy';

/** Revision negotiated by Claude Code; the `current` era is pinned to it. */
export const CURRENT_REVISION = '2026-07-28';

export interface ProgressEntry {
  progress: number;
  total?: number;
  message?: string;
}

export interface CallResult {
  text: string;
  structured: unknown;
  isError: boolean;
  progress: ProgressEntry[];
}

/** A tool as `tools/list` announces it (only the fields tests look at). */
export interface ListedTool {
  name: string;
  description?: string;
  annotations?: Record<string, unknown>;
  /** `_meta` of the tool entry. */
  meta?: Record<string, unknown>;
  outputSchema?: unknown;
}

export interface CallOptions {
  signal?: AbortSignal;
  timeout?: number;
}

export interface McpSession {
  /** Protocol revision actually negotiated on this connection. */
  readonly protocolVersion: string;
  /** `instructions` of the server's initialize result. */
  readonly instructions: string | undefined;
  call(name: string, args: Record<string, unknown>, opts?: CallOptions): Promise<CallResult>;
  listTools(): Promise<ListedTool[]>;
  close(): Promise<void>;
}

/** Either the real server dependencies or a factory building any server (for probe tools). */
export type ServerSource = ServerDeps | (() => McpServer);

/** What the user answers to the question a call ended with, in the shape of a form answer. */
export type Elicitor = (request: {
  readonly message: string;
  readonly requestedSchema?: unknown;
}) => ElicitResult | Promise<ElicitResult>;

export interface ConnectOptions {
  era?: Era;
  /**
   * The agent asks the user the question a call ends with and calls again with their answer. Without
   * it the question result is returned as it is, like a run nobody answers.
   */
  elicit?: Elicitor;
}

/** The client of a test. */
function testClient(options: ConstructorParameters<typeof Client>[1]): Client {
  return new Client({ name: 'test-harness', version: '1.0.0' }, options);
}

const QUESTION_HEADS = [consentEn['consent.confirm.head'], consentPl['consent.confirm.head']];
const TOKEN = /confirm: "([0-9a-f]{24})"/u;

/** The question and token of a result that ended with a question for the user; else undefined. */
export function questionOf(text: string): { question: string; token: string } | undefined {
  if (!QUESTION_HEADS.some((head) => text.startsWith(head))) return undefined;
  const token = TOKEN.exec(text)?.[1];
  if (token === undefined) return undefined;
  const first = text.indexOf('\n\n');
  const last = text.lastIndexOf('\n\n');
  return { question: text.slice(first + 2, last), token };
}

/** Rounds of question and answer one call of a test may take. */
const MAX_ROUNDS = 3;

function buildServer(source: ServerSource): McpServer {
  return typeof source === 'function' ? source() : createServer(source);
}

function textOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .map((block: { type?: string; text?: string }) =>
      block.type === 'text' ? (block.text ?? '') : '',
    )
    .join('\n');
}

export async function connect(
  source: ServerSource,
  opts: ConnectOptions = {},
): Promise<McpSession> {
  const era = opts.era ?? 'current';
  const closers: (() => Promise<void>)[] = [];
  let client: Client;

  if (era === 'legacy') {
    const server = buildServer(source);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = testClient({});
    await client.connect(clientTransport);
    closers.push(() => server.close());
  } else {
    const handler = createMcpHandler(() => buildServer(source));
    const transport: Transport = new StreamableHTTPClientTransport(
      new URL('http://test.local/mcp'),
      {
        fetch: (url, init) => handler.fetch(new Request(url, init)),
      },
    );
    client = testClient({ versionNegotiation: { mode: { pin: CURRENT_REVISION } } });
    await client.connect(transport);
    closers.push(() => handler.close());
  }

  const protocolVersion = client.getNegotiatedProtocolVersion();
  if (protocolVersion === undefined) throw new Error('no protocol version negotiated');
  if ((era === 'current') !== (protocolVersion === CURRENT_REVISION)) {
    throw new Error(`era ${era} negotiated unexpected revision ${protocolVersion}`);
  }

  return {
    protocolVersion,
    instructions: client.getInstructions(),
    async call(name, args, callOpts = {}) {
      let shown = await callOnce(name, args, callOpts);
      for (let round = 0; round < MAX_ROUNDS && opts.elicit !== undefined; round += 1) {
        const asked = shown.isError ? undefined : questionOf(shown.text);
        if (asked === undefined) break;
        const answer = await opts.elicit({ message: asked.question });
        const yes =
          answer.action === 'accept' &&
          (answer.content as { confirm?: unknown } | undefined)?.confirm === true;
        shown = await callOnce(name, { ...args, confirm: yes ? asked.token : 'no' }, callOpts);
      }
      return shown;
    },
    async listTools() {
      const { tools } = await client.listTools();
      return tools.map((tool) => ({
        name: tool.name,
        ...(tool.description === undefined ? {} : { description: tool.description }),
        ...(tool.annotations === undefined ? {} : { annotations: { ...tool.annotations } }),
        ...(tool._meta === undefined ? {} : { meta: { ...tool._meta } }),
        ...(tool.outputSchema === undefined ? {} : { outputSchema: tool.outputSchema }),
      }));
    },
    async close() {
      await client.close();
      for (const close of closers) await close();
    },
  };

  async function callOnce(
    name: string,
    args: Record<string, unknown>,
    callOpts: CallOptions,
  ): Promise<CallResult> {
    const progress: ProgressEntry[] = [];
    const result = await client.callTool(
      { name, arguments: args },
      {
        ...(callOpts.signal === undefined ? {} : { signal: callOpts.signal }),
        ...(callOpts.timeout === undefined ? {} : { timeout: callOpts.timeout }),
        onprogress: (entry) => {
          progress.push({
            progress: entry.progress,
            ...(entry.total === undefined ? {} : { total: entry.total }),
            ...(entry.message === undefined ? {} : { message: entry.message }),
          });
        },
      },
    );
    return {
      text: textOf(result.content),
      structured: result.structuredContent,
      isError: result.isError === true,
      progress,
    };
  }
}
