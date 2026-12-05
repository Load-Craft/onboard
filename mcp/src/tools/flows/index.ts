// The tools of module flows. `npm run gen:tools -- --scaffold <tool>` adds a tool here; the server
// offers a tool to the client once its file has `run` and `render` (docs/module-tools.md).

import type { ModuleTool } from '../moduleTool.js';
import { flowsApplyCopilotChanges } from './applyCopilotChanges.js';
import { flowsAskCopilot } from './askCopilot.js';
import { flowsDelete } from './delete.js';
import { flowsDescribeJourneys } from './describeJourneys.js';
import { flowsDuplicate } from './duplicate.js';
import { flowsExportWalkImage } from './exportWalkImage.js';
import { flowsGenerateFromEndpoints } from './generateFromEndpoints.js';
import { flowsGenerateFromHar } from './generateFromHar.js';
import { flowsGenerateFromSuggestions } from './generateFromSuggestions.js';
import { flowsGet } from './get.js';
import { flowsGetCopilotHistory } from './getCopilotHistory.js';
import { flowsGetVersions } from './getVersions.js';
import { flowsGetWalks } from './getWalks.js';
import { flowsImportHar } from './importHar.js';
import { flowsList } from './list.js';
import { flowsMerge } from './merge.js';
import { flowsMigrateDocs } from './migrateDocs.js';
import { flowsRecordJourneys } from './recordJourneys.js';
import { flowsRegenerate } from './regenerate.js';
import { flowsRestoreVersion } from './restoreVersion.js';
import { flowsRetryWalk } from './retryWalk.js';
import { flowsSave } from './save.js';
import { flowsSaveWalkNote } from './saveWalkNote.js';
import { flowsSetPollTerminals } from './setPollTerminals.js';
import { flowsSuggestJourneys } from './suggestJourneys.js';

export const tools: readonly ModuleTool[] = [
  flowsApplyCopilotChanges,
  flowsAskCopilot,
  flowsDelete,
  flowsDescribeJourneys,
  flowsDuplicate,
  flowsExportWalkImage,
  flowsGenerateFromEndpoints,
  flowsGenerateFromHar,
  flowsGenerateFromSuggestions,
  flowsGet,
  flowsGetCopilotHistory,
  flowsGetVersions,
  flowsGetWalks,
  flowsImportHar,
  flowsList,
  flowsMerge,
  flowsMigrateDocs,
  flowsRecordJourneys,
  flowsRegenerate,
  flowsRestoreVersion,
  flowsRetryWalk,
  flowsSave,
  flowsSaveWalkNote,
  flowsSetPollTerminals,
  flowsSuggestJourneys,
];
