// Clamps every phase of a load profile to the limits of an environment before a run is started,
// and tells the user what a limit will do to each profile.
//
// The rule is the backend's own, copied so both sides agree: `clamp_workload`, `vuser_ceilings`
// and `workload_holding_caps` of the backend's injection builder, with the spike rule of
// `SPIKE_PEAK_MULTIPLIER` in the same file: a spike bursts to twice its `vusers`, so each limit
// bounds `vusers` at half of it, and a limit of one user fits no spike. Each profile is held by
// the limits of its model (`HOLDING_CAPS`): max users the users a ramp or a closed model puts on
// the system, max new users per second an arrival rate, either of them the users of a smoke or a
// spike, who arrive at the same instant. On an environment with limits, a profile none of whose
// limits is set is refused, as the backend refuses it (`workload_not_held_by_environment_caps`).

import type { Profile, ProfileType } from './presets.js';

export interface EnvironmentCaps {
  readonly maxVu?: number;
  readonly maxRps?: number;
}

/** What a clamped or tiny profile still does that the limit does not bound. */
export type ClampNote =
  /** The second burst of a spike is twice the first, so the limit was halved for `vusers`. */
  | 'second_burst_doubles'
  /** A stress profile climbs by `max(vusers / 5, 1)` per level: below 5 users/s the top is 5. */
  | 'stress_step_floor';

export type ClampRefusal =
  /** A limit below 2 fits no spike: its second burst is twice the first. */
  | 'spike_needs_two_users'
  /** The environment sets limits, but not max users, the only one that holds this profile. */
  | 'needs_max_vu'
  /** The environment sets limits, but not max new users per second, the only one that holds it. */
  | 'needs_max_rps';

export interface ClampResult {
  readonly profile: Profile;
  readonly clamped: boolean;
  readonly note?: ClampNote;
  /** The environment cannot run this profile at all; `profile` is the input, unchanged. */
  readonly refusal?: ClampRefusal;
}

/** Spike bursts `vusers`, then `vusers * 2`. */
const SPIKE_PEAK_MULTIPLIER = 2;

/** Stress steps `incrementUsersPerSec(max(vusers / 5, 1))` five times. */
const STRESS_LEVELS = 5;

type CapKey = keyof EnvironmentCaps;

/** The limits that hold each profile on the backend, max users first. */
export const HOLDING_CAPS: Readonly<Record<ProfileType, readonly CapKey[]>> = {
  smoke: ['maxVu', 'maxRps'],
  spike: ['maxVu', 'maxRps'],
  ramp: ['maxVu'],
  ramp_concurrency: ['maxVu'],
  constant_concurrency: ['maxVu'],
  soak: ['maxVu'],
  constant: ['maxRps'],
  stress: ['maxRps'],
  ramp_hold: ['maxRps'],
};

/** Ramp + hold injects users over its ramp, then arrivals at the same number per second. */
const BOTH_CAPPED: ReadonlySet<ProfileType> = new Set(['ramp_hold']);

/** The limits that bound `vusers` of this type. */
function ceilings(type: ProfileType, caps: EnvironmentCaps): number[] {
  const bounding: readonly CapKey[] = BOTH_CAPPED.has(type)
    ? ['maxVu', 'maxRps']
    : HOLDING_CAPS[type];
  const divisor = type === 'spike' ? SPIKE_PEAK_MULTIPLIER : 1;
  return bounding.flatMap((key) => {
    const limit = caps[key];
    return limit === undefined ? [] : [Math.floor(Math.floor(limit) / divisor)];
  });
}

/** The lowest limit set on the environment, which fits no spike when below 2. */
export function lowestLimit(caps: EnvironmentCaps): number {
  return Math.min(caps.maxVu ?? Number.POSITIVE_INFINITY, caps.maxRps ?? Number.POSITIVE_INFINITY);
}

function unheld(type: ProfileType, caps: EnvironmentCaps): ClampRefusal | undefined {
  if (caps.maxVu === undefined && caps.maxRps === undefined) return undefined;
  const holding = HOLDING_CAPS[type];
  if (holding.some((key) => caps[key] !== undefined)) return undefined;
  return holding[0] === 'maxVu' ? 'needs_max_vu' : 'needs_max_rps';
}

/**
 * Lowers `vusers` to the smallest limit that applies to the profile's type; `ramp` and `hold` are
 * never touched. A profile no set limit holds, and a spike under a limit of one user, are refused,
 * as the backend refuses them before the run, not run unbounded or clamped to nobody.
 */
export function clampProfile(profile: Profile, caps: EnvironmentCaps): ClampResult {
  const refusal = unheld(profile.type, caps);
  if (refusal !== undefined) return { profile, clamped: false, refusal };
  const ceiling = Math.min(...ceilings(profile.type, caps), Number.POSITIVE_INFINITY);
  if (profile.type === 'spike' && ceiling < 1) {
    return { profile, clamped: false, refusal: 'spike_needs_two_users' };
  }
  const clamped = profile.vusers > ceiling;
  const result = clamped ? { ...profile, vusers: ceiling } : profile;
  const note = noteFor(result, clamped);
  return { profile: result, clamped, ...(note === undefined ? {} : { note }) };
}

function noteFor(profile: Profile, clamped: boolean): ClampNote | undefined {
  if (profile.type === 'spike' && clamped) return 'second_burst_doubles';
  if (profile.type === 'stress' && profile.vusers < STRESS_LEVELS) return 'stress_step_floor';
  return undefined;
}
