// The call of the model for `run_start`, as the person's yes makes it: the first call is a consent card (it starts
// nothing), the repeat with the same arguments asks the person in the dialog of the client, and only their yes
// starts the run. A rig that starts runs needs a client that can ask: `elicit: answering(person())`.

import { startedRuns } from '../fake-backend/routes/executions.js';
import { SHOP_WORLD_IDS } from '../fake-backend/worlds/shop.js';
import type { RigCallResult, ToolRig } from './rig.js';

/** The ids of the environments of the world: `run_start` takes the id, never a name. */
export const ENV = SHOP_WORLD_IDS.environments;

/** True for the answer of a call that only made a card. */
export const isCard = (result: RigCallResult): boolean =>
  (result.outcome?.data as { consent?: string } | undefined)?.consent === 'needed';

/**
 * `run_start` with the yes of the person: the card, then the repeat. A call refused before the question (the first
 * answer is an error) is returned as it is.
 */
export async function callStart(
  r: ToolRig,
  args: Record<string, unknown>,
  options?: Parameters<ToolRig['call']>[2],
): Promise<RigCallResult> {
  const first = await r.call('run_start', args, options);
  if (!isCard(first)) return first;
  const done = await r.call('run_start', args, options);
  // the client library reports its own round trip for the dialog as a progress notification: not the run's
  return { ...done, progress: done.progress.filter((entry) => !isDialogRound(entry.message)) };
}

const isDialogRound = (message: string | undefined): boolean =>
  message?.startsWith('Fulfilling input required') === true;

/**
 * Moves the test clock to `sinceS` seconds after the fake stamped the start of the run (when the start's
 * POST arrived). The start call's own wait runs under `settleClock`, which on a busy machine can jump the
 * clock to a later wake-up before the call has armed its wait (CI, Node 24: 4 s more); a fixed step after
 * it then put every time of the snapshot off by as much. A clock already past `sinceS` is an error, not a
 * shorter step.
 */
export async function advanceSinceStart(r: ToolRig, sinceS: number): Promise<void> {
  const started = startedRuns(r.fake).at(-1)?.started_ms;
  if (started === undefined || started === null) {
    throw new Error('advanceSinceStart: the fake started no run');
  }
  const ahead = started + sinceS * 1000 - r.clock.now();
  if (ahead < 0) {
    throw new Error(
      `advanceSinceStart: the clock is ${String(-ahead)} ms past ${String(sinceS)} s since the start`,
    );
  }
  await r.clock.advance(ahead);
}
