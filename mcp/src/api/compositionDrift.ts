// The members of a composition whose pin no longer matches their scenario, as the backend says it.
// A link pins a version of its scenario (`pinned_version`); the scenario moves on (`current_version`)
// when it is edited or repaired. The composition's feeder pre-flight and its run read the PINNED
// artifact, a scenario's own checks read the current one, so a stale pin makes the two disagree. The
// backend decides drift by digest (`has_drift`, its authority; a restored version mints a new number
// for old bytes), and names what changed (`drift_fields`); the numbers are only what a message quotes.
// Nothing here compares versions itself. A member that is switched off is not run, so it is left out
// (as the backend's `validation.drifted_members` leaves it out).

import * as z from 'zod';

import type { components } from '../http/generated/api.js';

export type DriftField = components['schemas']['CompositionMember']['drift_fields'][number];

/** One enabled member of a composition whose pin has drifted from its scenario. */
export interface StalePin {
  readonly linkId: string;
  readonly scenarioId: string;
  /** The scenario's name; its id when the scenario is gone. */
  readonly scenarioName: string;
  /** The version the link pins; null when the backend does not say. */
  readonly pinned: number | null;
  /** The scenario's current version; null when the backend does not say. */
  readonly current: number | null;
  /** What differs between the pinned and the live scenario, in the backend's words. */
  readonly fields: readonly DriftField[];
}

const nullable = <T extends z.ZodType>(schema: T) =>
  schema.nullish().transform((value) => value ?? null);

/** The keys of a composition member (`CompositionMember`) the drift is read from. */
export const driftMemberShape = {
  link_id: z.string(),
  scenario_id: z.string(),
  scenario_name: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  enabled: z.boolean(),
  has_drift: z.boolean(),
  drift_fields: z.array(
    z.enum([
      'scenario_artifact',
      'name',
      'simulation_class_name',
      'description',
      'scenario_contract_v2',
    ]),
  ),
  pinned_version: nullable(z.number()),
  current_version: nullable(z.number()),
};

type DriftMember = z.output<z.ZodObject<typeof driftMemberShape>>;

/** The enabled members the backend reports drifted, in the order given. */
export function stalePinsOf(members: readonly DriftMember[]): StalePin[] {
  return members
    .filter((member) => member.enabled && member.has_drift)
    .map((member) => ({
      linkId: member.link_id,
      scenarioId: member.scenario_id,
      scenarioName: member.scenario_name ?? member.scenario_id,
      pinned: member.pinned_version,
      current: member.current_version,
      fields: [...member.drift_fields],
    }));
}
