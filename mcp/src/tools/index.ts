import type { Tool } from '../registry.js';
import { dataCheckReadiness } from './dataCheckReadiness.js';
import { EXPOSED_MODULE_TOOLS } from './_generated/modules.js';
import { dataCreateAccounts } from './dataCreateAccounts.js';
import { dataSetBindings } from './dataSetBindings.js';

/** The tools of today's registry; each lives in its own file next to this one. */
export const LEGACY_TOOLS: readonly Tool[] = [
  dataCheckReadiness,
  dataSetBindings,
  dataCreateAccounts,
];

/**
 * Every tool the server exposes: today's tools and the written tools of the modules
 * (`tools/<module>/`); a tool of a module that is registered but not written is not offered.
 */
export const ALL_TOOLS: readonly Tool[] = [...LEGACY_TOOLS, ...EXPOSED_MODULE_TOOLS];
