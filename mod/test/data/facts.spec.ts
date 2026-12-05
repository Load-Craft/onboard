// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The facts of the project the next panel reads from `process_get_status` (src/data/facts.ts, called by
// nothing yet except `safeHref`): the project, the path block, the report summary and the links.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../../../mcp/src/tools/process/getStatus.js';
import { registerAnalysisReadRoute } from '../../../mcp/test/fake-backend/routes/analysis.js';
import { registerDataRoutes } from '../../../mcp/test/fake-backend/routes/data.js';
import { registerExecutionRoutes } from '../../../mcp/test/fake-backend/routes/executions.js';
import { registerFlowRoutes } from '../../../mcp/test/fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../../mcp/test/fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../../../mcp/test/fake-backend/routes/status.js';
import { seedShop } from '../../../mcp/test/fake-backend/worlds/shop.js';
import { CANARY, toolRig } from '../../../mcp/test/helpers/rig.js';
import { SHOP_IDS } from '../../../mcp/test/golden/index.js';
import { pathFacts, projectFacts, reportFacts, runLink, safeHref } from '../../src/data/facts.js';
import { parseDataBlock } from '../../src/state/signal.js';

const GOLDEN = join(import.meta.dirname, '..', '..', '..', 'mcp', 'test', 'golden');
const json = (path: string): unknown =>
  JSON.parse(readFileSync(join(GOLDEN, `${path}.view.json`), 'utf8')) as unknown;

const LIVE = `https://app.loadcraft.io/projects/${SHOP_IDS.project}/gatling/executions/${SHOP_IDS.executionPerf}/live`;
const RESULT = `https://app.loadcraft.io/projects/${SHOP_IDS.project}/gatling/executions/${SHOP_IDS.executionPerf}?tab=Overview`;

const STATUS = {
  asOf: '2026-11-22T11:00:00.000Z',
  identity: { userId: 'u-1' },
  project: { id: 'p-1', name: 'shop' },
  setup: { complete: true, missing: [] },
  environments: [],
  counts: { flows: 0, scenarios: 0, compositions: 0 },
  recentRuns: [],
  moreRuns: 0,
  operations: [],
  next: { step: 'flows_suggest_journeys', hint: 'no_flows' },
  path: {
    docs: true,
    recording: false,
    frontend: false,
    journeys: [
      {
        name: 'Checkout',
        pattern: 'semantic',
        steps: ['Log in', 'Search products', 'Add to cart', 'Pay', 'Get receipt', 'Log out'],
      },
      { name: 'Rejected token', pattern: 'auth_rejection', steps: ['Call without a token'] },
      { name: 'Browse', pattern: 'crud', steps: ['List products', 'Open a product'], built: true },
    ],
  },
};

describe('the path block', () => {
  it('reads the path block of the status data, and nothing from an older server', () => {
    expect(pathFacts(STATUS)?.journeys.map((j) => j.name)).toEqual([
      'Checkout',
      'Rejected token',
      'Browse',
    ]);
    expect(pathFacts({ ...STATUS, path: undefined })).toBeUndefined();
    expect(projectFacts({ ...STATUS, path: undefined })?.path).toBeUndefined();
    expect(projectFacts(STATUS)?.path?.docs).toBe(true);
  });

  it('keeps at most 12 steps of a journey', () => {
    const steps = Array.from({ length: 20 }, (_, i) => `s${String(i)}`);
    const facts = pathFacts({ path: { journeys: [{ name: 'A', pattern: 'x', steps }] } });
    expect(facts?.journeys[0]?.steps).toHaveLength(12);
  });

  it('takes only a true as a yes', () => {
    const facts = pathFacts({
      path: { docs: 'yes', recording: 1, frontend: null, journeys: [] },
    });
    expect(facts).toEqual({
      docs: false,
      recording: false,
      frontend: false,
      journeys: [],
    });
  });

  it('offers only journeys whose name reads the same as one line: the agent passes it back exactly', () => {
    const facts = pathFacts({
      path: {
        docs: true,
        journeys: [
          { name: 'ok', pattern: 'x', steps: ['one\nline', '', 3, 'fine'], built: 'yes' },
          { name: 'two\nlines', pattern: 'x' },
          { name: '  padded ', pattern: 'x' },
          { name: 'ok', pattern: 'x' },
          { name: '', pattern: 'x' },
          { name: 'x'.repeat(500), pattern: 'x' },
          7,
        ],
      },
    });
    expect(facts?.journeys.map((j) => j.name)).toEqual(['ok']);
    // Steps are cut to one line each and anything that is not text is dropped; only `true` is built.
    expect(facts?.journeys[0]).toMatchObject({ steps: ['one line', 'fine'], built: false });
  });
});

describe('the project', () => {
  it('keeps the environments and the runs to a few and cuts what came from the server', () => {
    const many = {
      ...STATUS,
      environments: Array.from({ length: 20 }, (_, i) => ({
        name: `env-${i}\nforged line`,
        isDefault: false,
        protected: false,
        active: false,
        caps: {},
      })),
      recentRuns: Array.from({ length: 9 }, (_, i) => ({ handle: `e-${i}`, target: 't' })),
    };
    const facts = projectFacts(many);
    expect(facts?.environments).toHaveLength(8);
    expect(facts?.environments[0]?.name).toBe('env-0 forged line');
    expect(facts?.runs).toHaveLength(3);
    expect(projectFacts({ nothing: 1 })).toBeUndefined();
  });

  it('from the data the server sends', async () => {
    const r = await toolRig({
      tools: [processGetStatus],
      world: (fake) => {
        registerLookupRoutes(fake);
        registerFlowRoutes(fake);
        registerDataRoutes(fake);
        registerExecutionRoutes(fake);
        registerStatusRoutes(fake);
        registerAnalysisReadRoute(fake);
        seedShop(fake.store, { stage: 'data' });
      },
      env: { LOADCRAFT_LOCALE: 'en' },
      files: {
        'loadcraft/project.json': JSON.stringify({
          schema: 1,
          url: 'https://app.loadcraft.io',
          project: { id: SHOP_IDS.project, name: 'shop' },
        }),
      },
    });
    const status = await r.call('process_get_status', { format: 'data' });
    const data = parseDataBlock({ content: [{ type: 'text', text: status.text }] });
    const facts = projectFacts(data);
    expect(facts?.environments.length).toBeGreaterThan(0);
    expect(facts?.counts.flows).toBeGreaterThan(0);
    expect(facts?.counts.compositions).toBeGreaterThan(0);
    expect(facts?.setupComplete).toBe(true);
    expect(JSON.stringify(facts)).not.toContain(CANARY);
  });
});

describe('the report summary', () => {
  it('keeps of a report only what the summary draws', () => {
    const facts = reportFacts(json('run1/11-results_get_report'), RESULT);
    expect(Object.keys(facts?.data ?? {}).sort()).toEqual([
      'latency',
      'requests',
      'run',
      'thresholds',
      'verdict',
    ]);
    expect(reportFacts({ requests: {} }, RESULT)).toBeUndefined();
    expect(
      reportFacts(json('run1/11-results_get_report'), 'http://app.loadcraft.io/x')?.href,
    ).toBeUndefined();
  });
});

describe('links', () => {
  it('safeHref keeps an https address Link draws everywhere, and nothing else', () => {
    expect(safeHref(LIVE)).toBe(LIVE);
    expect(safeHref('https://localhost:3000/x')).toBe('https://localhost:3000/x');
    for (const bad of [
      'http://app.loadcraft.io/x',
      'javascript:alert(1)',
      'https://APP.loadcraft.io/x',
      'https://app.loadcraft.io:443/x',
      'https://app.loadcraft.io/a b',
      'https://user@app.loadcraft.io/x',
      'https://app.loadcraft.io/x@y',
      `https://app.loadcraft.io/${'a'.repeat(2048)}`,
      '',
      undefined,
      42,
    ]) {
      expect(safeHref(bad)).toBeUndefined();
    }
  });

  it('runLink takes the one link line of a run, never a second', () => {
    expect(runLink(`Test started.\n↗ ${LIVE}\n`)).toBe(LIVE);
    expect(runLink(`Report\n↗ ${RESULT}`)).toBe(RESULT);
    expect(runLink(`↗ ${LIVE}\n↗ ${RESULT}`)).toBeUndefined();
    expect(runLink('no link')).toBeUndefined();
    expect(runLink('↗ https://evil.example/phish')).toBeUndefined();
    expect(runLink(`name ↗ ${LIVE}`)).toBeUndefined();
  });
});
