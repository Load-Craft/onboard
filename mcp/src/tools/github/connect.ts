// `github_connect` (module github): says where the project is connected to GitHub.
// The name, the description, the class, the consent level, the annotations and the log templates are the
// catalog's (meta.generated.ts); this file holds the answer.
// Since the backend's access rule of 3ef608766 no API token may connect a project to GitHub: `POST
// …/github/connect` answers every token with the session-only 403 (`needs_browser_session`), by design. So the
// tool asks nobody, reads no file and sends nothing: every call is `needs_browser_session` at once, with the
// hint of this tool and the GitHub Sync page of the project (the list of projects when the workspace knows no
// project). It takes no arguments: the repository, the branch and the token file of the old flow are refused
// as unknown by the strict schema, so no token is ever read for a request that cannot succeed.

import { ToolError } from '../../errors.js';
import { knownProjectId } from '../moduleState.js';
import { moduleTool } from '../moduleTool.js';
import { GITHUB_CONNECT } from './meta.generated.js';

export const githubConnect = moduleTool(GITHUB_CONNECT, {
  title: 'Say where the project is connected to GitHub (the LoadCraft web app)',
  input: {},
  run(ctx) {
    const projectId = knownProjectId(ctx);
    const link =
      projectId === undefined
        ? ctx.services.links.projects()
        : ctx.services.links.githubSync(projectId);
    // `name` picks the hint of this tool (`error.needs_browser_session.hint.github_connect`)
    return Promise.reject(
      new ToolError('needs_browser_session', {
        params: { name: 'github_connect', link: link.url },
      }),
    );
  },
  // never called: every call is the error above, so there is no data to show
  render: (data: never): string => data,
});
