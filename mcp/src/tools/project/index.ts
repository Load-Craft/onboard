// The tools of module project. `npm run gen:tools -- --scaffold <tool>` adds a tool here; the server
// offers a tool to the client once its file has `run` and `render` (docs/module-tools.md).

import type { ModuleTool } from '../moduleTool.js';
import { projectAnalyzeSetup } from './analyzeSetup.js';
import { projectApplySetup } from './applySetup.js';
import { projectCheckEnv } from './checkEnv.js';
import { projectConnectTelemetry } from './connectTelemetry.js';
import { projectCreate } from './create.js';
import { projectDelete } from './delete.js';
import { projectDisconnectTelemetry } from './disconnectTelemetry.js';
import { projectGet } from './get.js';
import { projectGetActivity } from './getActivity.js';
import { projectGetApimap } from './getApimap.js';
import { projectGetDocs } from './getDocs.js';
import { projectGetEndpoints } from './getEndpoints.js';
import { projectGetEnvs } from './getEnvs.js';
import { projectGetHttpSettings } from './getHttpSettings.js';
import { projectImportDocs } from './importDocs.js';
import { projectList } from './list.js';
import { projectListNotes } from './listNotes.js';
import { projectListTeam } from './listTeam.js';
import { projectSaveEnv } from './saveEnv.js';
import { projectSaveMember } from './saveMember.js';
import { projectSetActiveDocs } from './setActiveDocs.js';
import { projectSetApimap } from './setApimap.js';
import { projectSetHttpSettings } from './setHttpSettings.js';
import { projectSetProfile } from './setProfile.js';
import { projectUpdate } from './update.js';
import { projectUpdateNote } from './updateNote.js';

export const tools: readonly ModuleTool[] = [
  projectAnalyzeSetup,
  projectApplySetup,
  projectCheckEnv,
  projectConnectTelemetry,
  projectCreate,
  projectDelete,
  projectDisconnectTelemetry,
  projectGet,
  projectGetActivity,
  projectGetApimap,
  projectGetDocs,
  projectGetEndpoints,
  projectGetEnvs,
  projectGetHttpSettings,
  projectImportDocs,
  projectList,
  projectListNotes,
  projectListTeam,
  projectSaveEnv,
  projectSaveMember,
  projectSetActiveDocs,
  projectSetApimap,
  projectSetHttpSettings,
  projectSetProfile,
  projectUpdate,
  projectUpdateNote,
];
