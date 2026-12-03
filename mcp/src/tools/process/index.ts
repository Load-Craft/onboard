// The tools of module process. `npm run gen:tools -- --scaffold <tool>` adds a tool here; the server
// offers a tool to the client once its file has `run` and `render` (docs/module-tools.md).

import type { ModuleTool } from '../moduleTool.js';
import { processCancel } from './cancel.js';
import { processGetStatus } from './getStatus.js';
import { processSetChoices } from './setChoices.js';
import { processWait } from './wait.js';
import { processWatch } from './watch.js';

export const tools: readonly ModuleTool[] = [
  processCancel,
  processGetStatus,
  processSetChoices,
  processWait,
  processWatch,
];
