// Whether a process of this host still runs: the one check behind the stamp of the state file (a writer
// of another build counts only while it runs) and behind a lock left by a process that died.

/** Asks the kernel about `pid` (signal 0 sends nothing); tests inject their own answer. */
export type PidAlive = (pid: number) => boolean;

/**
 * True while a process with `pid` exists on this host. A pid that is not a positive integer names no
 * single process (0 and negative ones address process groups in kill()), so callers check it first.
 */
export const pidAlive: PidAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // ESRCH: no such process. EPERM: the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
};
