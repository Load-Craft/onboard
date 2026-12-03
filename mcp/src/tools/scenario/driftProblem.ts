// The code of the problem the drift check leaves in the process state for a scenario whose reference changed; read
// by the lists that tell a scenario's status (apart from the check, so the list does not import it).

/** A scenario whose reference changed anything: a drifted endpoint or parameter. */
export const DRIFT_PROBLEM = 'scenario_drifted';
