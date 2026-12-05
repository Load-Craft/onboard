// A file that holds a secret, written to the workspace once: `loadcraft/secrets/<name>`, mode 0600, in a
// folder (mode 0700) whose `.gitignore` holds `*`. The file is opened with `wx` (O_CREAT | O_EXCL): an
// existing file, a symlink or a dangling one included, is never opened, so nothing is overwritten or
// followed out of the project. Each folder of the way is resolved through its symlinks and must stay
// inside the workspace. A write that fails halfway removes what it wrote. Nothing here reads the file back
// or returns its content: the answer is the path, relative to the workspace.

import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';

import { resolveInside } from './paths.js';

/** The folder of the files that hold a secret, relative to the workspace. */
export const SECRETS_DIR = 'loadcraft/secrets';
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;
/** A name of a secret file: one path part, no leading dot, no separators. */
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/u;

/** Why a secret file was not written; the tool words it, and it never holds the secret. */
export class SecretFileError extends Error {
  readonly reason: 'exists' | 'outside' | 'unsafe_name' | 'not_a_folder' | 'io';

  constructor(reason: SecretFileError['reason']) {
    super(`secret file not written: ${reason}`);
    this.name = 'SecretFileError';
    this.reason = reason;
  }
}

function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

/** Makes the folder (and `loadcraft/`) when missing, one level at a time, each resolved inside `root`. */
function ensureFolder(root: string): string {
  let at = '';
  for (const part of SECRETS_DIR.split('/')) {
    at = at === '' ? part : `${at}/${part}`;
    if (!exists(join(root, at)))
      mkdirSync(join(root, at), { mode: at === SECRETS_DIR ? DIR_MODE : 0o755 });
    // a symlink out of the project is refused here, whatever it points at
    const real = resolveInside(root, at);
    if (!lstatSync(real).isDirectory()) throw new SecretFileError('not_a_folder');
  }
  return resolveInside(root, SECRETS_DIR);
}

/**
 * Writes `content` to `loadcraft/secrets/<name>` and returns that path. Throws `SecretFileError` for every
 * failure; the text of the error never holds `content`.
 */
export function writeSecretFile(root: string, name: string, content: string): string {
  if (!SAFE_NAME.test(name)) throw new SecretFileError('unsafe_name');
  let dir: string;
  try {
    dir = ensureFolder(root);
  } catch (error) {
    if (error instanceof SecretFileError) throw error;
    const code = (error as { code?: string }).code;
    throw new SecretFileError(code === 'path_outside_workspace' ? 'outside' : 'io');
  }
  const ignore = join(dir, '.gitignore');
  try {
    if (!exists(ignore)) {
      const handle = openSync(ignore, 'wx', FILE_MODE);
      try {
        writeSync(handle, '*\n');
      } finally {
        closeSync(handle);
      }
    }
  } catch {
    throw new SecretFileError('io');
  }
  const target = join(dir, name);
  let handle: number;
  try {
    handle = openSync(target, 'wx', FILE_MODE);
  } catch (error) {
    throw new SecretFileError((error as NodeJS.ErrnoException).code === 'EEXIST' ? 'exists' : 'io');
  }
  try {
    writeSync(handle, content);
    fsyncSync(handle);
  } catch {
    closeSync(handle);
    try {
      unlinkSync(target);
    } catch {
      // the file is ours and was just made: a failed removal leaves a partial file the person sees
    }
    throw new SecretFileError('io');
  }
  closeSync(handle);
  return `${SECRETS_DIR}/${name}`;
}
