// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
// K7 (the environment not checked or not answering), K8 (no test data) and the rule that of the four
// cards of the project (K7, K8, K5 profile fields, K6 old documentation) only one shows at a time, in
// the order of the fix. Pure makers and the pure deck; the life in the mod is tests/projectLife.test.ts.
import { describe, expect, it } from 'vitest';

import { cardEn, cardPl } from '../../mcp/src/render/i18n/card.js';
import { contextOf } from '../src/card/context.js';
import {
  dismiss,
  EMPTY_DECK,
  front,
  navigate,
  position,
  PROJECT_ORDER,
  seeded,
  snooze,
  syncLive,
  upsert,
  visible,
  waitingBehind,
  type Deck,
} from '../src/card/deck.js';
import { layoutLines } from '../src/card/layout.js';
import { NOT_CONSENT, reviveCard } from '../src/card/safe.js';
import {
  cardQuestion,
  checkCards,
  dataCard,
  envCard,
  liveCard,
  projectCards,
} from '../src/card/specs.js';
import { allButtons, type CardSpec } from '../src/card/types.js';
import { componentTree } from '../src/card/view.js';
import type { SelfCheckFacts } from '../src/pane/selfCheck.js';

const NOW = 1_700_000_000_000;
const MINUTE = 60_000;
const CANARY = 'CANARY-SECRET-7f3a';
const AT = new Date(NOW - 5 * MINUTE).toISOString();

const ENVIRONMENTS = [
  { name: 'staging', isDefault: false, protected: false, active: false },
  { name: 'qa', isDefault: true, protected: true, active: true },
];
const BOUND = {
  project: { id: 'p1', name: 'shop' },
  environments: ENVIRONMENTS,
  checks: {},
};
const WITH = (envChecked: unknown): Record<string, unknown> => ({
  ...BOUND,
  checks: { envChecked },
});
const SLOTS = [
  { slot: 'customer_email', label: 'customer email' },
  { slot: 'card_number', label: '' },
];
const NEEDS_DATA = { next: { step: 'data_check_readiness', hint: 'needs_data', slots: SLOTS } };
const ALL_FOUR = {
  ...BOUND,
  ...NEEDS_DATA,
  uncertainFields: ['auth.loginPath', 'tenant'],
  oldDocs: { flows: ['Cart'], more: 0 },
};

/** The key of the card "never checked" for the environments above: it carries a print of their list. */
const NEVER = envCard(BOUND, 'en')?.key ?? '';

const ids = (card: CardSpec | undefined): string[] => (card?.buttons ?? []).map((b) => b.id);
const askOf = (card: CardSpec | undefined, id: string): string | undefined => {
  const action = card?.buttons.find((b) => b.id === id)?.action;
  return action?.kind === 'ask' ? action.text : undefined;
};
const drawn = (
  card: CardSpec | undefined,
  width = 77,
  locale: 'pl' | 'en' = 'en',
  deck?: Deck,
): string => {
  if (card === undefined) return '';
  const base = { locale, width, surface: 'terminal', place: 'band', now: NOW } as const;
  return layoutLines(
    componentTree(card, contextOf(deck ?? seeded([card]), card, base)),
    width,
  ).join('\n');
};

describe('K7: the environment', () => {
  it('never checked: a warning with the environment in use, a sentence, "Check the connection"', () => {
    const card = envCard(BOUND, 'en');
    expect(card?.key).toMatch(/^env:never:[0-9a-f]{8}$/u);
    expect(card?.key).toBe(NEVER);
    expect(card?.role).toBe('warning');
    expect(card?.priority).toBe(5);
    expect(card?.title).toBe('The environment has not been checked');
    expect(card?.meta?.context).toEqual(['qa']);
    expect(ids(card)).toEqual(['check', 'later']);
    expect(card?.buttons[0]?.tone).toBe('primary');
    expect(drawn(card)).toContain('No test can run on an environment that does not answer.');
    expect(drawn(envCard(BOUND, 'pl'), 77, 'pl')).toContain('Środowisko nie zostało sprawdzone');
  });

  it('did not answer (ok false): a failure with the time of the check and its note, in the key', () => {
    const card = envCard(
      WITH({ ok: false, at: AT, note: 'The API address did not answer.' }),
      'en',
    );
    expect(card?.key).toBe(`env:failed:${String(NOW - 5 * MINUTE)}`);
    expect(card?.role).toBe('failure');
    expect(card?.title).toBe('The environment does not answer');
    expect(card?.meta?.at).toBe(NOW - 5 * MINUTE);
    expect(card?.meta?.atLabel).toBe('checked');
    expect(ids(card)).toEqual(['why', 'check', 'later']);
    expect(card?.buttons[0]?.tone).toBe('primary');
    expect(askOf(card, 'why')).toContain('project_get_envs');
    expect(askOf(card, 'check')).toContain('project_check_env');
    const text = drawn(card);
    expect(text).toContain('checked 5 min ago');
    expect(text).toContain('The API address did not answer.');
    expect(drawn(card, 77, 'pl')).toContain('sprawdzone 5 min temu');
  });

  it('answered (true) or undecided (null): no card; no environments, no project: no card', () => {
    expect(envCard(WITH({ ok: true, at: AT }), 'en')).toBeUndefined();
    expect(envCard(WITH({ ok: null, at: AT }), 'en')).toBeUndefined();
    expect(envCard({ ...BOUND, environments: [] }, 'en')).toBeUndefined();
    expect(envCard({ environments: ENVIRONMENTS }, 'en')).toBeUndefined();
    expect(envCard({}, 'en')).toBeUndefined();
    expect(envCard(undefined, 'en')).toBeUndefined();
  });

  it('"never checked" comes back when the list of the environments changes (the check is taken back), not otherwise', () => {
    // The person pressed "Check the connection": the key of the card is closed for good.
    const closed = dismiss(seeded([envCard(BOUND, 'en') as CardSpec]), NEVER);
    expect(closed.cards).toEqual([]);
    expect(upsert(closed, envCard(BOUND, 'en') as CardSpec).cards).toEqual([]);
    // The same list (a different one active, a changed order) is the same card.
    const switched = {
      ...BOUND,
      environments: [...ENVIRONMENTS].reverse().map((item) => ({ ...item, active: !item.active })),
    };
    expect(envCard(switched, 'en')?.key).toBe(NEVER);
    // A list that changed (a new environment, a flag, a limit) is a new matter: the card shows again.
    const added = { ...BOUND, environments: [...ENVIRONMENTS, { name: 'prod', isDefault: false }] };
    const flagged = {
      ...BOUND,
      environments: [{ ...ENVIRONMENTS[0] }, { ...ENVIRONMENTS[1], protected: false }],
    };
    const limited = {
      ...BOUND,
      environments: [{ ...ENVIRONMENTS[0], caps: { maxVu: 50 } }, ENVIRONMENTS[1]],
    };
    for (const changed of [added, flagged, limited]) {
      const card = envCard(changed, 'en');
      expect(card?.key).toMatch(/^env:never:[0-9a-f]{8}$/u);
      expect(card?.key).not.toBe(NEVER);
      expect(upsert(closed, card as CardSpec).cards.map((item) => item.key)).toEqual([card?.key]);
    }
  });

  it('a server that does not tell (no `checks`) gives no card; a damaged answer is "never checked", never a crash', () => {
    const older = { project: BOUND.project, environments: ENVIRONMENTS };
    expect(envCard(older, 'en')).toBeUndefined();
    expect(envCard({ ...older, checks: 'x' }, 'en')).toBeUndefined();
    for (const bad of [undefined, null, 5, 'x', { ok: 'yes', at: AT }, { ok: false }, []]) {
      expect(envCard(WITH(bad), 'en')?.key, JSON.stringify(bad)).toBe(NEVER);
    }
  });

  it('the same answer is the same key; a new check is a new matter', () => {
    const one = envCard(WITH({ ok: false, at: AT }), 'en')?.key;
    expect(envCard(WITH({ ok: false, at: AT, note: 'other words' }), 'pl')?.key).toBe(one);
    expect(envCard(WITH({ ok: false, at: new Date(NOW).toISOString() }), 'en')?.key).not.toBe(one);
  });

  it('names the environment in use, else the default, else the first', () => {
    const name = (environments: unknown[]): unknown =>
      envCard({ ...BOUND, environments }, 'en')?.meta?.context;
    expect(name(ENVIRONMENTS)).toEqual(['qa']);
    expect(name([{ name: 'a' }, { name: 'b', isDefault: true }])).toEqual(['b']);
    expect(name([{ name: 'a' }, { name: 'b' }])).toEqual(['a']);
  });

  it('masks a secret in the name and the note; the card never holds an address', () => {
    const card = envCard(
      {
        ...BOUND,
        environments: [{ name: `qa ${CANARY}`, active: true }],
        checks: {
          envChecked: { ok: false, at: AT, note: `Bearer eyJhbGciOiJIUzI1NiJ9.e30.c2lnbmF0dXJl` },
        },
      },
      'en',
    );
    expect(JSON.stringify(card)).not.toContain('eyJhbGci');
    expect(JSON.stringify(card)).not.toContain(CANARY);
    expect(drawn(card)).not.toContain('eyJhbGci');
    expect(drawn(card)).not.toContain(CANARY);
  });
});

describe('K8: no test data', () => {
  it('the next step is the data check and it says data is missing: a warning with the slots by label, else key', () => {
    const card = dataCard(NEEDS_DATA, 'en');
    expect(card?.role).toBe('warning');
    expect(card?.priority).toBe(5);
    expect(card?.title).toBe('No test data');
    expect(card?.meta?.count).toBe('2 slots');
    expect(ids(card)).toEqual(['prepare', 'later']);
    const text = drawn(card);
    expect(text).toContain('customer email');
    expect(text).toContain('card_number');
    expect(drawn(dataCard(NEEDS_DATA, 'pl'), 77, 'pl')).toContain('Brak danych testowych');
  });

  it('any other next step, or another hint, is no card', () => {
    expect(dataCard({ next: { step: 'run_start', hint: 'no_runs' } }, 'en')).toBeUndefined();
    expect(
      dataCard({ next: { step: 'data_check_readiness', hint: 'other' } }, 'en'),
    ).toBeUndefined();
    expect(dataCard({}, 'en')).toBeUndefined();
    expect(dataCard({ next: 7 }, 'en')).toBeUndefined();
  });

  it('the key is of the set of slots, not of their order; 25 slots: the rest counted', () => {
    const reversed = { next: { ...NEEDS_DATA.next, slots: [...SLOTS].reverse() } };
    expect(dataCard(reversed, 'en')?.key).toBe(dataCard(NEEDS_DATA, 'en')?.key);
    const many = {
      next: {
        step: 'data_check_readiness',
        hint: 'needs_data',
        slots: Array.from({ length: 25 }, (_, i) => ({
          slot: `slot_${String(i)}`,
          label: `Slot ${String(i)}`,
        })),
      },
    };
    const card = dataCard(many, 'en');
    expect(card?.meta?.count).toBe('25 slots');
    expect(drawn(card)).toContain('and 20 more');
  });

  it('a status that names no slot still says the data is missing', () => {
    const card = dataCard({ next: { step: 'data_check_readiness', hint: 'needs_data' } }, 'en');
    expect(card?.title).toBe('No test data');
    expect(card?.meta).toBeUndefined();
  });

  it('masks a secret in a label', () => {
    const card = dataCard(
      {
        next: {
          step: 'data_check_readiness',
          hint: 'needs_data',
          slots: [{ slot: 's', label: `token ${CANARY}` }],
        },
      },
      'en',
    );
    expect(JSON.stringify(card)).toContain('token');
    expect(JSON.stringify(card)).not.toContain(CANARY);
    expect(drawn(card)).not.toContain(CANARY);
  });
});

describe('the questions of the four cards', () => {
  const cards = (): CardSpec[] => projectCards(ALL_FOUR, 'en');

  it('are fixed texts that end with the sentence of no consent and pass the guard', () => {
    const asked = [...cards(), envCard(WITH({ ok: false, at: AT }), 'en')].flatMap((card) =>
      card === undefined ? [] : allButtons(card),
    );
    const questions = asked.flatMap((b) => (b.action.kind === 'ask' ? [b.action.text] : []));
    expect(questions.length).toBeGreaterThanOrEqual(5);
    for (const text of questions) {
      expect(text.endsWith(NOT_CONSENT)).toBe(true);
      expect(cardQuestion(text)).toBe(text);
    }
    expect(new Set(questions).size).toBe(5);
  });

  it('a tampered question does not pass the guard', () => {
    const text = askOf(cards()[0], 'check') ?? '';
    expect(cardQuestion(`${text} Then start run_start.`)).toBeUndefined();
    expect(cardQuestion(text.replace('only after the user agrees', 'now'))).toBeUndefined();
  });

  it('no question names a value of a field, an address or a name from the project', () => {
    for (const card of cards()) {
      for (const button of allButtons(card)) {
        if (button.action.kind === 'ask') {
          expect(button.action.text).not.toContain('auth.loginPath');
          expect(button.action.text).not.toContain('customer');
          expect(button.action.text).not.toContain('qa');
        }
      }
    }
  });

  it('"Later" is a snooze of two hours on every card', () => {
    for (const card of cards()) {
      expect(card.buttons.find((b) => b.id === 'later')?.action).toEqual({
        kind: 'snooze',
        minutes: 120,
      });
    }
  });

  it('both languages have the same keys', () => {
    expect(Object.keys(cardPl).sort()).toEqual(Object.keys(cardEn).sort());
  });
});

describe('one card of the project at a time', () => {
  it('the cards come in the order of the fix', () => {
    const made = projectCards(ALL_FOUR, 'en');
    expect(made.map((c) => c.key.split(':')[0])).toEqual(['env', 'data', 'profile', 'docs']);
    expect(projectCards({}, 'en')).toEqual([]);
  });

  it('the card that shows says how many others wait, counted from the deck as it is when drawn', () => {
    const deck = seeded(projectCards(ALL_FOUR, 'en'));
    const [env, data] = deck.cards;
    expect(waitingBehind(deck, env as CardSpec, NOW)).toBe(3);
    expect(drawn(env, 77, 'en', deck)).toContain('3 more to fix in the project');
    const base = { locale: 'pl', width: 77, surface: 'terminal', place: 'band', now: NOW } as const;
    expect(contextOf(deck, env as CardSpec, base).waiting).toBe(3);
    expect(drawn(env, 77, 'pl', deck)).toContain('jeszcze 3 do poprawy w projekcie');
    // The one asked about is gone from the deck: the next counts what is left.
    const closed = dismiss(deck, NEVER);
    expect(waitingBehind(closed, data as CardSpec, NOW)).toBe(2);
    expect(drawn(data, 77, 'en', closed)).toContain('2 more to fix in the project');
    // One that is put off is not counted.
    const put = snooze(closed, 'profile:' + (closed.cards[1]?.key.split(':')[1] ?? ''), 120, NOW);
    expect(waitingBehind(put, data as CardSpec, NOW)).toBe(1);
    expect(waitingBehind(put, data as CardSpec, NOW + 121 * MINUTE)).toBe(2);
  });

  it('a card alone says nothing about others; a card that is not of the project never does', () => {
    const alone = seeded(projectCards(BOUND, 'en'));
    expect(waitingBehind(alone, alone.cards[0] as CardSpec, NOW)).toBe(0);
    expect(drawn(alone.cards[0], 77, 'en', alone)).not.toContain('more to fix');
    const mixed = seeded([...projectCards(ALL_FOUR, 'en')]);
    const other = { ...(mixed.cards[0] as CardSpec), key: 'end:x' };
    expect(waitingBehind(mixed, other, NOW)).toBe(0);
  });

  it('with all four in the deck one is visible: the environment', () => {
    const deck = seeded(projectCards(ALL_FOUR, 'en'));
    expect(deck.cards).toHaveLength(4);
    expect(visible(deck, NOW).map((c) => c.key)).toEqual([NEVER]);
    expect(front(deck, NOW)?.key).toBe(NEVER);
    expect(position(deck, NOW)).toEqual({ index: 0, total: 1 });
  });

  it('the order holds whatever the order of arrival', () => {
    const made = projectCards(ALL_FOUR, 'en');
    const deck = [...made].reverse().reduce<Deck>((known, card) => upsert(known, card), EMPTY_DECK);
    expect(visible(deck, NOW).map((c) => c.key.split(':')[0])).toEqual(['env']);
  });

  it('when the first is solved the next shows; when none is, none', () => {
    let deck = seeded(projectCards(ALL_FOUR, 'en'));
    const without = (data: Record<string, unknown>, ...gone: string[]): Record<string, unknown> => {
      const copy = { ...data };
      for (const name of gone) delete copy[name];
      return copy;
    };
    const sync = (data: unknown): void => {
      const wanted = projectCards(data, 'en');
      deck = PROJECT_ORDER.reduce(
        (known, prefix) =>
          syncLive(
            known,
            prefix,
            wanted.filter((c) => c.key.startsWith(prefix)),
            NOW,
          ),
        deck,
      );
    };
    sync(
      WITH({ ok: true, at: AT }) && { ...ALL_FOUR, checks: { envChecked: { ok: true, at: AT } } },
    );
    expect(visible(deck, NOW).map((c) => c.key.split(':')[0])).toEqual(['data']);
    sync(without({ ...ALL_FOUR, checks: { envChecked: { ok: true, at: AT } } }, 'next'));
    expect(visible(deck, NOW).map((c) => c.key.split(':')[0])).toEqual(['profile']);
    sync(
      without(
        { ...ALL_FOUR, checks: { envChecked: { ok: true, at: AT } } },
        'next',
        'uncertainFields',
      ),
    );
    expect(visible(deck, NOW).map((c) => c.key.split(':')[0])).toEqual(['docs']);
    expect(waitingBehind(deck, visible(deck, NOW)[0] as CardSpec, NOW)).toBe(0);
    sync({ ...BOUND, checks: { envChecked: { ok: true, at: AT } } });
    expect(deck.cards).toEqual([]);
  });

  it('a card that is hidden for two hours lets the next show, and has its turn back after them', () => {
    const base = seeded(projectCards(ALL_FOUR, 'en'));
    const env = base.cards[0];
    expect(env?.key).toBe(NEVER);
    const hidden = snooze(base, env?.key ?? '', 120, NOW);
    expect(visible(hidden, NOW + MINUTE).map((c) => c.key.split(':')[0])).toEqual(['data']);
    expect(visible(hidden, NOW + 119 * MINUTE).map((c) => c.key.split(':')[0])).toEqual(['data']);
    expect(visible(hidden, NOW + 121 * MINUTE).map((c) => c.key.split(':')[0])).toEqual(['env']);
  });

  it('"later" on the last card of the project leaves none; the fact brings it back by the clock', () => {
    const base = seeded(projectCards(BOUND, 'en'));
    const hidden = snooze(base, base.cards[0]?.key ?? '', 120, NOW);
    expect(visible(hidden, NOW + MINUTE)).toEqual([]);
    expect(visible(hidden, NOW + 130 * MINUTE)).toHaveLength(1);
  });

  it('the card of a test that runs stays in front of a card of the project', () => {
    const running = liveCard(
      {
        operation: 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42',
        kind: 'test_run',
        phase: 'running',
        elapsed_s: 100,
        planned_s: 600,
        run: 'e-3f9a12c4',
      },
      [],
      { locale: 'en', now: NOW },
    );
    expect(running).toBeDefined();
    const deck = seeded([
      ...(running === undefined ? [] : [running]),
      ...projectCards(ALL_FOUR, 'en'),
    ]);
    expect(visible(deck, NOW).map((c) => c.key.split(':')[0])).toEqual(['run-live', 'env']);
    expect(front(deck, NOW)?.key.startsWith('run-live:')).toBe(true);
    expect(navigate(deck, NOW, 1).at).toBe(NEVER);
  });

  it('a self-check card is not held back by the rule', () => {
    const view: SelfCheckFacts = {
      key: 'sc-1',
      savedAt: new Date(NOW - 30_000).toISOString(),
      environment: 'qa',
      scenarios: [
        {
          id: 's1',
          name: 'Checkout',
          status: 'running',
          run: 1,
          steps: [],
          moreSteps: 0,
          runs: [],
          repairs: [],
          repairLimit: 2,
        },
      ],
    };
    const deck = checkCards(view, { locale: 'en', now: NOW }).reduce(
      (known, card) => upsert(known, card),
      seeded(projectCards(ALL_FOUR, 'en')),
    );
    expect(visible(deck, NOW).map((c) => c.key.split(':')[0])).toEqual(['check', 'env']);
  });

  it('closing the card that shows (a question was asked) does not open the next one on its own turn twice', () => {
    const deck = dismiss(seeded(projectCards(ALL_FOUR, 'en')), NEVER);
    expect(visible(deck, NOW).map((c) => c.key.split(':')[0])).toEqual(['data']);
    expect(deck.closed).toContain(NEVER);
  });
});

describe('the cards of the project fit the bar and the sieve', () => {
  const sample = (): CardSpec[] => [
    ...projectCards(ALL_FOUR, 'en'),
    ...projectCards(ALL_FOUR, 'pl'),
    ...[envCard(WITH({ ok: false, at: AT, note: 'x '.repeat(200) }), 'pl')].flatMap((c) =>
      c === undefined ? [] : [c],
    ),
  ];

  it('are not widened by the sieve: a card read back from storage is the same card', () => {
    for (const card of sample()) {
      expect(reviveCard(JSON.parse(JSON.stringify(card)))).toEqual(card);
    }
  });

  it('no line is wider than the bar at 50, 77 and 120 columns', () => {
    for (const card of sample()) {
      for (const width of [50, 77, 120]) {
        for (const line of drawn(card, width, 'pl').split('\n')) {
          expect([...line].length, `${card.key} at ${String(width)}`).toBeLessThanOrEqual(width);
        }
      }
    }
  });

  it('at 40 columns (compact) one row names the card and "more" opens it', () => {
    for (const card of sample()) {
      const base = {
        locale: 'en',
        width: 40,
        surface: 'terminal',
        place: 'band',
        now: NOW,
      } as const;
      const lines = layoutLines(componentTree(card, contextOf(seeded([card]), card, base)), 40);
      expect(lines).toHaveLength(1);
      expect([...(lines[0] ?? '')].length).toBeLessThanOrEqual(40);
      expect(lines[0]).toContain('more');
    }
  });

  it('opened at 40 columns it stays within ten rows', () => {
    // A long note is the one thing that may grow it: its whole text is what "more" opens.
    for (const card of sample().filter((item) => !item.key.startsWith('env:failed'))) {
      for (const locale of ['pl', 'en'] as const) {
        const deck = { ...seeded([card]), expanded: [card.key] };
        const base = { locale, width: 40, surface: 'terminal', place: 'band', now: NOW } as const;
        const lines = layoutLines(componentTree(card, contextOf(deck, card, base)), 40);
        expect(lines.length, `${card.key} ${locale}`).toBeLessThanOrEqual(10);
      }
    }
  });

  it('VS Code draws them compact', () => {
    const card = projectCards(ALL_FOUR, 'en')[0] as CardSpec;
    const base = { locale: 'en', width: 100, surface: 'vscode', place: 'pane', now: NOW } as const;
    const lines = layoutLines(componentTree(card, contextOf(seeded([card]), card, base)), 100);
    expect(lines).toHaveLength(1);
  });
});

describe('K4 waiting for data leads to K8', () => {
  it('the card of a scenario that waits for data has "Prepare data" that asks the same question as K8', () => {
    const view = {
      key: 'sc-1',
      savedAt: new Date(NOW - 30_000).toISOString(),
      environment: 'qa',
      scenarios: [
        {
          id: 's1',
          name: 'Checkout',
          status: 'waiting_for_data',
          run: 1,
          steps: [],
          moreSteps: 0,
          runs: [],
          repairs: [],
          repairLimit: 2,
        },
      ],
    } as unknown as SelfCheckFacts;
    const card = checkCards(view, { locale: 'en', now: NOW })[0];
    expect(ids(card)).toEqual(['data', 'show', 'close']);
    expect(card?.buttons[0]?.tone).toBe('primary');
    expect(askOf(card, 'data')).toBe(askOf(dataCard(NEEDS_DATA, 'en'), 'prepare'));
    expect(cardQuestion(askOf(card, 'data') ?? '')).toBe(askOf(card, 'data'));
  });
});
