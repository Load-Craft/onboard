// Builds the development plugin: a copy of the plugin that Claude Code loads with
// `--plugin-dir dev/plugin`, whose server has the telemetry compiled in (`src/telemetry`) and its
// switch on towards the stack in dev/obs. The shipped plugin is untouched: nothing here is in dist/.
//
// The folder holds: the manifest (as the shipped one; the options are asked for as usual, no value
// is written here), `mcp/servers.json` pointing at the server of this folder with the two variables of the
// switch added, hooks/ and the production mod (mod/register.js, mod/types), skills/, and
// mcp/dist/server.mjs (with telemetry) plus mcp/dist/demo-backend.mjs (for the demonstration mode).
// The folder is generated and not committed (.gitignore).

import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildDemoBackendTo, buildTo } from './build.mjs';

const MCP = resolve(import.meta.dirname, '..');
const REPO = resolve(MCP, '..');
export const DEV_PLUGIN = resolve(REPO, 'dev', 'plugin');

/** The endpoint of the container of dev/obs (OTLP over HTTP, on this machine only). */
export const OBS_ENDPOINT = 'http://127.0.0.1:4320';

/** The `mcp/servers.json` of the development plugin: the shipped one, with the switch of the telemetry added to the server's environment. */
export function devMcpConfig(shipped) {
  const servers = Object.fromEntries(
    Object.entries(shipped.mcpServers).map(([name, server]) => [
      name,
      {
        ...server,
        env: { ...server.env, LOADCRAFT_OTEL: '1', LOADCRAFT_OTEL_ENDPOINT: OBS_ENDPOINT },
      },
    ]),
  );
  return { ...shipped, mcpServers: servers };
}

export async function buildDev(out = DEV_PLUGIN) {
  // only the folder this script owns is emptied
  await rm(out, { recursive: true, force: true });
  await mkdir(join(out, '.claude-plugin'), { recursive: true });
  await mkdir(join(out, 'mcp', 'dist'), { recursive: true });
  await mkdir(join(out, 'mod'), { recursive: true });

  await buildTo(join(out, 'mcp', 'dist', 'server.mjs'), 'src/server.ts', { telemetry: true });
  await buildDemoBackendTo(join(out, 'mcp', 'dist', 'demo-backend.mjs'));

  await cp(join(REPO, '.claude-plugin', 'plugin.json'), join(out, '.claude-plugin', 'plugin.json'));
  const shipped = JSON.parse(await readFile(join(MCP, 'servers.json'), 'utf8'));
  await writeFile(
    join(out, 'mcp', 'servers.json'),
    `${JSON.stringify(devMcpConfig(shipped), null, 2)}\n`,
  );
  await cp(join(REPO, 'hooks'), join(out, 'hooks'), { recursive: true });
  await cp(join(REPO, 'skills'), join(out, 'skills'), { recursive: true });
  await cp(join(REPO, 'mod', 'register.js'), join(out, 'mod', 'register.js'));
  await cp(join(REPO, 'mod', 'types'), join(out, 'mod', 'types'), { recursive: true });
  return out;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = await buildDev();
  process.stdout.write(`development plugin written to ${out}\n`);
}
