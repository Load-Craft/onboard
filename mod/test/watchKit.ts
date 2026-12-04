// A clock, a server and an environment for the watch loop (src/watch.ts), shared by watch.spec.ts and
// reads.spec.ts: no real time passes, and a call that hangs hangs on the clock this file owns.
import type { WatchAnswer, WatchArgs, WatchEnv } from '../src/watch.js';

/** Lets every promise that can run, run (the loop is a chain of awaits). */
export async function flush(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await new Promise<void>((done) => setImmediate(done));
}

export class FakeClock {
  now = 0;
  private seq = 0;
  private timers: { at: number; seq: number; run: () => Promise<void> }[] = [];

  after(ms: number, run: () => Promise<void>): void {
    this.timers.push({ at: this.now + Math.max(0, ms), seq: (this.seq += 1), run });
  }

  /** Runs what falls due in the next `ms`, in order of time, and leaves the clock at the end of it. */
  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      await flush();
      const due = [...this.timers]
        .filter((timer) => timer.at <= end)
        .sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
      if (due === undefined) break;
      this.timers.splice(this.timers.indexOf(due), 1);
      this.now = Math.max(this.now, due.at);
      // Never awaited: a step that waits for a call hangs until the server answers.
      void due.run();
    }
    this.now = end;
    await flush();
  }
}

export const block = (data: unknown): unknown => ({
  content: [{ type: 'text', text: JSON.stringify(data) }],
  isError: false,
});

export const failure = (text: string): unknown => ({
  content: [{ type: 'text', text }],
  isError: true,
});

export interface Call {
  readonly tool: string;
  readonly args: WatchArgs;
  readonly at: number;
  done: boolean;
}

/** What the server does with a call: answer at once, hang until `emit`, or throw. */
export type Script = (
  call: Call,
  n: number,
) => { answer: unknown } | { hang: true } | { throws: string };

interface Pending {
  readonly call: Call;
  readonly settle: (raw: unknown) => void;
}

/** A `process_watch` that waits on the clock: `emit` is a change, silence is the timeout. */
export class FakeServer {
  readonly calls: Call[] = [];
  private pending: Pending[] = [];
  private revision = 0;
  script: Script = () => ({ hang: true });

  constructor(private readonly clock: FakeClock) {}

  cursor(): string {
    return `e1.${this.revision}.s0-0`;
  }

  call(args: WatchArgs): Promise<unknown> {
    const call: Call = { tool: 'process_watch', args, at: this.clock.now, done: false };
    this.calls.push(call);
    const verdict = this.script(call, this.calls.length);
    if ('answer' in verdict) {
      call.done = true;
      return Promise.resolve(verdict.answer);
    }
    if ('throws' in verdict) return Promise.reject(new Error(verdict.throws));
    return new Promise<unknown>((resolve) => {
      const settle = (raw: unknown): void => {
        if (call.done) return;
        call.done = true;
        resolve(raw);
      };
      this.pending.push({ call, settle });
      this.clock.after(args.timeout_s * 1000, () => {
        settle(block({ v: 1, cursor: this.cursor(), changed: false, timedOut: true }));
        return Promise.resolve();
      });
    });
  }

  /** A change: the oldest waiting call comes back with it. */
  emit(extra: Record<string, unknown> = {}): void {
    this.revision += 1;
    const waiting = this.pending.filter((entry) => !entry.call.done);
    this.pending = waiting;
    waiting[0]?.settle(
      block({
        v: 1,
        cursor: this.cursor(),
        changed: true,
        timedOut: false,
        reasons: ['state'],
        ...extra,
      }),
    );
  }

  /** Answers the call that waits, whatever it is, with `raw` (a late answer of a call the mod let go). */
  answerAll(raw: unknown): void {
    for (const entry of this.pending) entry.settle(raw);
    this.pending = [];
  }
}

export interface Kit {
  readonly clock: FakeClock;
  readonly server: FakeServer;
  readonly target: { bound: boolean; operation?: string | undefined };
  readonly applied: WatchAnswer[];
  readonly answered: unknown[];
  readonly env: WatchEnv;
}

export function makeKit(): Kit {
  const clock = new FakeClock();
  const server = new FakeServer(clock);
  const target: Kit['target'] = { bound: true };
  const applied: WatchAnswer[] = [];
  const answered: unknown[] = [];
  const env: WatchEnv = {
    now: () => Promise.resolve(clock.now),
    after: (ms, run) => clock.after(ms, run),
    call: (args) => server.call(args),
    target: () =>
      Promise.resolve({
        bound: target.bound,
        ...(target.operation === undefined ? {} : { operation: target.operation }),
      }),
    answered: (raw) => {
      answered.push(raw);
      return Promise.resolve();
    },
    apply: (answer) => {
      applied.push(answer);
      return Promise.resolve();
    },
  };
  return { clock, server, target, applied, answered, env };
}

/** An answer that came back at once with a change and no live frame. */
export const changed = (n: number, extra: Record<string, unknown> = {}): unknown =>
  block({
    v: 1,
    cursor: `e1.${n}.s0-0`,
    changed: true,
    timedOut: false,
    reasons: ['state'],
    ...extra,
  });
