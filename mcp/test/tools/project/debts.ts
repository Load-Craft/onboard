// The debts of module project: the tools of the catalog that the module layer has not written, with why.

import type { ToolDebts } from '../../helpers/moduleClosure.js';

/**
 * The tools of the catalog that are not written in the module layer. A tool of consent level 2 or 3 asks
 * with a card (the card mechanism of the modules does not exist yet: such a tool stays out of the module
 * layer; today's tool of the same name, where there is one, keeps its registration); a costly one sends
 * model calls or traffic. The level 1 reads left are deferred.
 */
export const PROJECT_DEBTS: ToolDebts = {};
