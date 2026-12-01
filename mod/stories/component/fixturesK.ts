/**
 * The data sets of the ten cards of the design (K1 to K10), drawn from the examples of the layout
 * system. They are FIXTURE ONLY: the mod does not make these cards yet, and several of the facts
 * on them are not in its data yet (the time that is left of a test, the series of the chart, the
 * thresholds of the SLA with their values, the verdict of an older run, the description of a method
 * of building flows). A set says so in its description. Nothing here reads a file or a project; the
 * names are those of an imaginary shop. Every text goes through the sieve.
 */

import { num } from '../../../mcp/src/render/primitives.js';
import type { Locale } from '../../src/i18n.js';
import type { CardDataSet } from '../catalog.js';
import { ask } from '../../src/card/actions.js';
import { seeded } from '../../src/card/deck.js';
import { LIMIT, safe } from '../../src/card/safe.js';
import {
  kept,
  type ActionSpec,
  type BlockSpec,
  type ButtonSpec,
  type CardSpec,
  type Cell,
  type ChoiceItem,
  type MetaSpec,
  type Num,
} from '../../src/card/types.js';

const MINUTE = 60_000;
const SECOND = 1_000;
const HANDLE = 'e-3f9a12c4';
const SUBJECT = 'Checkout as a guest';
const ENV = 'qa';

type Dict = Readonly<Record<string, string>>;

const en: Dict = {
  'act.ask': 'Ask Claude',
  'act.hide': 'Hide',
  'act.close': 'Close',
  'act.later': 'Later',
  'act.stop': 'Stop the test',
  'act.report': 'Report',
  'act.compare': 'Compare with baseline',
  'act.compare.short': 'Baseline',
  'act.runs': 'Other runs…',
  'act.next': 'What next?',
  'act.step': 'Ask about step 4',
  'act.preview': 'Preview migration',
  'act.fields': 'Go through the fields',
  'act.check': 'Check the connection',
  'act.again': 'Check again',
  'act.data': 'Prepare data',
  'act.build': 'Build {count}',
  'act.visible': 'Select visible',
  'act.full': 'Full list',
  'act.compareRuns': 'Compare',
  'k1.title': 'Test running',
  'k1.left': '3:20 left',
  'k1.peak': 'peak 712/s',
  'k1.live': 'Live results ↗',
  'k1.rate': 'requests/s',
  'k1.rate.short': '/s',
  'k1.errors': 'errors',
  'k1.errors.short': 'err.',
  'k1.progress': '6:40 / 10:00',
  'k1.time': '7:00',
  'k1.building.title': 'Test is building',
  'k1.building.right': 'building… 0:42',
  'k1.building.line': 'The numbers appear once the load starts.',
  'k1.stale.line': 'No fresh reading — the numbers may be out of date.',
  'k1.stopping.title': 'Stopping the test…',
  'k1.stopping.count': 'consent 10 s ago',
  'k1.stopping.line': 'Waiting for the server to confirm the stop.',
  'k1.lost.title': 'Unsure what the test is doing',
  'k1.lost.line':
    'The plugin lost the reading of the test. Claude will check whether it still runs.',
  'k2.title': 'Test finished',
  'k2.unmet': 'SLA not met',
  'k2.unmet.aside': 'limits 2 of 4 ✗',
  'k2.unmet.short': '2 of 4 ✗',
  'k2.met.short': '4 of 4 ✓',
  'k2.met': 'SLA met',
  'k2.met.aside': 'limits 4 of 4 ✓',
  'k2.lead': 'limit',
  'k2.more': 'and 1 more',
  'k2.p95': 'p95',
  'k2.errors': 'errors',
  'k2.rate': 'requests/s',
  'k2.total': 'requests',
  'k2.time': 'time',
  'k2.verifying': 'Checking the SLA verdict…',
  'k2.verifying.aside': 'try 1 of 4',
  'k2.failed.title': 'Test failed',
  'k2.failed.reason': 'The target answered 503 to every request in the first minute.',
  'k2.failed.full':
    'The target answered 503 to every request in the first minute. The run stopped by the SLA gate after 3 retries, and no later request reached the target.',
  'k2.stopped.title': 'Test stopped',
  'k2.stopped.right': 'at 4:12 of 10:00',
  'k2.unrated': 'SLA not rated',
  'k2.unrated.note': 'report not read after 4 tries',
  'k3.title': 'Failed: scenario generation',
  'k3.reason': 'The generator could not resolve the variable #{cartId} in…',
  'k3.full':
    'The generator could not resolve the variable #{cartId} in the step "Add an item": no earlier step of the flow sets it, and the documentation has no field of that name.',
  'k4.title': 'Self-check',
  'k4.running': 'A run is on: compile, then requests',
  'k4.scenarios': 'scenarios {done} of 3 {dots}',
  'k4.of': 'of',
  'k4.try': 'try {count}',
  'k4.tries': '{count} tries',
  'k4.repair': 'AI repair 1 of 2',
  'k4.step': 'step 4',
  'k4.stepName': 'Add an item',
  'k4.code': 'HTTP 500',
  'k4.reason': 'The server answered 500 to the request that adds an item.',
  'k4.failed.title': 'Self-check did not pass',
  'k4.afterRepair': 'After AI repair',
  'k4.rounds': 'rounds 2 of 2',
  'k4.passed.title': 'Self-check passed',
  'k4.passed.note': 'After AI repair (1 round)',
  'k5.title': 'Profile fields to confirm',
  'k5.count': '{count} fields',
  'k5.count.one': '1 field',
  'k6.title': 'Flows on older API documentation',
  'k6.count': '{count} flows',
  'k7.title': 'Environment not checked',
  'k7.never': 'never',
  'k7.changed': 'environments last changed 2 days ago',
  'k7.line': 'A test will not start on an environment that does not answer.',
  'k7.down.title': 'Environment does not answer',
  'k7.down.api': 'no answer ✗',
  'k7.down.line': 'The API address did not answer correctly.',
  'k8.title': 'No test data',
  'k8.count': '{count} slots',
  'k9.title': 'Next step: build flows',
  'k9.step': 'step 3 of 5',
  'k9.docs': 'From the API documentation',
  'k9.docs.note': 'from the endpoint descriptions',
  'k9.har': 'From a HAR recording',
  'k9.har.note': 'from recorded traffic',
  'k9.desc': 'From a description (browser)',
  'k9.desc.note': 'driven in a browser',
  'k9.manual': 'By hand, from endpoints',
  'k9.manual.note': 'from the list of endpoints',
  'k9.off': '⊘ From a description: no frontend address.',
  'k9.journeys.title': 'Choose journeys to build',
  'k9.selected': 'selected 2 · max 10',
  'k9.pages': '‹ 1–5 of 9 ›',
  'k9.type.journey': 'journey',
  'k9.type.crud': 'CRUD',
  'k9.type.rejected': 'login rejected',
  'k9.steps': '{count} steps',
  'k9.steps.one': '1 step',
  'k9.steps.short': '{count} st.',
  'k10.title': 'Choose two runs to compare',
  'k10.selected': 'selected 1 of 2',
  'k10.pages': '‹ 1–4 of 20 ›',
  'k10.pick': 'pick 1 more',
  'k10.today': 'today 14:02',
  'k10.yesterday': 'yesterday 16:40',
  'k10.stop': '• stop',
  'k10.empty': 'The project has only 1 run — two are needed to compare.',
  'ask.text': 'The user asks in the LoadCraft card about this case.',
};

const pl: Dict = {
  'act.ask': 'Zapytaj Claude’a',
  'act.hide': 'Ukryj',
  'act.close': 'Zamknij',
  'act.later': 'Później',
  'act.stop': 'Zatrzymaj test',
  'act.report': 'Raport',
  'act.compare': 'Porównaj z bazą',
  'act.compare.short': 'Z bazą',
  'act.runs': 'Inne runy…',
  'act.next': 'Co dalej?',
  'act.step': 'Zapytaj o krok 4',
  'act.preview': 'Podgląd migracji',
  'act.fields': 'Przejdź przez pola',
  'act.check': 'Sprawdź połączenie',
  'act.again': 'Sprawdź ponownie',
  'act.data': 'Przygotuj dane',
  'act.build': 'Zbuduj {count}',
  'act.visible': 'Zaznacz widoczne',
  'act.full': 'Pełna lista',
  'act.compareRuns': 'Porównaj',
  'k1.title': 'Test trwa',
  'k1.left': 'zostało 3:20',
  'k1.peak': 'maks. 712/s',
  'k1.live': 'Wyniki na żywo ↗',
  'k1.rate': 'żądań/s',
  'k1.rate.short': '/s',
  'k1.errors': 'błędy',
  'k1.errors.short': 'bł.',
  'k1.progress': '6:40 / 10:00',
  'k1.time': '7:00',
  'k1.building.title': 'Test się buduje',
  'k1.building.right': 'budowanie… 0:42',
  'k1.building.line': 'Liczby pojawią się, gdy ruszy obciążenie.',
  'k1.stale.line': 'Brak świeżego odczytu — liczby mogą być nieaktualne.',
  'k1.stopping.title': 'Zatrzymuję test…',
  'k1.stopping.count': 'zgoda 10 s temu',
  'k1.stopping.line': 'Czekam, aż serwer potwierdzi zatrzymanie.',
  'k1.lost.title': 'Nie wiem, co z testem',
  'k1.lost.line': 'Wtyczka zgubiła odczyt testu. Claude sprawdzi, czy nadal trwa.',
  'k2.title': 'Test zakończony',
  'k2.unmet': 'SLA niespełnione',
  'k2.unmet.aside': 'progi 2 z 4 ✗',
  'k2.unmet.short': '2 z 4 ✗',
  'k2.met.short': '4 z 4 ✓',
  'k2.met': 'SLA spełnione',
  'k2.met.aside': 'progi 4 z 4 ✓',
  'k2.lead': 'próg',
  'k2.more': 'i 1 więcej',
  'k2.p95': 'p95',
  'k2.errors': 'błędy',
  'k2.rate': 'żądań/s',
  'k2.total': 'żądań',
  'k2.time': 'czas',
  'k2.verifying': 'Sprawdzam werdykt SLA…',
  'k2.verifying.aside': 'próba 1 z 4',
  'k2.failed.title': 'Test nie powiódł się',
  'k2.failed.reason': 'The target answered 503 to every request in the first minute.',
  'k2.failed.full':
    'The target answered 503 to every request in the first minute. The run stopped by the SLA gate after 3 retries, and no later request reached the target.',
  'k2.stopped.title': 'Test zatrzymany',
  'k2.stopped.right': 'po 4:12 z 10:00',
  'k2.unrated': 'SLA nieocenione',
  'k2.unrated.note': 'raport nieodczytany po 4 próbach',
  'k3.title': 'Niepowodzenie: generowanie scenariuszy',
  'k3.reason': 'The generator could not resolve the variable #{cartId} in…',
  'k3.full':
    'The generator could not resolve the variable #{cartId} in the step "Add an item": no earlier step of the flow sets it, and the documentation has no field of that name.',
  'k4.title': 'Samosprawdzenie',
  'k4.running': 'Trwa przebieg: kompilacja, potem żądania',
  'k4.scenarios': 'scenariusze {done} z 3 {dots}',
  'k4.of': 'z',
  'k4.try': 'próba {count}',
  'k4.tries': '{count} próby',
  'k4.repair': 'Naprawa AI 1 z 2',
  'k4.step': 'krok 4',
  'k4.stepName': 'Add an item',
  'k4.code': 'HTTP 500',
  'k4.reason': 'The server answered 500 to the request that adds an item.',
  'k4.failed.title': 'Samosprawdzenie nie przeszło',
  'k4.afterRepair': 'Po naprawie AI',
  'k4.rounds': 'rundy 2 z 2',
  'k4.passed.title': 'Samosprawdzenie przeszło',
  'k4.passed.note': 'Po naprawie AI (1 runda)',
  'k5.title': 'Pola profilu do potwierdzenia',
  'k5.count': '{count} pola',
  'k5.count.one': '1 pole',
  'k5.count.many': '{count} pól',
  'k6.title': 'Flowy na starszej dokumentacji API',
  'k6.count': '{count} flowy',
  'k7.title': 'Środowisko niesprawdzone',
  'k7.never': 'nigdy',
  'k7.changed': 'ostatnia zmiana środowisk 2 dni temu',
  'k7.line': 'Test nie ruszy na środowisku, które nie odpowiada.',
  'k7.down.title': 'Środowisko nie odpowiada',
  'k7.down.api': 'nie odpowiada ✗',
  'k7.down.line': 'Adres API nie odpowiedział poprawnie.',
  'k8.title': 'Brak danych testowych',
  'k8.count': '{count} sloty',
  'k9.title': 'Następny krok: zbuduj flowy',
  'k9.step': 'krok 3 z 5',
  'k9.docs': 'Z dokumentacji API',
  'k9.docs.note': 'z opisów endpointów',
  'k9.har': 'Z nagrania HAR',
  'k9.har.note': 'z nagranego ruchu',
  'k9.desc': 'Z opisu (przeglądarka)',
  'k9.desc.note': 'w przeglądarce',
  'k9.manual': 'Ręcznie, z endpointów',
  'k9.manual.note': 'z listy endpointów',
  'k9.off': '⊘ Z opisu: brak adresu frontendu.',
  'k9.journeys.title': 'Wybierz podróże do zbudowania',
  'k9.selected': 'zaznaczone 2 · maks. 10',
  'k9.pages': '‹ 1–5 z 9 ›',
  'k9.type.journey': 'podróż',
  'k9.type.crud': 'CRUD',
  'k9.type.rejected': 'odmowa logowania',
  'k9.steps': '{count} kroków',
  'k9.steps.one': '1 krok',
  'k9.steps.few': '{count} kroki',
  'k9.steps.short': '{count} kr.',
  'k10.title': 'Wybierz dwa runy do porównania',
  'k10.selected': 'zaznaczone 1 z 2',
  'k10.pages': '‹ 1–4 z 20 ›',
  'k10.pick': 'zaznacz jeszcze 1',
  'k10.today': 'dziś 14:02',
  'k10.yesterday': 'wczoraj 16:40',
  'k10.stop': '• stop',
  'k10.empty': 'W projekcie jest tylko 1 run — do porównania potrzeba dwóch.',
  'ask.text': 'The user asks in the LoadCraft card about this case.',
};

type Words = (key: string, params?: Readonly<Record<string, string | number>>) => string;

function words(locale: Locale): Words {
  const table = locale === 'pl' ? pl : en;
  return (key, params = {}) =>
    Object.entries(params).reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
      table[key] ?? key,
    );
}

// ---- small constructors ---------------------------------------------------------------------------------

/** A press that only says it was pressed; the cards of this file are drawings, they do nothing. */
const echo = (locale: Locale): ActionSpec =>
  kept({ kind: 'custom', name: 'demo.echo', params: { locale } });

const button = (
  id: string,
  label: string,
  action: ActionSpec,
  over: Partial<ButtonSpec> = {},
): ButtonSpec => ({ id, label: safe(label, LIMIT.label), action, ...over });

const closing = (w: Words): ButtonSpec =>
  button('close', w('act.close'), { kind: 'dismiss' }, { rank: 'closing' });
const hide = (w: Words): ButtonSpec =>
  button('hide', w('act.hide'), { kind: 'dismiss' }, { rank: 'closing' });
const later = (w: Words): ButtonSpec =>
  button('later', w('act.later'), { kind: 'snooze', minutes: 120 }, { rank: 'closing' });
const askClaude = (w: Words, id = 'ask', primary = true): ButtonSpec =>
  button(
    id,
    w('act.ask'),
    ask(safe(w('ask.text'), LIMIT.ask)),
    primary ? { tone: 'primary', rank: 'primary' } : {},
  );
const stop = (locale: Locale, w: Words): ButtonSpec =>
  button('stop', w('act.stop'), echo(locale), { tone: 'danger', rank: 'primary' });

/** What a card about a run says under the title: what ran and where, which run, and when. */
const run = (now: number): MetaSpec => ({
  context: [safe(SUBJECT, LIMIT.part), safe(ENV, LIMIT.part)],
  id: { text: safe(HANDLE, LIMIT.part), cut: 'never' },
  at: now,
});

const figure = (value: number, format: Num['format'], over: Partial<Num> = {}): Num => ({
  value,
  format,
  ...over,
});

const stats = (w: Words, rate: number, p95: number, errors: number): BlockSpec => ({
  kind: 'stats',
  chips: [
    {
      label: safe(w('k1.rate'), LIMIT.chip),
      short: safe(w('k1.rate.short'), LIMIT.chip),
      value: figure(rate, 'rate'),
    },
    { label: safe('p95', LIMIT.chip), value: figure(p95, 'ms', { approx: true }) },
    {
      label: safe(w('k1.errors'), LIMIT.chip),
      short: safe(w('k1.errors.short'), LIMIT.chip),
      value: figure(errors, 'pct'),
    },
  ],
});

const progress = (fraction: number | undefined, right: string): BlockSpec => ({
  kind: 'progress',
  ...(fraction === undefined ? {} : { fraction }),
  right: safe(right, LIMIT.part),
});

const SERIES = [
  60, 130, 200, 280, 360, 430, 490, 540, 580, 600, 610, 625, 640, 612, 630, 645, 620, 635, 650, 640,
  712, 640, 630, 645,
];

const status = (
  badge: string,
  tone: CardSpec['role'],
  over: { note?: string; aside?: string; short?: string } = {},
): BlockSpec => ({
  kind: 'status',
  badge: safe(badge, LIMIT.badge),
  tone,
  ...(over.note === undefined ? {} : { note: safe(over.note, LIMIT.line) }),
  ...(over.aside === undefined ? {} : { aside: safe(over.aside, LIMIT.part) }),
  ...(over.short === undefined ? {} : { asideShort: safe(over.short, LIMIT.part) }),
});

const text = (content: string): BlockSpec => ({ kind: 'line', text: safe(content, LIMIT.line) });

const details = (summary: string, full: string): BlockSpec => ({
  kind: 'details',
  summary: safe(summary, LIMIT.summary),
  full: safe(full, LIMIT.full),
});

// ---- the cards ---------------------------------------------------------------------------------------------

function running(locale: Locale, now: number, left: boolean): CardSpec {
  const w = words(locale);
  const base = run(now - 7 * MINUTE);
  return {
    key: `run:${HANDLE}`,
    role: 'info',
    title: safe(w('k1.title'), LIMIT.title),
    pinned: true,
    meta: left
      ? { ...withoutAt(base), protectedEnv: true, count: safe(w('k1.left'), LIMIT.part) }
      : { ...base, atLabel: 'start' },
    body: left
      ? [
          progress(0.67, w('k1.progress')),
          stats(w, 690, 910, 0.6),
          {
            kind: 'spark',
            series: SERIES,
            label: safe(w('k1.rate'), LIMIT.chip),
            note: safe(w('k1.peak'), LIMIT.part),
            link: safe(w('k1.live'), LIMIT.part),
          },
        ]
      : [progress(undefined, w('k1.time')), stats(w, 690, 910, 0.6)],
    buttons: [stop(locale, w), hide(w)],
  };
}

const withoutAt = (meta: MetaSpec): MetaSpec => {
  const { at, ...rest } = meta;
  void at;
  return rest;
};

function operationFailed(locale: Locale, now: number): CardSpec {
  const w = words(locale);
  return {
    key: 'op:scenario_generation:7c1e9a40',
    role: 'failure',
    title: safe(w('k3.title'), LIMIT.title),
    meta: {
      id: { text: safe('scenario_generation:7c1e9a40', LIMIT.part), cut: 'middle' },
      at: now - 3 * MINUTE,
    },
    body: [details(w('k3.reason'), w('k3.full'))],
    buttons: [askClaude(w), closing(w)],
  };
}

function slaTable(w: Words, locale: Locale, unmet: boolean): BlockSpec {
  const grouped = num(1000, locale);
  const rows: Cell[][] = unmet
    ? [
        [
          safe(w('k2.p95'), LIMIT.cell),
          figure(912, 'ms'),
          safe('< 500 ms', LIMIT.cell),
          { sign: 'bad' },
        ],
        [
          safe(w('k2.errors'), LIMIT.cell),
          figure(2.4, 'pct'),
          safe('< 1%', LIMIT.cell),
          { sign: 'bad' },
        ],
        [
          safe(w('k2.rate'), LIMIT.cell),
          figure(1284, 'rate'),
          safe(`> ${grouped}`, LIMIT.cell),
          { sign: 'ok' },
        ],
      ]
    : [];
  return {
    kind: 'table',
    columns: [
      { align: 'left', max: 10 },
      { align: 'right', max: 12 },
      { align: 'left', max: 14, lead: safe(w('k2.lead'), LIMIT.chip) },
      { align: 'left', max: 1 },
    ],
    rows,
    more: safe(w('k2.more'), LIMIT.part),
  };
}

function finished(locale: Locale, now: number, unmet: boolean): CardSpec {
  const w = words(locale);
  const base = run(now - 2 * MINUTE);
  return {
    key: `end:${HANDLE}`,
    role: unmet ? 'failure' : 'success',
    title: safe(w('k2.title'), LIMIT.title),
    meta: base,
    body: unmet
      ? [
          status(w('k2.unmet'), 'failure', {
            aside: w('k2.unmet.aside'),
            short: w('k2.unmet.short'),
          }),
          slaTable(w, locale, true),
        ]
      : [
          status(w('k2.met'), 'success', { aside: w('k2.met.aside'), short: w('k2.met.short') }),
          {
            kind: 'grid',
            pairs: [
              { label: safe(w('k2.rate'), LIMIT.rowLabel), value: figure(1284, 'rate') },
              { label: safe(w('k2.p95'), LIMIT.rowLabel), value: figure(412, 'ms') },
              { label: safe(w('k2.total'), LIMIT.rowLabel), value: figure(770_400, 'int') },
              { label: safe(w('k2.errors'), LIMIT.rowLabel), value: figure(0.6, 'pct') },
              { label: safe(w('k2.time'), LIMIT.rowLabel), value: figure(600, 'clock') },
            ],
          },
        ],
    buttons: [
      unmet
        ? askClaude(w)
        : button(
            'report',
            w('act.report'),
            { kind: 'pane', tab: 'results' },
            { tone: 'primary', rank: 'primary' },
          ),
      ...(unmet ? [button('report', w('act.report'), { kind: 'pane', tab: 'results' })] : []),
      button(
        'compare',
        w('act.compare'),
        { kind: 'command', name: 'loadcraft-compare', args: safe(HANDLE, LIMIT.value) },
        { short: safe(w('act.compare.short'), LIMIT.short) },
      ),
      button('runs', w('act.runs'), { kind: 'command', name: 'loadcraft-compare' }),
      closing(w),
    ],
  };
}

function selfCheck(
  locale: Locale,
  now: number,
  state: 'running' | 'repair' | 'failed' | 'passed',
): CardSpec {
  const w = words(locale);
  const base: MetaSpec = {
    context: [safe(SUBJECT, LIMIT.part), safe(ENV, LIMIT.part)],
    at:
      now -
      (state === 'running' ? 1 : state === 'failed' ? 4 : state === 'passed' ? 0 : 2) * MINUTE,
    ...(state === 'running' ? { atLabel: 'start' as const } : {}),
    id: {
      text: safe(
        state === 'failed'
          ? w('k4.tries', { count: 2 })
          : w('k4.try', { count: state === 'running' ? 1 : 2 }),
        LIMIT.part,
      ),
      cut: 'never',
    },
  };
  const stepRow: BlockSpec = {
    kind: 'table',
    columns: [
      { align: 'left', max: 8 },
      { align: 'left', max: 30, fill: true },
      { align: 'right', max: 10 },
      { align: 'left', max: 1 },
    ],
    rows: [
      [
        safe(w('k4.step'), LIMIT.cell),
        safe(w('k4.stepName'), LIMIT.cell),
        safe(w('k4.code'), LIMIT.cell),
        { sign: 'bad' },
      ],
    ],
  };
  const dots = (done: number): string => `${'●'.repeat(done)}${'○'.repeat(3 - done)}`;
  const scenarios = (done: number): string => w('k4.scenarios', { done, dots: dots(done) });
  const scenariosShort = (done: number): string => `${String(done)} ${w('k4.of')} 3 ${dots(done)}`;
  switch (state) {
    case 'running':
      return {
        key: 'check:checkout',
        role: 'info',
        title: safe(w('k4.title'), LIMIT.title),
        meta: base,
        body: [
          status('', 'info', {
            note: w('k4.running'),
            aside: scenarios(1),
            short: scenariosShort(1),
          }),
        ],
        buttons: [hide(w)],
      };
    case 'repair':
      return {
        key: 'check:checkout',
        role: 'warning',
        title: safe(w('k4.title'), LIMIT.title),
        meta: base,
        body: [
          status(w('k4.repair'), 'warning', { aside: scenarios(1), short: scenariosShort(1) }),
          stepRow,
          details(w('k4.reason'), w('k4.reason')),
        ],
        buttons: [
          { ...askClaude(w, 'ask-step'), label: safe(w('act.step'), LIMIT.label) },
          hide(w),
        ],
      };
    case 'failed':
      return {
        key: 'check:checkout',
        role: 'failure',
        title: safe(w('k4.failed.title'), LIMIT.title),
        meta: base,
        body: [status(w('k4.afterRepair'), 'failure', { note: w('k4.rounds') }), stepRow],
        buttons: [
          { ...askClaude(w, 'ask-step'), label: safe(w('act.step'), LIMIT.label) },
          button('next', w('act.next'), echo(locale)),
          closing(w),
        ],
      };
    case 'passed':
      return {
        key: 'check:checkout',
        role: 'success',
        title: safe(w('k4.passed.title'), LIMIT.title),
        meta: base,
        body: [
          status('', 'success', {
            note: w('k4.passed.note'),
            aside: scenarios(3),
            short: scenariosShort(3),
          }),
        ],
        buttons: [closing(w)],
      };
  }
}

/** "3 pola", "5 pól", "1 pole": the plural of the language. */
function fieldsCount(locale: Locale, count: number): string {
  const w = words(locale);
  if (count === 1) return w('k5.count.one');
  const few = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  return locale === 'pl' && !few ? w('k5.count.many', { count }) : w('k5.count', { count });
}

const fields = (locale: Locale, count: number): CardSpec => {
  const w = words(locale);
  const all = [
    'auth.loginPath',
    'catalog.pageSize',
    'checkout.guestAllowed',
    'cart.maxItems',
    'orders.pageSize',
    'orders.sortBy',
    'search.minLength',
  ];
  const shown = all.slice(0, Math.min(count, 5));
  return {
    key: 'profile:fields',
    role: 'warning',
    title: safe(w('k5.title'), LIMIT.title),
    meta: { count: safe(fieldsCount(locale, count), LIMIT.part) },
    body: [
      {
        kind: 'names',
        items: shown.map((name) => safe(name, LIMIT.name)),
        more: Math.max(0, count - shown.length),
      },
    ],
    buttons: [
      button(
        'go',
        w('act.fields'),
        { kind: 'pane', tab: 'project' },
        { tone: 'primary', rank: 'primary' },
      ),
      later(w),
    ],
  };
};

const flows = (locale: Locale): CardSpec => {
  const w = words(locale);
  return {
    key: 'docs:flows',
    role: 'warning',
    title: safe(w('k6.title'), LIMIT.title),
    meta: { count: safe(w('k6.count', { count: 4 }), LIMIT.part) },
    body: [
      {
        kind: 'names',
        items: [SUBJECT, 'Browse catalog', 'Login'].map((name) => safe(name, LIMIT.name)),
        more: 1,
      },
    ],
    buttons: [
      button('preview', w('act.preview'), echo(locale), { tone: 'primary', rank: 'primary' }),
      later(w),
    ],
  };
};

const neverChecked = (locale: Locale, now: number): CardSpec => {
  const w = words(locale);
  void now;
  return {
    key: 'env:qa',
    role: 'warning',
    title: safe(w('k7.title'), LIMIT.title),
    meta: {
      context: [safe(ENV, LIMIT.part)],
      id: { text: safe(w('k7.changed'), LIMIT.part), cut: 'never' },
      count: safe(w('k7.never'), LIMIT.part),
    },
    body: [text(w('k7.line'))],
    buttons: [
      button('check', w('act.check'), echo(locale), { tone: 'primary', rank: 'primary' }),
      later(w),
    ],
  };
};

const notAnswering = (locale: Locale, now: number): CardSpec => {
  const w = words(locale);
  return {
    key: 'env:qa',
    role: 'failure',
    title: safe(w('k7.down.title'), LIMIT.title),
    meta: { context: [safe(ENV, LIMIT.part)], at: now - 5 * MINUTE, atLabel: 'checked' },
    body: [
      {
        kind: 'grid',
        pairs: [
          { label: safe('API', LIMIT.rowLabel), value: safe(w('k7.down.api'), LIMIT.rowValue) },
        ],
      },
      text(w('k7.down.line')),
    ],
    buttons: [askClaude(w), button('again', w('act.again'), echo(locale)), later(w)],
  };
};

const noData = (locale: Locale): CardSpec => {
  const w = words(locale);
  const names =
    locale === 'pl' ? ['email klienta', 'numer karty'] : ['customer email', 'card number'];
  return {
    key: 'data:slots',
    role: 'warning',
    title: safe(w('k8.title'), LIMIT.title),
    meta: { count: safe(w('k8.count', { count: 2 }), LIMIT.part) },
    body: [{ kind: 'names', items: names.map((name) => safe(name, LIMIT.name)), more: 0 }],
    buttons: [
      button('prepare', w('act.data'), echo(locale), { tone: 'primary', rank: 'primary' }),
      later(w),
    ],
  };
};

const item = (
  locale: Locale,
  id: string,
  label: string,
  over: Partial<ChoiceItem> & { off?: string } = {},
): ChoiceItem => {
  const { off, ...rest } = over;
  return {
    button: button(
      id,
      label,
      echo(locale),
      off === undefined ? {} : { disabled: { reason: safe(off, LIMIT.reason) } },
    ),
    ...rest,
  };
};

function methods(locale: Locale): CardSpec {
  const w = words(locale);
  const cells = (note: string): Cell[] => [safe(note, LIMIT.cell)];
  return {
    key: 'path:methods',
    role: 'info',
    title: safe(w('k9.title'), LIMIT.title),
    meta: { count: safe(w('k9.step'), LIMIT.part) },
    body: [
      {
        kind: 'choice',
        items: [
          item(locale, 'm-docs', w('k9.docs'), {
            cells: cells(w('k9.docs.note')),
            narrowCells: [],
          }),
          item(locale, 'm-har', w('k9.har'), { cells: cells(w('k9.har.note')), narrowCells: [] }),
          item(locale, 'm-desc', w('k9.desc'), {
            cells: cells(w('k9.desc.note')),
            narrowCells: [],
            off: w('k9.off'),
          }),
          item(locale, 'm-manual', w('k9.manual'), {
            cells: cells(w('k9.manual.note')),
            narrowCells: [],
          }),
        ],
      },
      text(w('k9.off')),
    ],
    buttons: [later(w)],
  };
}

/** "1 krok", "4 kroki", "6 kroków": the plural of the language. */
function stepsOf(locale: Locale, count: number): string {
  const w = words(locale);
  if (count === 1) return w('k9.steps.one');
  const few = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  return locale === 'pl' && few ? w('k9.steps.few', { count }) : w('k9.steps', { count });
}

function journeys(locale: Locale): CardSpec {
  const w = words(locale);
  const rows: [string, boolean, string, number][] = [
    [SUBJECT, true, 'k9.type.journey', 6],
    ['Browse catalog', false, 'k9.type.journey', 4],
    ['Login and view orders', true, 'k9.type.journey', 5],
    ['Cart CRUD', false, 'k9.type.crud', 4],
    ['Login rejected', false, 'k9.type.rejected', 2],
  ];
  return {
    key: 'path:journeys',
    role: 'info',
    title: safe(w('k9.journeys.title'), LIMIT.title),
    meta: {
      context: [safe(w('k9.selected'), LIMIT.part)],
      id: { text: safe(w('k9.pages'), LIMIT.part), cut: 'never' },
      count: safe(w('k9.step'), LIMIT.part),
    },
    body: [
      {
        kind: 'choice',
        items: rows.map(([label, checked, type, steps], index) =>
          item(locale, `j-${String(index + 1)}`, label, {
            checked,
            cells: [safe(w(type), LIMIT.cell), safe(stepsOf(locale, steps), LIMIT.cell)],
            narrowCells: [safe(w('k9.steps.short', { count: steps }), LIMIT.cell)],
          }),
        ),
      },
    ],
    buttons: [
      button('build', w('act.build', { count: 2 }), echo(locale), {
        tone: 'primary',
        rank: 'primary',
      }),
      button('visible', w('act.visible'), echo(locale)),
      button('full', w('act.full'), echo(locale)),
      later(w),
    ],
  };
}

function runs(locale: Locale, now: number): CardSpec {
  const w = words(locale);
  void now;
  const rows: [string, boolean, string, string, string][] = [
    ['e-3f9a12c4', true, '✓ SLA', w('k10.today'), '✓'],
    ['e-91bc0d17', false, '✗ SLA', w('k10.yesterday'), '✗'],
    ['e-0a77e5f2', false, '✓ SLA', '28.11 09:15', '✓'],
    ['e-5d20c3aa', false, w('k10.stop'), '27.11 18:03', '•'],
  ];
  return {
    key: 'compare:runs',
    role: 'info',
    title: safe(w('k10.title'), LIMIT.title),
    meta: {
      context: [safe(w('k10.selected'), LIMIT.part)],
      id: { text: safe(w('k10.pages'), LIMIT.part), cut: 'never' },
    },
    body: [
      {
        kind: 'choice',
        items: rows.map(([handle, checked, verdict, when, icon]) =>
          item(locale, `r-${handle.slice(2, 6)}`, handle, {
            checked,
            cells: [safe(SUBJECT, LIMIT.cell), safe(verdict, LIMIT.cell), safe(when, LIMIT.cell)],
            narrowCells: [safe(icon, LIMIT.cell), safe(when, LIMIT.cell)],
          }),
        ),
      },
    ],
    buttons: [
      button('compare', w('act.compareRuns'), echo(locale), {
        tone: 'primary',
        rank: 'primary',
        disabled: { reason: safe(w('k10.pick'), LIMIT.reason) },
      }),
      closing(w),
    ],
  };
}

// ---- the data sets ---------------------------------------------------------------------------------------------

const set =
  (build: (locale: Locale, now: number) => readonly CardSpec[]) => (locale: Locale, now: number) =>
    seeded(build(locale, now));

const FIXTURE = 'Fixture only: the mod does not make this card yet';

export const LAYOUT_DATASETS: readonly CardDataSet[] = [
  {
    id: 'k1-running',
    name: 'K1 · test running',
    description: `${FIXTURE} (time left, series of the chart, live link). Title row, context row with the handle, a bar, chips, a chart with its link, the queue counter ‹ 1/2 ✗ › with the failure that waits.`,
    build: set((locale, now) => [running(locale, now, true), operationFailed(locale, now)]),
  },
  {
    id: 'k1-no-duration',
    name: 'K1 · test running, duration unknown',
    description: `${FIXTURE}. Without the planned duration the title row says when the test started, and the bar moves.`,
    build: set((locale, now) => [running(locale, now, false)]),
  },
  {
    id: 'k1-building',
    name: 'K1 · test building',
    description: `${FIXTURE}. No numbers yet: a moving bar and one sentence.`,
    build: set((locale, now) => {
      const w = words(locale);
      return [
        {
          key: `run:${HANDLE}`,
          role: 'info',
          title: safe(w('k1.building.title'), LIMIT.title),
          meta: { ...run(now - MINUTE), atLabel: 'start' },
          body: [progress(undefined, w('k1.building.right')), text(w('k1.building.line'))],
          buttons: [stop(locale, w), hide(w)],
        },
      ];
    }),
  },
  {
    id: 'k1-stale',
    name: 'K1 · no fresh reading',
    description: `${FIXTURE}. The reading is 40 s old: a warning, the time of the reading in the title row.`,
    build: set((locale, now) => {
      const w = words(locale);
      return [
        {
          key: `run:${HANDLE}`,
          role: 'warning',
          title: safe(w('k1.title'), LIMIT.title),
          meta: { ...run(now - 40 * SECOND), atLabel: 'reading' },
          body: [
            progress(0.67, w('k1.progress')),
            stats(w, 690, 910, 0.6),
            text(w('k1.stale.line')),
          ],
          buttons: [stop(locale, w), hide(w)],
        },
      ];
    }),
  },
  {
    id: 'k1-stopping',
    name: 'K1 · stopping',
    description: `${FIXTURE}. After the consent, before the server says it stopped: no stop button.`,
    build: set((locale, now) => {
      const w = words(locale);
      return [
        {
          key: `run:${HANDLE}`,
          role: 'neutral',
          title: safe(w('k1.stopping.title'), LIMIT.title),
          meta: { ...withoutAt(run(now)), count: safe(w('k1.stopping.count'), LIMIT.part) },
          body: [progress(0.67, w('k1.progress')), text(w('k1.stopping.line'))],
          buttons: [hide(w)],
        },
      ];
    }),
  },
  {
    id: 'k1-lost',
    name: 'K1 · unknown state',
    description: `${FIXTURE}. The plugin lost the reading: a question for Claude instead of numbers.`,
    build: set((locale, now) => {
      const w = words(locale);
      return [
        {
          key: `run:${HANDLE}`,
          role: 'neutral',
          title: safe(w('k1.lost.title'), LIMIT.title),
          meta: { ...run(now - 3 * MINUTE), atLabel: 'reading' },
          body: [text(w('k1.lost.line'))],
          buttons: [askClaude(w), hide(w)],
        },
      ];
    }),
  },
  {
    id: 'k2-unmet',
    name: 'K2 · SLA not met',
    description: `${FIXTURE} (thresholds with their values). The result as a badge, the thresholds as a table, five buttons of which what does not fit goes behind "More…", the queue counter in the footer.`,
    kind: 'end',
    build: set((locale, now) => [finished(locale, now, true), fields(locale, 3), flows(locale)]),
  },
  {
    id: 'k2-met',
    name: 'K2 · SLA met',
    description: `${FIXTURE}. The result as a badge, the numbers in a grid.`,
    kind: 'end',
    build: set((locale, now) => [finished(locale, now, false), fields(locale, 3), flows(locale)]),
  },
  {
    id: 'k2-verifying',
    name: 'K2 · checking the verdict',
    description: `${FIXTURE}. The test ended, the report is being read: the last reading and the try.`,
    kind: 'end',
    build: set((locale, now) => {
      const w = words(locale);
      return [
        {
          key: `end:${HANDLE}`,
          role: 'neutral',
          title: safe(w('k2.title'), LIMIT.title),
          meta: run(now),
          body: [
            status('', 'neutral', { note: w('k2.verifying'), aside: w('k2.verifying.aside') }),
            stats(w, 690, 910, 0.6),
          ],
          buttons: [
            button(
              'report',
              w('act.report'),
              { kind: 'pane', tab: 'results' },
              { tone: 'primary', rank: 'primary' },
            ),
            closing(w),
          ],
        },
      ];
    }),
  },
  {
    id: 'k2-failed',
    name: 'K2 · test failed',
    description: `${FIXTURE}. The reason is one line with "more" on its right.`,
    kind: 'end',
    build: set((locale, now) => {
      const w = words(locale);
      return [
        {
          key: `end:${HANDLE}`,
          role: 'failure',
          title: safe(w('k2.failed.title'), LIMIT.title),
          meta: run(now - MINUTE),
          body: [details(w('k2.failed.reason'), w('k2.failed.full'))],
          buttons: [askClaude(w), closing(w)],
        },
      ];
    }),
  },
  {
    id: 'k2-stopped',
    name: 'K2 · test stopped',
    description: `${FIXTURE}. How far the test got, and the last reading.`,
    kind: 'end',
    build: set((locale, now) => {
      const w = words(locale);
      return [
        {
          key: `end:${HANDLE}`,
          role: 'neutral',
          title: safe(w('k2.stopped.title'), LIMIT.title),
          meta: run(now),
          body: [progress(0.42, w('k2.stopped.right')), stats(w, 640, 880, 0.4)],
          buttons: [
            button(
              'report',
              w('act.report'),
              { kind: 'pane', tab: 'results' },
              { tone: 'primary', rank: 'primary' },
            ),
            closing(w),
          ],
        },
      ];
    }),
  },
  {
    id: 'k2-unrated',
    name: 'K2 · SLA not rated',
    description: `${FIXTURE}. The report could not be read after four tries: a warning badge and the last reading.`,
    kind: 'end',
    build: set((locale, now) => {
      const w = words(locale);
      return [
        {
          key: `end:${HANDLE}`,
          role: 'warning',
          title: safe(w('k2.title'), LIMIT.title),
          meta: run(now - 6 * MINUTE),
          body: [
            status(w('k2.unrated'), 'warning', { note: w('k2.unrated.note') }),
            stats(w, 690, 910, 0.6),
          ],
          buttons: [
            button(
              'report',
              w('act.report'),
              { kind: 'pane', tab: 'results' },
              { tone: 'primary', rank: 'primary' },
            ),
            askClaude(w, 'ask', false),
            closing(w),
          ],
        },
      ];
    }),
  },
  {
    id: 'k3-operation',
    name: 'K3 · operation failed',
    description: `${FIXTURE}. The id of the operation is cut in the middle, on the right of the context row; the reason is one line with "more".`,
    build: set((locale, now) => [operationFailed(locale, now)]),
  },
  {
    id: 'k4-running',
    name: 'K4 · self-check running',
    description: `${FIXTURE}. A sentence on the left, the scenarios done on the right.`,
    kind: 'check',
    build: set((locale, now) => [selfCheck(locale, now, 'running')]),
  },
  {
    id: 'k4-repair',
    name: 'K4 · self-check repairing',
    description: `${FIXTURE}. The round of the repair as a badge, the failed step as a table row, the reason as one line.`,
    kind: 'check',
    build: set((locale, now) => [selfCheck(locale, now, 'repair')]),
  },
  {
    id: 'k4-failed',
    name: 'K4 · self-check failed',
    description: `${FIXTURE}. After the last round: the step that still fails.`,
    kind: 'check',
    build: set((locale, now) => [selfCheck(locale, now, 'failed')]),
  },
  {
    id: 'k4-passed',
    name: 'K4 · self-check passed',
    description: `${FIXTURE}. A sentence and the scenarios that passed.`,
    kind: 'check',
    build: set((locale, now) => [selfCheck(locale, now, 'passed')]),
  },
  {
    id: 'k5-fields',
    name: 'K5 · profile fields',
    description: `${FIXTURE}. Three names in columns, the count on the right of the title.`,
    kind: 'profile',
    build: set((locale) => [fields(locale, 3)]),
  },
  {
    id: 'k5-many',
    name: 'K5 · twenty profile fields',
    description: `${FIXTURE}. What does not fit in two rows of names is counted: "and 15 more".`,
    kind: 'profile',
    build: set((locale) => [fields(locale, 20)]),
  },
  {
    id: 'k5-k8-queue',
    name: 'K5–K8 · the facts of a project, in one queue',
    description: `${FIXTURE}. Profile fields, flows, an environment and test data: ‹ 1/4 › walks them.`,
    kind: 'docs',
    build: set((locale, now) => [
      fields(locale, 3),
      flows(locale),
      neverChecked(locale, now),
      noData(locale),
    ]),
  },
  {
    id: 'k7-down',
    name: 'K7 · environment does not answer',
    description: `${FIXTURE}. The time of the check on the right of the title row.`,
    build: set((locale, now) => [notAnswering(locale, now)]),
  },
  {
    id: 'k9-methods',
    name: 'K9 · the way to build flows',
    description: `${FIXTURE} (the descriptions of the methods). A list with a short description of each; a method that is off says why in a line. Narrow: the names only.`,
    build: set((locale) => [methods(locale)]),
  },
  {
    id: 'k9-journeys',
    name: 'K9 · choose journeys',
    description: `${FIXTURE}. Rows with a check box, the type and the steps at the right edge; the count of the choice on the left, the pages on the right.`,
    build: set((locale) => [journeys(locale)]),
  },
  {
    id: 'k10-runs',
    name: 'K10 · choose two runs',
    description: `${FIXTURE} (the verdict of an older run). The main button is off until two are chosen, and the reason stands right in the footer.`,
    build: set((locale, now) => [runs(locale, now)]),
  },
  {
    id: 'k10-empty',
    name: 'K10 · only one run',
    description: `${FIXTURE}. Nothing to compare with: one sentence and a close button.`,
    build: set((locale) => {
      const w = words(locale);
      return [
        {
          key: 'compare:runs',
          role: 'info',
          title: safe(w('k10.title'), LIMIT.title),
          body: [text(w('k10.empty'))],
          buttons: [closing(w)],
        },
      ];
    }),
  },
];
