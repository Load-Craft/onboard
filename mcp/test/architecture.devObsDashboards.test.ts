// The dashboards of the local observability stack (dev/obs) are provisioned from files. They may only
// read the three datasources the stack creates, must not carry an identifier of a person, and the
// compose file must mount them where Grafana looks for providers.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..');
const OBS = join(ROOT, 'dev', 'obs');
const DASHBOARDS = join(OBS, 'dashboards');
const DATASOURCES = new Set(['loki', 'prometheus', 'tempo']);
const EXPECTED = ['claude-code-overview.json', 'claude-code-session.json'];
const TOOLS = 'loadcraft-tools.json';
const ALL = [...EXPECTED, TOOLS].sort();

const read = (path: string): string => readFileSync(path, 'utf8');

interface Target {
  datasource?: { type?: string; uid?: string };
  expr?: string;
  query?: string;
  refId?: string;
}
interface Panel {
  id?: number;
  type?: string;
  title?: string;
  description?: string;
  collapsed?: boolean;
  datasource?: { type?: string; uid?: string };
  targets?: Target[];
  panels?: Panel[];
  gridPos?: { x?: number; y?: number; w?: number; h?: number };
  options?: { textMode?: string; reduceOptions?: { values?: boolean; calcs?: string[] } };
  transformations?: { id?: string; options?: Record<string, unknown> }[];
  fieldConfig?: {
    overrides?: {
      matcher?: { id?: string; options?: string };
      properties?: { id?: string; value?: unknown }[];
    }[];
  };
}
interface Dashboard {
  uid?: string;
  title?: string;
  panels?: Panel[];
  templating?: { list?: { name?: string; datasource?: { uid?: string }; current?: unknown }[] };
}

const everyDashboard = (): Record<string, Dashboard> =>
  Object.fromEntries(
    ALL.map((name) => [name, JSON.parse(read(join(DASHBOARDS, name))) as Dashboard]),
  );

const dashboards = (): Record<string, Dashboard> =>
  Object.fromEntries(
    EXPECTED.map((name) => [name, JSON.parse(read(join(DASHBOARDS, name))) as Dashboard]),
  );

function allPanels(panels: Panel[] = []): Panel[] {
  return panels.flatMap((panel) => [panel, ...allPanels(panel.panels)]);
}

describe('dashboard files', () => {
  it('are exactly the three expected JSON files and parse', () => {
    expect(readdirSync(DASHBOARDS).sort()).toEqual(ALL);
    for (const dashboard of Object.values(everyDashboard())) {
      expect(dashboard.uid).toMatch(/^[a-z0-9-]+$/u);
      expect(dashboard.title).toMatch(/^(Claude Code|LoadCraft) — /u);
      expect(allPanels(dashboard.panels).length).toBeGreaterThan(5);
    }
  });

  it('have unique dashboard uids and unique panel ids', () => {
    const all = Object.values(everyDashboard());
    expect(new Set(all.map((d) => d.uid)).size).toBe(all.length);
    for (const dashboard of all) {
      const ids = allPanels(dashboard.panels).map((panel) => panel.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('read only the datasources loki, prometheus and tempo, by uid', () => {
    for (const [name, dashboard] of Object.entries(everyDashboard())) {
      const refs = [
        ...allPanels(dashboard.panels).flatMap((panel) => [
          panel.datasource,
          ...(panel.targets ?? []).map((target) => target.datasource),
        ]),
        ...(dashboard.templating?.list ?? []).map((variable) => variable.datasource),
      ].filter((ref) => ref !== undefined);
      expect(refs.length, name).toBeGreaterThan(10);
      for (const ref of refs) {
        expect(DATASOURCES.has(ref.uid ?? ''), `${name}: ${JSON.stringify(ref)}`).toBe(true);
      }
    }
  });

  it('give every panel title in Polish text and every query an expression', () => {
    for (const [name, dashboard] of Object.entries(everyDashboard())) {
      for (const panel of allPanels(dashboard.panels)) {
        expect(panel.title?.length ?? 0, `${name}: panel ${panel.id}`).toBeGreaterThan(3);
        for (const target of panel.targets ?? []) {
          expect(target.expr ?? target.query, `${name}: ${panel.title}`).toBeTruthy();
        }
      }
    }
  });

  it('hold no identifier of a person, account, organisation or session', () => {
    for (const name of ALL) {
      const text = read(join(DASHBOARDS, name));
      expect(text, name).not.toMatch(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu,
      );
      expect(text, name).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/u);
      expect(text, name).not.toMatch(/user_[0-9A-Za-z]{10,}|[0-9a-f]{40,}/u);
      expect(text, name).not.toMatch(/user_email|user_id|user_account|organization_id/u);
    }
  });

  it('pick the session through a variable, never a fixed id', () => {
    const session = dashboards()['claude-code-session.json'];
    const variable = session?.templating?.list?.find((entry) => entry.name === 'session');
    expect(variable?.datasource?.uid).toBe('prometheus');
    expect(variable?.current).toBeUndefined();
    const queries = allPanels(session?.panels).flatMap((panel) =>
      (panel.targets ?? []).map((target) => target.expr ?? target.query ?? ''),
    );
    expect(queries.filter((query) => query.includes('session_id')).length).toBeGreaterThan(5);
    for (const query of queries.filter((entry) => entry.includes('session_id'))) {
      expect(query).toMatch(/session_id="\$session"/u);
    }
  });
});

// The mod panel polls the backend through $.mcp.call; those reads carry from_panel=true in tool_input and
// are most of the MCP calls. Every panel counts the model's calls only, except the collapsed row that
// shows the reads on purpose. The MCP tool name is inside tool_parameters, tool_name is always mcp_tool.
const PANEL_FILTER = 'tool_input!~".*\\"from_panel\\":true.*"';
const PANEL_ONLY = 'tool_input=~".*\\"from_panel\\":true.*"';
const LOADCRAFT = 'mcp_server_name\\":\\"plugin_loadcraft_lc\\"';
const queryOf = (target: Target): string => target.expr ?? target.query ?? '';

describe('model calls and the mod panel reads', () => {
  const rows = (name: string): Panel[] =>
    allPanels(dashboards()[name]?.panels).filter((panel) => panel.type === 'row');

  it('keep the panel reads in one collapsed row at the bottom of each dashboard', () => {
    for (const name of EXPECTED) {
      const [row, ...others] = rows(name);
      expect(others, name).toEqual([]);
      expect(row?.collapsed, name).toBe(true);
      expect(row?.title).toMatch(/panelu moda/u);
      const inside = allPanels(row?.panels).flatMap((panel) => panel.targets ?? []);
      expect(inside.length, name).toBeGreaterThan(0);
      for (const target of inside) expect(queryOf(target), name).toContain(PANEL_ONLY);
    }
  });

  it('exclude the panel reads from every other query over tool results', () => {
    for (const [name, dashboard] of Object.entries(dashboards())) {
      const everything = allPanels(dashboard.panels);
      const inRow = new Set(
        everything.filter((panel) => panel.type === 'row').flatMap((row) => allPanels(row.panels)),
      );
      let checked = 0;
      for (const panel of everything) {
        if (inRow.has(panel)) continue;
        for (const target of panel.targets ?? []) {
          if (!/event_name(=|=~)"[^"]*tool_(result|decision)/u.test(queryOf(target))) continue;
          checked += 1;
          expect(queryOf(target), `${name}: ${panel.title}`).toContain(PANEL_FILTER);
        }
      }
      expect(checked, name).toBeGreaterThan(3);
    }
  });

  it('name an MCP tool as server and tool read from tool_parameters, LoadCraft by its server name', () => {
    for (const name of EXPECTED) {
      for (const panel of allPanels(dashboards()[name]?.panels)) {
        for (const target of panel.targets ?? []) {
          const query = queryOf(target);
          const where = `${name}: ${panel.title}`;
          expect(query, where).not.toMatch(/by \(tool_name\)/u);
          if (query.includes('by (tool)')) {
            expect(query, where).toContain('"mcp_server_name":"');
            expect(query, where).toContain('"mcp_tool_name":"');
          }
          if (/loadcraft/iu.test(query)) {
            expect(query, where).toContain(LOADCRAFT);
            expect(query, where).not.toMatch(/tool_name=~"\(\?i\)mcp__/u);
          }
        }
      }
    }
  });
});

// What Grafana draws, found by rendering both dashboards in a browser: a stat tile over several queries
// prints "Value #A" next to the number, a bar gauge over an instant vector draws one bar without a name,
// and a table that extracts fields from labels with keepTime shows the time column twice.
describe('rendering', () => {
  const panelsOf = (type: string): { name: string; panel: Panel }[] =>
    EXPECTED.flatMap((name) =>
      allPanels(dashboards()[name]?.panels)
        .filter((panel) => panel.type === type)
        .map((panel) => ({ name, panel })),
    );

  it('print only the number on a stat tile, or name every query by its refId', () => {
    for (const { name, panel } of panelsOf('stat')) {
      const where = `${name}: ${panel.title}`;
      if (panel.options?.textMode === 'value' || (panel.targets ?? []).length < 2) continue;
      const named = (panel.fieldConfig?.overrides ?? [])
        .filter((entry) => entry.matcher?.id === 'byFrameRefID')
        .filter((entry) => entry.properties?.some((property) => property.id === 'displayName'))
        .map((entry) => entry.matcher?.options);
      expect(named.sort(), where).toEqual(
        (panel.targets ?? []).map((target) => target.refId).sort(),
      );
    }
  });

  it('draw a bar gauge as one named bar per series, sorted by the reduced value', () => {
    const gauges = panelsOf('bargauge');
    expect(gauges.length).toBeGreaterThan(4);
    for (const { name, panel } of gauges) {
      const where = `${name}: ${panel.title}`;
      for (const target of panel.targets ?? []) {
        expect(target as { range?: boolean }, where).toMatchObject({ range: true });
      }
      const ids = (panel.transformations ?? []).map((step) => step.id);
      expect(ids, where).toEqual(['reduce', 'sortBy']);
      expect(panel.transformations?.[0]?.options?.mode, where).toBe('seriesToRows');
      expect(JSON.stringify(panel.transformations?.[1]?.options), where).toContain('"desc":true');
      expect(panel.options?.reduceOptions?.values, where).toBe(true);
    }
  });

  it('extract table fields from labels without a second time column', () => {
    for (const { name, panel } of panelsOf('table')) {
      const extract = (panel.transformations ?? []).find((step) => step.id === 'extractFields');
      if (extract === undefined) continue;
      expect(extract.options?.keepTime, `${name}: ${panel.title}`).toBe(false);
    }
  });

  it('show the interactions table above the trace it feeds and say so in the trace title', () => {
    const panels = allPanels(dashboards()['claude-code-session.json']?.panels);
    const trace = panels.find((panel) => panel.type === 'traces');
    const table = panels.find((panel) => panel.title?.startsWith('Interakcje sesji'));
    expect(trace?.title).toMatch(/kliknij Id śladu w tabeli/u);
    expect(table?.gridPos?.y ?? 99).toBeLessThan(trace?.gridPos?.y ?? 0);
  });
});

// The dashboard of the plugin's own traces. Tempo cannot join the attribute of a parent to its child
// and the panel reads of the mod are most of the calls, so each query says whether it counts the model's
// calls (lc.from_panel=false) or the reads (the collapsed row).
describe('plugin tools dashboard', () => {
  const tools = (): Dashboard => everyDashboard()[TOOLS] ?? {};
  const traceql = (panel: Panel): string[] =>
    (panel.targets ?? [])
      .filter((target) => target.datasource?.uid === 'tempo')
      .map((target) => queryOf(target));

  it('count only the model calls outside the collapsed row of panel reads', () => {
    const everything = allPanels(tools().panels);
    const rows = everything.filter((panel) => panel.type === 'row');
    const collapsed = rows.filter((row) => row.collapsed === true);
    expect(collapsed).toHaveLength(1);
    expect(collapsed[0]?.title).toMatch(/panelu moda/u);
    const inRow = new Set(allPanels(collapsed[0]?.panels));
    let checked = 0;
    for (const panel of everything) {
      for (const query of traceql(panel)) {
        if (!/name="lc\.(tool|http|consent)"/u.test(query)) continue;
        checked += 1;
        const where = `${panel.title}: ${query}`;
        if (inRow.has(panel)) expect(query, where).toContain('span.lc.from_panel=true');
        else expect(query, where).toContain('span.lc.from_panel=false');
      }
    }
    expect(checked).toBeGreaterThan(15);
    // lc.poll spans carry no origin: they are counted for every caller, and the panels say so
    for (const panel of everything.filter((one) =>
      traceql(one).some((q) => q.includes('lc.poll')),
    )) {
      expect(panel.description, panel.title).toMatch(/wszystkie czekania/iu);
    }
  });

  it('read the span metrics only from the series of the plugin service', () => {
    for (const panel of allPanels(tools().panels)) {
      for (const target of panel.targets ?? []) {
        if (target.datasource?.uid !== 'prometheus') continue;
        expect(queryOf(target), panel.title).toMatch(
          /traces_spanmetrics_\w+\{service="loadcraft-plugin"/u,
        );
      }
    }
  });

  it('never select the journal arguments or an account-like attribute', () => {
    const text = read(join(DASHBOARDS, TOOLS));
    expect(text).not.toMatch(/lc\.args|user\.|account|email|token/iu);
  });

  it('promise no decision time before the emitter measures it', () => {
    const panels = allPanels(tools().panels);
    const promising = panels.filter((panel) =>
      /czas decyzji|czas oczekiwania na zgodę/u.test(panel.description ?? ''),
    );
    expect(promising.length).toBeGreaterThanOrEqual(3);
    for (const panel of promising) {
      expect(panel.description, panel.title).toContain('czas decyzji dojdzie po zmianie nadajnika');
    }
    for (const panel of panels) {
      expect(panel.title, 'no column of time spent on a decision yet').not.toMatch(
        /P95 pracy|czas decyzji/u,
      );
    }
  });

  it('link the two Claude Code dashboards and this one to each other', () => {
    const urls = (name: string): string[] =>
      ((everyDashboard()[name] as { links?: { url?: string }[] }).links ?? []).map(
        (link) => link.url ?? '',
      );
    expect(urls(TOOLS)).toEqual(
      expect.arrayContaining(['/d/claude-code-overview', '/d/claude-code-session']),
    );
    for (const name of EXPECTED) expect(urls(name), name).toContain('/d/loadcraft-tools');
  });

  it('open a trace through a textbox variable named trace', () => {
    const variable = tools().templating?.list?.find((entry) => entry.name === 'trace');
    expect(variable).toBeDefined();
    const trace = allPanels(tools().panels).find((panel) => panel.type === 'traces');
    expect(trace?.targets?.[0]?.query).toBe('$trace');
  });
});

describe('provisioning', () => {
  const compose = (): string => read(join(OBS, 'docker-compose.yaml'));

  it('mounts the provider file and the dashboards directory read-only', () => {
    const mounts = [...compose().matchAll(/^\s*-\s*(\.\/[^:\s]+):(\/[^:\s]+):ro\s*$/gmu)].map(
      (match) => [match[1] ?? '', match[2] ?? ''],
    );
    const provider = mounts.find(([, target]) =>
      /\/provisioning\/dashboards\/[^/]+\.ya?ml$/u.test(target ?? ''),
    );
    expect(provider?.[0]).toBe('./provisioning-dashboards.yaml');
    expect(existsSync(join(OBS, provider?.[0] ?? 'missing'))).toBe(true);
    const directory = mounts.find(([source]) => source === './dashboards');
    expect(directory?.[1]).toBeDefined();
    expect(existsSync(join(OBS, directory?.[0] ?? 'missing'))).toBe(true);
  });

  it('points the provider at the mounted dashboards directory', () => {
    const provider = read(join(OBS, 'provisioning-dashboards.yaml'));
    const target = /^\s*-\s*\.\/dashboards:(\/[^:\s]+):ro\s*$/mu.exec(compose())?.[1];
    expect(target).toBeDefined();
    expect(provider).toMatch(new RegExp(`^\\s*path:\\s*${target ?? ''}\\s*$`, 'mu'));
    expect(provider).toMatch(/^\s*type:\s*file\s*$/mu);
  });
});
