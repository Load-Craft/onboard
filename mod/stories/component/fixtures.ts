/**
 * The data sets of the card component, as static literals: each is a deck of `CardSpec`s, mapped
 * from a kind of card the mod has (a finished test, a failed test, a failed operation, a self-check
 * repair, flows on an older documentation, profile fields to confirm) or from a feature of the
 * component (meta rows, a grid of numbers, details, a disabled button with its reason, a button in
 * progress, a queue of three, an update by key, the compact form at 40 columns, pinned and expiring
 * cards, one button for every kind of action). No file is read, no project, no name of a system
 * under test. A reason of the server is English in both languages: it is the text of the server,
 * not of the card. Every text goes through the sieve (`safe`) on its way in.
 */

import type { Locale } from '../../src/i18n.js';
import type { CardDataSet } from '../catalog.js';
import { ask } from '../../src/card/actions.js';
import { advanceCard } from './customs.js';
import { seeded } from '../../src/card/deck.js';
import { LAYOUT_DATASETS } from './fixturesK.js';
import { MOD_DATASETS } from './fixturesMod.js';
import { LIMIT, safe } from '../../src/card/safe.js';
import { componentTexts } from './texts.js';
import {
  kept,
  type ActionSpec,
  type ButtonSpec,
  type CardSpec,
  type MetaSpec,
  type PaneTab,
} from '../../src/card/types.js';

type Texts = ReturnType<typeof componentTexts>;

const MINUTE = 60_000;

/** The handle of the run the cards of the mod are about; the sieve and the copy button take it as text. */
const HANDLE = 'e-3f9a12c4';

const line = (t: Texts, key: string) => ({ kind: 'line' as const, text: safe(t(key), LIMIT.line) });

const button = (
  id: string,
  label: string,
  action: ActionSpec,
  over: Partial<ButtonSpec> = {},
): ButtonSpec => ({ id, label: safe(label, LIMIT.label), action, ...over });

const open = (t: Texts, tab: PaneTab, over: Partial<ButtonSpec> = {}): ButtonSpec =>
  button(
    `open-${tab}`,
    t('act.open', { tab: t(`tab.${tab}`) }),
    { kind: 'pane', tab },
    { tone: 'primary', ...over },
  );

/** The same button, its action kept open: it does not close the card. */
const keep = (spec: ButtonSpec): ButtonSpec => ({ ...spec, action: kept(spec.action) });

const close = (t: Texts): ButtonSpec => button('close', t('act.close'), { kind: 'dismiss' });
const later = (t: Texts, minutes = 60): ButtonSpec =>
  button('later', t('act.later'), { kind: 'snooze', minutes });
const askClaude = (t: Texts): ButtonSpec =>
  button('ask', t('act.ask'), ask(safe(t('ask.why'), LIMIT.ask)));
const rerun = (t: Texts, over: Partial<ButtonSpec> = {}): ButtonSpec =>
  button('rerun', t('act.rerun'), ask(safe(t('ask.rerun'), LIMIT.ask)), over);
const copyHandle = (t: Texts): ButtonSpec =>
  button('copy', t('act.copy'), { kind: 'copy', value: safe(HANDLE, LIMIT.value) });

/** The meta of a card about a run: what ran and where (left), which run (right), how long ago (title row). */
const runMeta = (t: Texts, now: number, minutesAgo: number): MetaSpec => ({
  context: [safe(t('passed.subject'), LIMIT.part), safe(t('passed.env'), LIMIT.part)],
  id: { text: safe(HANDLE, LIMIT.part), cut: 'never' },
  at: now - minutesAgo * MINUTE,
});

const dataset =
  (build: (t: Texts, now: number) => readonly CardSpec[]) => (locale: Locale, now: number) =>
    seeded(build(componentTexts(locale), now));

const FEATURE_DATASETS: readonly CardDataSet[] = [
  {
    id: 'test-passed',
    name: 'Test passed',
    description:
      'A finished test that met its SLA: success, the meta line, a grid of numbers, five buttons (a tab, a command, a copy, a close).',
    kind: 'end',
    build: dataset((t, now) => [
      {
        key: `end:${HANDLE}`,
        role: 'success',
        title: safe(t('passed.title'), LIMIT.title),
        meta: runMeta(t, now, 12),
        body: [
          {
            kind: 'grid',
            pairs: [
              { label: safe(t('passed.p95'), LIMIT.rowLabel), value: { value: 412, format: 'ms' } },
              {
                label: safe(t('passed.rate'), LIMIT.rowLabel),
                value: { value: 1284, format: 'rate' },
              },
              {
                label: safe(t('passed.errors'), LIMIT.rowLabel),
                value: { value: 0.6, format: 'pct' },
              },
            ],
          },
        ],
        buttons: [
          open(t, 'results'),
          button('report', t('act.report'), { kind: 'pane', tab: 'results' }),
          button('compare', t('act.compare'), {
            kind: 'command',
            name: 'loadcraft-compare',
            args: safe(HANDLE, LIMIT.value),
          }),
          copyHandle(t),
          close(t),
        ],
      },
    ]),
  },
  {
    id: 'test-failed',
    name: 'Test failed, with a reason and the log',
    description:
      'A failed test: failure, the reason of the server, the details (short in the card, the log after "more"), a question for Claude.',
    kind: 'end',
    build: dataset((t, now) => [
      {
        key: `end:${HANDLE}`,
        role: 'failure',
        title: safe(t('failed.title'), LIMIT.title),
        meta: runMeta(t, now, 2),
        body: [
          line(t, 'failed.reason'),
          {
            kind: 'details',
            summary: safe(t('failed.summary'), LIMIT.summary),
            full: safe(t('failed.log'), LIMIT.full),
          },
        ],
        buttons: [open(t, 'run'), askClaude(t), rerun(t), copyHandle(t), close(t)],
      },
    ]),
  },
  {
    id: 'operation-failed',
    name: 'Operation failed, no reason, a danger button',
    description: 'A failed operation with no reason: a danger button beside the main one.',
    kind: 'end',
    build: dataset((t) => [
      {
        key: 'end:op-1',
        role: 'failure',
        title: safe(t('operation.title'), LIMIT.title),
        body: [line(t, 'operation.noReason')],
        buttons: [
          open(t, 'project'),
          button(
            'discard',
            t('act.discard'),
            { kind: 'custom', name: 'demo.discard', params: { locale: t.locale } },
            { tone: 'danger' },
          ),
          close(t),
        ],
      },
    ]),
  },
  {
    id: 'check-repair',
    name: 'Self-check repairing',
    description: 'The self-check failed and Claude repairs it: warning, the attempt and the step.',
    kind: 'check',
    build: dataset((t, now) => [
      {
        key: 'check:checkout',
        role: 'warning',
        title: safe(t('check.title'), LIMIT.title),
        meta: { context: [safe(t('check.attempt'), LIMIT.part)], at: now - 3 * MINUTE },
        body: [line(t, 'check.reason')],
        buttons: [open(t, 'run'), close(t)],
      },
    ]),
  },
  {
    id: 'old-docs',
    name: 'Flows on older documentation',
    description: 'Three flows on an older version of the API documentation: info, preview / later.',
    kind: 'docs',
    build: dataset((t) => [
      {
        key: 'docs:a1b2c3d4',
        role: 'info',
        title: safe(t('docs.title'), LIMIT.title),
        body: [line(t, 'docs.names')],
        buttons: [
          button('preview', t('act.preview'), ask(safe(t('ask.migrate'), LIMIT.ask)), {
            tone: 'primary',
          }),
          later(t),
        ],
      },
    ]),
  },
  {
    id: 'uncertain-fields',
    name: 'Profile fields to confirm',
    description: 'Two profile fields the analysis was unsure of: warning, open / later.',
    kind: 'profile',
    build: dataset((t) => [
      {
        key: 'profile:e5f6a7b8',
        role: 'warning',
        title: safe(t('fields.title'), LIMIT.title),
        body: [line(t, 'fields.names')],
        buttons: [open(t, 'project'), later(t, 30)],
      },
    ]),
  },
  {
    id: 'no-title',
    name: 'No title',
    description:
      'A card with no title: no rule, the icon leads the first line, the body and two buttons.',
    build: dataset((t) => [
      {
        key: 'plain:start',
        role: 'neutral',
        body: [line(t, 'plain.body')],
        buttons: [
          button('start', t('act.start'), ask(safe(t('ask.start'), LIMIT.ask)), {
            tone: 'primary',
          }),
          close(t),
        ],
      },
    ]),
  },
  {
    id: 'one-button',
    name: 'One button',
    description: 'A card with one button: the ring has only one place to stand.',
    build: dataset((t) => [
      {
        key: 'info:env',
        role: 'info',
        title: safe(t('one.title'), LIMIT.title),
        body: [line(t, 'one.body')],
        buttons: [close(t)],
      },
    ]),
  },
  {
    id: 'six-buttons',
    name: 'Six buttons',
    description:
      'Six buttons, one of them danger: they wrap to a second row where they do not fit.',
    build: dataset((t) => [
      {
        key: 'six:buttons',
        role: 'neutral',
        title: safe(t('six.title'), LIMIT.title),
        body: [line(t, 'six.body')],
        buttons: [
          open(t, 'results'),
          button('report', t('act.report'), { kind: 'pane', tab: 'results' }),
          button('compare', t('act.compare'), { kind: 'command', name: 'loadcraft-compare' }),
          rerun(t),
          button(
            'discard',
            t('act.discard'),
            { kind: 'custom', name: 'demo.discard', params: { locale: t.locale } },
            { tone: 'danger' },
          ),
          close(t),
        ],
      },
    ]),
  },
  {
    id: 'long-title',
    name: 'Long title and long body',
    description: 'A title and a body longer than the band: the title is cut, the body wraps.',
    build: dataset((t) => [
      {
        key: 'long:title',
        role: 'info',
        title: safe(t('long.title'), LIMIT.title),
        body: [line(t, 'long.body')],
        buttons: [close(t)],
      },
    ]),
  },
  {
    id: 'secret-masked',
    name: 'Secret masked in the reason',
    description:
      'The reason carries a credential (a header with a bearer token): the sieve masks it before the card is drawn.',
    kind: 'end',
    build: dataset((t) => [
      {
        key: 'end:masked',
        role: 'failure',
        title: safe(t('masked.title'), LIMIT.title),
        body: [line(t, 'masked.reason')],
        buttons: [open(t, 'run'), askClaude(t), close(t)],
      },
    ]),
  },
  {
    id: 'narrow-40',
    name: 'Narrow terminal, 40 columns: the compact form',
    description:
      'At 40 columns a card is one line and "more" (and ‹ 1/2 › counts the queue); "more" opens the full card.',
    columns: 40,
    build: dataset((t, now) => [
      {
        key: 'end:narrow',
        role: 'failure',
        title: safe(t('narrow.title'), LIMIT.title),
        meta: runMeta(t, now, 5),
        body: [line(t, 'narrow.reason')],
        buttons: [open(t, 'run'), askClaude(t), rerun(t), close(t)],
      },
      {
        key: 'docs:narrow',
        role: 'info',
        title: safe(t('narrow.next'), LIMIT.title),
        body: [],
        buttons: [later(t)],
      },
    ]),
  },
  {
    id: 'details',
    name: 'Collapsible details',
    description:
      'A short form in the card and the full text after "more"; the button turns into "less".',
    build: dataset((t) => [
      {
        key: 'import:warnings',
        role: 'warning',
        title: safe(t('details.title'), LIMIT.title),
        body: [
          line(t, 'details.line'),
          {
            kind: 'details',
            summary: safe(t('details.summary'), LIMIT.summary),
            full: safe(t('details.full'), LIMIT.full),
          },
        ],
        buttons: [open(t, 'project'), close(t)],
      },
    ]),
  },
  {
    id: 'disabled-reason',
    name: 'A disabled button with its reason',
    description:
      'The button stays on the card, dim; a press runs nothing and a toast says why it is off.',
    kind: 'end',
    build: dataset((t) => [
      {
        key: 'end:disabled',
        role: 'failure',
        title: safe(t('disabled.title'), LIMIT.title),
        body: [line(t, 'disabled.reason')],
        buttons: [
          rerun(t, { disabled: { reason: safe(t('disabled.off'), LIMIT.reason) } }),
          open(t, 'run'),
          close(t),
        ],
      },
    ]),
  },
  {
    id: 'in-progress',
    name: 'A button in progress, then its result',
    description:
      'The first button calls a registered function that takes a moment: it shows "…", is dim and ignores a second press, then a toast says what came back. The second one fails: a toast says why.',
    build: dataset((t) => [
      {
        key: 'check:target',
        role: 'info',
        title: safe(t('progress.title'), LIMIT.title),
        body: [line(t, 'progress.body')],
        buttons: [
          button(
            'check',
            t('act.check'),
            {
              kind: 'custom',
              name: 'demo.slow',
              params: { ms: 1_500, locale: t.locale },
              keepOpen: true,
            },
            { tone: 'primary' },
          ),
          button('fail', t('act.fail'), {
            kind: 'custom',
            name: 'demo.fail',
            params: { ms: 600, locale: t.locale },
          }),
          close(t),
        ],
      },
    ]),
  },
  {
    id: 'queue-of-3',
    name: 'A queue of three, with ‹ 1/3 ›',
    description:
      'Three cards in one queue, the most urgent first: ‹ › walk them, the counter says how many wait.',
    kind: 'end',
    build: dataset((t, now) => [
      {
        key: 'end:q-1',
        role: 'failure',
        title: safe(t('queue.first'), LIMIT.title),
        meta: runMeta(t, now, 1),
        body: [line(t, 'queue.body')],
        buttons: [open(t, 'run'), close(t)],
      },
      {
        key: 'profile:q-2',
        role: 'warning',
        title: safe(t('queue.second'), LIMIT.title),
        body: [line(t, 'fields.names')],
        buttons: [open(t, 'project'), later(t)],
      },
      {
        key: 'end:q-3',
        role: 'success',
        title: safe(t('queue.third'), LIMIT.title),
        meta: runMeta(t, now, 25),
        body: [],
        buttons: [open(t, 'results'), close(t)],
      },
    ]),
  },
  {
    id: 'update-by-key',
    name: 'The same matter updates its card',
    description:
      'Each press calls a function that answers the card again with the same key: step 1, 2, 3, and no second card appears.',
    build: (locale, now) => seeded([advanceCard(locale, 1, now)]),
  },
  {
    id: 'every-action',
    name: 'One button for every kind of action',
    description:
      'Ask, tab, command, copy, details, close, hide for 10 minutes, a registered function: each says what it did.',
    build: dataset((t, now) => [
      {
        key: 'every:action',
        role: 'neutral',
        title: safe(t('every.title'), LIMIT.title),
        meta: runMeta(t, now, 7),
        body: [
          line(t, 'every.body'),
          {
            kind: 'details',
            summary: safe(t('every.summary'), LIMIT.summary),
            full: safe(t('every.full'), LIMIT.full),
          },
        ],
        buttons: [
          keep(askClaude(t)),
          keep(open(t, 'results', { tone: 'neutral' })),
          button('compare', t('act.compare'), {
            kind: 'command',
            name: 'loadcraft-compare',
            args: safe(HANDLE, LIMIT.value),
            keepOpen: true,
          }),
          copyHandle(t),
          button('details', t('act.details'), { kind: 'expand' }),
          button('hide', t('act.hide'), { kind: 'snooze', minutes: 10 }),
          button('custom', t('act.custom'), {
            kind: 'custom',
            name: 'demo.echo',
            params: { locale: t.locale, run: HANDLE, loud: true, n: 3 },
            keepOpen: true,
          }),
          close(t),
        ],
      },
    ]),
  },
  {
    id: 'pinned-expiring',
    name: 'Priority, pinned and expiring',
    description:
      'A pinned card stands in front whatever its priority; a failure is before the news; a card with a time goes when it has passed.',
    build: dataset((t, now) => [
      {
        key: 'pin:env',
        role: 'info',
        title: safe(t('pinned.title'), LIMIT.title),
        body: [line(t, 'pinned.body')],
        buttons: [close(t)],
        priority: 4,
        pinned: true,
      },
      {
        key: 'end:urgent',
        role: 'failure',
        title: safe(t('urgent.title'), LIMIT.title),
        body: [line(t, 'urgent.body')],
        buttons: [open(t, 'run'), close(t)],
        priority: 1,
      },
      {
        key: 'end:expiring',
        role: 'warning',
        title: safe(t('expiring.title'), LIMIT.title),
        body: [line(t, 'expiring.body')],
        buttons: [close(t)],
        expiresAt: now + 45_000,
      },
    ]),
  },
  {
    id: 'choice-closes',
    name: 'A choice closes the card',
    description:
      'A choice (ask, tab, command, function) closes the card once it succeeded and the next one comes forward; "details" and "copy" leave it; a failing call leaves it with the error; "refresh" is marked keepOpen.',
    build: dataset((t, now) => [
      {
        key: 'choice:first',
        role: 'warning',
        title: safe(t('choice.title'), LIMIT.title),
        meta: runMeta(t, now, 4),
        body: [
          line(t, 'choice.body'),
          {
            kind: 'details',
            summary: safe(t('every.summary'), LIMIT.summary),
            full: safe(t('every.full'), LIMIT.full),
          },
        ],
        buttons: [
          open(t, 'run'),
          button('details', t('act.details'), { kind: 'expand' }),
          copyHandle(t),
          button('refresh', t('act.check'), {
            kind: 'custom',
            name: 'demo.slow',
            params: { ms: 600, locale: t.locale },
            keepOpen: true,
          }),
          button('fail', t('act.fail'), {
            kind: 'custom',
            name: 'demo.fail',
            params: { ms: 300, locale: t.locale },
          }),
        ],
      },
      {
        key: 'choice:second',
        role: 'info',
        title: safe(t('choice.next'), LIMIT.title),
        body: [],
        buttons: [open(t, 'results')],
      },
    ]),
  },
];

/** The sets of the features of the component, then those of the ten cards of the design. */
export const COMPONENT_DATASETS: readonly CardDataSet[] = [
  ...FEATURE_DATASETS,
  ...LAYOUT_DATASETS,
  ...MOD_DATASETS,
];
