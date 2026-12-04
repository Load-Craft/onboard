// Vitest file (*.spec.ts: see series.spec.ts).
//
// The two rows of the band that outrank the rest: the alarm of a connection or access that is
// gone, and the wait for the decision of the user. Their words, their colours, what gives way
// when the width runs out, and that nothing from the server reaches them unmasked.
import { describe, expect, it } from 'vitest';

import { alertTree } from '../src/band/alert.js';
import { decisionTree } from '../src/band/decision.js';
import { ALERT_CODES, type Mode } from '../src/band/mode.js';
import { INITIAL_STATE, type ModState } from '../src/state/types.js';
import type { Tree } from '../src/view/band.js';

type Alert = Extract<Mode, { kind: 'alert' }>;
type Decision = Extract<Mode, { kind: 'decision' }>;

const state = (over: Partial<ModState> = {}): ModState => ({
  ...INITIAL_STATE,
  project: { name: 'demo-app', id: 'p1' },
  environment: { name: 'staging', protected: false },
  step: 6,
  isStale: false,
  hint: 'all_done',
  ...over,
});

const alert = (code?: string, failures = 0): Alert => ({
  kind: 'alert',
  band: 'common',
  more: 0,
  failures,
  ...(code === undefined ? {} : { code }),
});

const decision = (text?: string): Decision => ({
  kind: 'decision',
  band: 'active',
  more: 0,
  ...(text === undefined ? {} : { text }),
});

type Run = { text: string; props: Record<string, string | number | boolean> };

function runs(node: unknown): Run[] {
  if (typeof node !== 'object' || node === null) return [];
  const tree = node as Tree;
  const found: Run[] = [];
  const own = (tree.children ?? []).filter((child): child is string => typeof child === 'string');
  if (tree.type === 'Text' && own.length > 0) {
    found.push({ text: own.join(''), props: tree.props ?? {} });
  }
  for (const child of tree.children ?? []) found.push(...runs(child));
  return found;
}

function line(tree: Tree | undefined): string {
  if (tree === undefined) throw new Error('no tree');
  const text = (node: unknown): string => {
    if (typeof node === 'string') return node;
    if (typeof node !== 'object' || node === null) return '';
    return ((node as Tree).children ?? []).map(text).join('');
  };
  return text(tree);
}

function wrapOf(node: unknown): unknown {
  if (typeof node !== 'object' || node === null) return undefined;
  const tree = node as Tree;
  if (tree.props?.['wrap'] !== undefined) return tree.props['wrap'];
  for (const child of tree.children ?? []) {
    const found = wrapOf(child);
    if (found !== undefined) return found;
  }
  return undefined;
}

const size = (text: string): number => [...text].length;
const drawAlert = (mode: Alert, width: number, locale: 'en' | 'pl' = 'pl', s = state()): string =>
  line(alertTree(mode, s, locale, width));
const drawDecision = (
  mode: Decision,
  width: number,
  locale: 'en' | 'pl' = 'pl',
  s = state(),
): string => line(decisionTree(mode, s, locale, width));

describe('the alarm: the words of each code', () => {
  const wide = 200;

  it('401: the token was refused, with the advice', () => {
    expect(drawAlert(alert('unauthorized'), wide)).toBe(
      'LoadCraft · demo-app · staging  ✗ Brak dostępu: token odrzucony (401) · popraw token w ustawieniach pluginu',
    );
  });

  it('403: no rights to the project', () => {
    expect(drawAlert(alert('forbidden'), wide)).toContain('✗ Brak uprawnień do projektu (403)');
  });

  it('network_error and timeout: no connection to the server, with the doctor', () => {
    for (const code of ['network_error', 'timeout']) {
      expect(drawAlert(alert(code), wide)).toContain(
        '✗ Brak połączenia z serwerem LoadCraft · /loadcraft:doctor',
      );
    }
  });

  it('503, 502 and 504: the server does not answer, with the status of each', () => {
    expect(drawAlert(alert('unavailable'), wide)).toContain(
      '✗ Serwer LoadCraft nie odpowiada (503)',
    );
    expect(drawAlert(alert('bad_gateway'), wide)).toContain(
      '✗ Serwer LoadCraft nie odpowiada (502)',
    );
    expect(drawAlert(alert('gateway_timeout'), wide)).toContain(
      '✗ Serwer LoadCraft nie odpowiada (504)',
    );
  });

  it('backend_too_old: the server is too old for this plugin', () => {
    expect(drawAlert(alert('backend_too_old'), wide)).toContain(
      '✗ Serwer LoadCraft za stary dla tej wersji pluginu',
    );
  });

  it('failed reads with no code say there is no connection', () => {
    expect(drawAlert(alert(undefined, 2), wide)).toContain(
      '✗ Brak połączenia z serwerem LoadCraft',
    );
  });

  it('English as well', () => {
    expect(drawAlert(alert('unauthorized'), wide, 'en')).toContain(
      '✗ No access: token rejected (401) · fix the token in the plugin settings',
    );
    expect(drawAlert(alert('network_error'), wide, 'en')).toContain(
      '✗ No connection to the LoadCraft server',
    );
  });

  it('every code of the alarm has a text of its own', () => {
    for (const code of ALERT_CODES) {
      const drawn = drawAlert(alert(code), wide);
      expect(drawn).toContain('✗ ');
      expect(drawn).not.toContain('band.alert');
    }
  });
});

describe('the alarm: colour', () => {
  it('the mark and the cause are red and bold; the title keeps its green', () => {
    const drawn = runs(alertTree(alert('forbidden'), state(), 'pl', 200));
    const cause = drawn.find((run) => run.text.includes('✗'));
    expect(cause?.props).toMatchObject({ color: 'error', weight: 'bold' });
    expect(drawn.find((run) => run.text === 'LoadCraft')?.props).toMatchObject({
      color: '#2fb67c',
    });
  });

  it('a protected environment is red and bold with its mark', () => {
    const guarded = state({ environment: { name: 'prod', protected: true } });
    const drawn = runs(alertTree(alert('timeout'), guarded, 'pl', 200));
    expect(drawn.find((run) => run.text.includes('⚠'))?.props).toMatchObject({
      color: 'error',
      weight: 'bold',
    });
  });
});

describe('a protected environment in the alarm and the decision, at every width', () => {
  const guarded = state({ environment: { name: 'prod', protected: true } });
  const plain = state();
  const marked = (tree: Tree): Run[] => runs(tree).filter((run) => run.text.includes('⚠'));

  const rows: ReadonlyArray<readonly [string, (s: ModState, w: number) => Tree]> = [
    ...ALERT_CODES.map(
      (code) =>
        [`alert ${code}`, (s: ModState, w: number) => alertTree(alert(code), s, 'pl', w)] as const,
    ),
    ['decision', (s, w) => decisionTree(decision('potwierdź 3 pola profilu'), s, 'pl', w)],
    ['decision long', (s, w) => decisionTree(decision('x'.repeat(250)), s, 'pl', w)],
  ];

  for (const [name, draw] of rows) {
    it(`${name}: red mark at 35, 72, 115 and 155`, () => {
      for (const width of [35, 72, 115, 155]) {
        const found = marked(draw(guarded, width));
        expect(found.length, `${name} ${String(width)}`).toBeGreaterThan(0);
        expect(found[0]?.props, `${name} ${String(width)}`).toMatchObject({
          color: 'error',
          weight: 'bold',
        });
        expect(line(draw(guarded, width))).toContain('⚠');
      }
    });

    it(`${name}: no mark for a plain environment`, () => {
      for (const width of [35, 72, 115, 155]) {
        expect(marked(draw(plain, width))).toHaveLength(0);
      }
    });
  }
});

describe('the alarm: what gives way as the width shrinks', () => {
  const mode = alert('unauthorized');

  it('first the title, then the advice, then the scope; the cause is cut only at the very end', () => {
    expect(drawAlert(mode, 100)).toBe(
      'demo-app · staging  ✗ Brak dostępu: token odrzucony (401) · popraw token w ustawieniach pluginu',
    );
    expect(drawAlert(mode, 80)).toBe('demo-app · staging  ✗ Brak dostępu: token odrzucony (401)');
    expect(drawAlert(mode, 50)).toBe('✗ Brak dostępu: token odrzucony (401)');
  });

  it('never wider than the width, down to the narrowest form of the cause', () => {
    for (const code of ALERT_CODES) {
      for (const width of [35, 40, 45, 60, 72, 100, 115, 155]) {
        expect(size(drawAlert(alert(code), width))).toBeLessThanOrEqual(Math.max(width, 36));
      }
    }
  });

  it('the cross and the cause stay in every form', () => {
    for (const width of [20, 35, 72, 155]) {
      expect(drawAlert(mode, width)).toContain('✗ ');
      expect(drawAlert(mode, width)).toContain('(401)');
    }
  });

  it('the mark of a protected environment stays while the scope does, and after it', () => {
    const guarded = state({ environment: { name: 'prod', protected: true } });
    expect(drawAlert(alert('timeout'), 90, 'pl', guarded)).toContain('⚠ prod');
    expect(drawAlert(alert('timeout'), 40, 'pl', guarded)).toMatch(/^⚠ +✗ /u);
  });

  it('the row is one line: the Text cuts at the right edge, never wraps', () => {
    const tree = alertTree(mode, state(), 'pl', 10);
    expect(wrapOf(tree)).toBe('truncate-end');
  });
});

describe('the alarm: what it needs of the state', () => {
  it('draws with no project known (a session whose first read failed)', () => {
    expect(drawAlert(alert('network_error'), 200, 'pl', INITIAL_STATE)).toBe(
      'LoadCraft  ✗ Brak połączenia z serwerem LoadCraft · /loadcraft:doctor',
    );
  });

  it('a name of the project that carries escape sequences or a secret is made safe', () => {
    const hostile = state({
      project: {
        name: 'demo\u001b[31m-app Bearer CANARY-SECRET-7f3a',
        id: 'p1',
      },
    });
    const drawn = drawAlert(alert('timeout'), 200, 'pl', hostile);
    expect(drawn).not.toContain('\u001b');
    expect(drawn).not.toContain('CANARY-SECRET-7f3a');
  });

  it('says nothing from the server: only the words of the code', () => {
    const forged: Alert = { ...alert('unauthorized'), code: 'unauthorized' };
    expect(drawAlert(forged, 200)).not.toMatch(/https?:|Bearer|token=/);
  });
});

describe('the decision', () => {
  it('while the mod waits in its own question: the yellow words, no more', () => {
    expect(drawDecision(decision(), 200)).toBe(
      'LoadCraft · demo-app · staging  ⏸ Czeka na Twoją decyzję',
    );
    const drawn = runs(decisionTree(decision(), state(), 'pl', 200));
    expect(drawn.find((run) => run.text.includes('⏸'))?.props).toMatchObject({
      color: 'warning',
      weight: 'bold',
    });
  });

  it('a hostile label of an operation is drawn masked, on one line', () => {
    const drawn = drawDecision(
      decision(`Check\nout\u001b[31m password=hunter2secret ${'x'.repeat(200)}`),
      400,
    );
    expect(drawn).not.toContain('hunter2secret');
    expect(drawn).not.toContain('\n');
    expect(drawn).toContain('⏸ Czeka na Twoją decyzję: Check');
  });

  it('with the request the server wrote (needs_user), after the colon', () => {
    expect(drawDecision(decision('potwierdź 3 pola profilu'), 200)).toBe(
      'LoadCraft · demo-app · staging  ⏸ Czeka na Twoją decyzję: potwierdź 3 pola profilu',
    );
    expect(drawDecision(decision('confirm 3 fields'), 200, 'en')).toContain(
      '⏸ Waiting for your decision: confirm 3 fields',
    );
  });

  it('the request is cut from its end, the words of the decision never', () => {
    const long = 'potwierdź '.repeat(20).trim();
    const narrow = drawDecision(decision(long), 70);
    expect(narrow).toContain('⏸ Czeka na Twoją decyzję');
    expect(size(narrow)).toBeLessThanOrEqual(70);
    const tiny = drawDecision(decision(long), 36);
    expect(tiny).toContain('Twoja decyzja');
  });

  it('what the server asked is masked: a credential and escape sequences never reach the band', () => {
    const drawn = drawDecision(
      decision('podaj \u001b[31mtoken=CANARY-SECRET-7f3a\u001b[0m\nBearer abcdef1234567890abcdef'),
      300,
    );
    expect(drawn).not.toContain('CANARY-SECRET-7f3a');
    expect(drawn).not.toContain('\u001b');
    expect(drawn).not.toContain('\n');
  });

  it('is one line that the Text cuts at its right edge', () => {
    expect(wrapOf(decisionTree(decision('x'), state(), 'pl', 20))).toBe('truncate-end');
  });
});
