/**
 * The two blocks of the Project group that are facts, not lists: "Project settings" (the application and
 * the authentication, the description, the default load profile and SLA, a summary of the HTTP settings,
 * your role with ⚠ when the permissions are limited; the team under Enter) and "HTTP settings" (the masked
 * address, limits, proxy, options, pauses, SLA, the names of the default headers; every name under Enter).
 * Pure functions of the memory (panel/memory.ts) and of the language, with no `$` and no clock.
 *
 * What is drawn is what the memory keeps: an address as a scheme and a masked host, a state of the
 * authentication, names of headers: never a value of a token, a header or a cell.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { panelTexts } from '../i18n.js';
import { safe } from '../safe.js';
import type { HttpFacts, MemoryKey, ProjectMemory } from './memory.js';
import { namesSummary, valueBudget, type BodyContext } from './project.js';
import type { Block, Detail, ListRow } from './shell.js';
import { failureReason } from './states.js';

/** The reads the settings block is made of; the HTTP block has its own (`http`, which also feeds the SLA). */
export const SETTINGS_KEYS: readonly MemoryKey[] = ['profile', 'me', 'team', 'profiles', 'notes'];
export const HTTP_KEYS: readonly MemoryKey[] = ['http'];

const MINUTE = 60;
const HOUR = 3_600;

const WARNING = 'warning' as const;

/** `1 min 30 s`, `2 h`, `45 s`: whole units, the largest first. */
export function duration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / HOUR);
  const minutes = Math.floor((seconds % HOUR) / MINUTE);
  const rest = seconds % MINUTE;
  const parts = [
    ...(hours > 0 ? [`${String(hours)} h`] : []),
    ...(minutes > 0 ? [`${String(minutes)} min`] : []),
    ...(rest > 0 || seconds === 0 ? [`${String(rest)} s`] : []),
  ];
  return parts.join(' ');
}

interface Parts {
  readonly keys: readonly MemoryKey[];
  readonly section: Block['section'];
  readonly title: string;
  readonly facts: readonly Detail[];
  readonly row: ListRow | undefined;
  readonly alert: string | undefined;
  readonly emptyText: string;
}

/** What the state of the block is: loading, an error that keeps the facts, nothing, or the facts. */
function factsBlock(memory: ProjectMemory, ctx: BodyContext, parts: Parts): Block {
  const marks = parts.keys.map((key) => memory.marks[key]);
  const failed = marks.find((mark) => mark?.failed === true);
  // Only a read that runs says so; a stale mark only says the section is read again at the next visit.
  const refreshing = ctx.refreshing === true;
  const base = {
    section: parts.section,
    title: parts.title,
    summary: '',
    ...(parts.alert === undefined ? {} : { alert: parts.alert }),
    ...(refreshing ? { refreshing: true as const } : {}),
  };
  const kept = {
    facts: parts.facts,
    ...(parts.row === undefined ? {} : { rows: [parts.row] }),
  };
  if (failed !== undefined) {
    return { ...base, state: 'error', reason: failureReason(failed.why), ...kept };
  }
  if (marks.every((mark) => mark === undefined)) return { ...base, state: 'loading' };
  if (parts.facts.length === 0) {
    return { ...base, state: 'empty', emptyText: safe(parts.emptyText) };
  }
  return { ...base, state: 'facts', ...kept };
}

// ---- Project settings -----------------------------------------------------------------------------

function roleFact(t: Translator, me: NonNullable<ProjectMemory['me']>): Detail {
  const can = [
    ...(me.admin ? [t('panel.settings.admin')] : []),
    ...(me.edit ? [t('panel.settings.edit')] : []),
    ...(me.execute ? [t('panel.settings.execute')] : []),
  ];
  const limited = !(me.admin && me.edit && me.execute);
  const what = can.length === 0 ? t('panel.settings.readOnly') : can.join(', ');
  return {
    label: t('panel.settings.role'),
    value: `${limited ? '⚠ ' : ''}${me.role} · ${what}`,
    ...(limited ? { color: WARNING } : {}),
  };
}

function httpSummary(t: Translator, http: HttpFacts): string {
  const parts = [
    ...(http.requestMs === null ? [] : [t('panel.http.request', { ms: http.requestMs })]),
    ...(http.maxConnections === null
      ? []
      : [t.plural('panel.settings.connections', http.maxConnections)]),
    t.plural('panel.settings.headers', http.headerCount),
  ];
  return parts.join(' · ');
}

/**
 * The one row Enter opens in the block: the team (id, role, day they joined) and the notes (first line, day).
 * With both, each has a heading; with one, its lines only. `undefined` when there is nothing to open.
 */
function teamAndNotesRow(
  t: Translator,
  team: ProjectMemory['team'],
  notes: ProjectMemory['notes'],
): ListRow | undefined {
  const members = team?.members ?? [];
  const kept = notes?.notes ?? [];
  if (members.length === 0 && kept.length === 0) return undefined;
  const memberLines = members.map((member): Detail => ({
    label: member.role,
    value: member.day === null ? member.id : `${member.id} · ${member.day}`,
  }));
  const noteLines = kept.map((note): Detail => ({
    label: note.day ?? '—',
    value: note.title,
  }));
  const both = members.length > 0 && kept.length > 0;
  const head = (word: string): Detail[] => (both ? [{ label: word, value: '' }] : []);
  const cells =
    team === undefined || members.length === 0
      ? t('panel.settings.notesRow', { n: notes?.count ?? 0 })
      : kept.length === 0 || notes === undefined
        ? t('panel.settings.team', { n: team.count })
        : t('panel.settings.teamNotes', {
            team: team.count,
            notes: notes.count,
          });
  return {
    key: 'all',
    cells,
    details: [
      ...head(t('panel.settings.teamHead')),
      ...memberLines,
      ...head(t('panel.settings.notesHead')),
      ...noteLines,
    ],
    actions: [],
  };
}

/** The block of Project › Project settings. */
export function settingsBlock(memory: ProjectMemory, ctx: BodyContext): Block {
  const t = panelTexts(ctx.locale);
  const { profile, me, team, profiles, http, notes } = memory;
  const facts: Detail[] = [];
  if (profile !== undefined) {
    const app = [profile.app, profile.protocol].filter((part) => part !== null);
    if (app.length > 0) facts.push({ label: t('panel.settings.app'), value: app.join(' · ') });
    if (profile.auth !== null) {
      const sure =
        profile.authConfidence === null
          ? profile.auth
          : t('panel.settings.confidence', {
              auth: profile.auth,
              pct: Math.round(profile.authConfidence * 100),
            });
      facts.push({
        label: t('panel.settings.auth'),
        value: profile.authUnsure ? `⚠ ${sure}` : sure,
        ...(profile.authUnsure ? { color: WARNING } : {}),
      });
    }
    if (profile.description !== null) {
      facts.push({ label: t('panel.settings.description'), value: profile.description });
    }
  }
  if (http !== undefined) {
    facts.push({ label: t('panel.settings.http'), value: httpSummary(t, http) });
  }
  if (profiles !== undefined) {
    const chosen = profiles.default;
    facts.push({
      label: t('panel.settings.profile'),
      value:
        chosen === null
          ? t('panel.settings.noProfile')
          : t('panel.settings.profileLoad', {
              name: chosen.name,
              type: chosen.type,
              users: chosen.users,
              duration: duration(chosen.durationS),
            }),
    });
  }
  if (http?.slo !== null && http?.slo !== undefined) {
    facts.push({ label: t('panel.settings.sla'), value: http.slo });
  }
  if (me !== undefined) facts.push(roleFact(t, me));
  if (notes !== undefined)
    facts.push({
      label: t('panel.settings.notes'),
      value: String(notes.count),
    });
  const limited = me !== undefined && !(me.admin && me.edit && me.execute);
  const row = teamAndNotesRow(t, team, notes);
  return factsBlock(memory, ctx, {
    keys: SETTINGS_KEYS,
    section: 'settings',
    title: t('panel.section.settings'),
    facts,
    row,
    alert: limited ? t('panel.settings.limited') : undefined,
    emptyText: t('panel.empty'),
  });
}

// ---- HTTP settings --------------------------------------------------------------------------------

const onOff = (t: Translator, value: boolean): string =>
  t(value ? 'panel.http.on' : 'panel.http.off');

/** The block of Project › HTTP settings. */
export function httpBlock(memory: ProjectMemory, ctx: BodyContext): Block {
  const t = panelTexts(ctx.locale);
  const http = memory.http;
  const facts: Detail[] = [];
  let row: ListRow | undefined;
  if (http !== undefined) {
    const add = (label: string, value: string | null): void => {
      if (value !== null) facts.push({ label, value });
    };
    add(t('panel.http.address'), http.address);
    const limits = [
      ...(http.connectMs === null ? [] : [t('panel.http.connect', { ms: http.connectMs })]),
      ...(http.requestMs === null ? [] : [t('panel.http.request', { ms: http.requestMs })]),
    ];
    add(t('panel.http.timeouts'), limits.length === 0 ? null : limits.join(' · '));
    add(
      t('panel.http.connections'),
      http.maxConnections === null ? null : t('panel.http.perHost', { n: http.maxConnections }),
    );
    add(
      t('panel.http.proxy'),
      http.proxy === null
        ? t('panel.http.none')
        : t('panel.http.proxyLine', { type: http.proxy.type ?? '—', port: http.proxy.port ?? '—' }),
    );
    const headerLine = namesSummary(
      http.headers,
      http.headerCount,
      valueBudget(ctx.columns, 0),
      t('panel.http.none'),
      t.plural('panel.settings.headers', http.headerCount),
    );
    add(t('panel.http.headers'), headerLine);
    add(
      t('panel.http.options'),
      http.options.length === 0 ? t('panel.http.none') : http.options.join(', '),
    );
    add(
      t('panel.http.pauses'),
      http.pause === null
        ? null
        : t('panel.http.pausesLine', {
            distribution: http.pause,
            think: http.thinkMs ?? '—',
            pct: http.pauseDeviation ?? '—',
          }),
    );
    add(
      t('panel.http.polls'),
      http.pollMax === null ? null : t('panel.http.pollsLine', { n: http.pollMax }),
    );
    add(t('panel.http.probes'), http.probes === null ? null : onOff(t, http.probes));
    add(
      t('panel.http.bodies'),
      http.captureBodies === null
        ? null
        : http.captureBodies
          ? t('panel.http.sample', { pct: http.captureSample ?? '—' })
          : t('panel.http.off'),
    );
    add(
      t('panel.http.sla'),
      http.slo === null
        ? null
        : t('panel.http.slaLine', {
            tier: http.slo,
            assertions: http.assertions ?? '—',
            steps: http.throttleSteps ?? '—',
          }),
    );
    add(
      t('panel.http.content'),
      http.scenarios === null && http.configurations === null && http.feeders === null
        ? null
        : t('panel.http.contentLine', {
            scenarios: http.scenarios ?? '—',
            configurations: http.configurations ?? '—',
            feeders: http.feeders ?? '—',
          }),
    );
    if (headerLine.includes(' +')) {
      row = {
        key: 'all',
        cells: t('panel.http.allHeaders', { n: http.headerCount }),
        details: http.headers.map((name) => ({ label: t('panel.detail.header'), value: name })),
        actions: [],
      };
    }
  }
  return factsBlock(memory, ctx, {
    keys: HTTP_KEYS,
    section: 'http',
    title: t('panel.section.http'),
    facts,
    row,
    alert: undefined,
    emptyText: t('panel.empty'),
  });
}
