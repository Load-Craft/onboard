/**
 * The functions the gallery registers by name, which the buttons of its data sets call with plain
 * params: a slow call (the button shows "in progress"), a failing one (a toast says why), one that
 * answers a changed card with the same key (the card is updated in place), and two small ones.
 * They need nothing but a `sleep` (the clock of the host), so they run the same in a test.
 */

import type { Custom, Outcome } from '../../src/card/actions.js';
import { LIMIT, safe } from '../../src/card/safe.js';
import { componentTexts } from './texts.js';
import type { CardSpec, Params } from '../../src/card/types.js';

type Locale = 'pl' | 'en';

const localeOf = (params: Params): Locale => (params['locale'] === 'en' ? 'en' : 'pl');

const numberOf = (params: Params, name: string, fallback: number): number => {
  const value = params[name];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
};

/** The card "preparing the run", at `step` 1 to 3; the same key at every step, so each answer updates it. */
export function advanceCard(locale: Locale, step: number, now: number): CardSpec {
  const t = componentTexts(locale);
  const last = step >= 3;
  return {
    key: 'run:prepare',
    role: last ? 'success' : 'info',
    title: safe(last ? t('update.done') : t('update.title', { step }), LIMIT.title),
    meta: { at: now },
    body: [
      { kind: 'line', text: safe(last ? t('update.done.body') : t('update.body'), LIMIT.line) },
      ...(last
        ? []
        : [
            {
              kind: 'line' as const,
              text: safe(t('update.step', { name: t(`update.step.${String(step)}`) }), LIMIT.line),
            },
          ]),
    ],
    buttons: last
      ? [{ id: 'close', label: safe(t('act.close'), LIMIT.label), action: { kind: 'dismiss' } }]
      : [
          {
            id: 'advance',
            label: safe(t('act.advance'), LIMIT.label),
            tone: 'primary',
            action: { kind: 'custom', name: 'demo.advance', params: { step: step + 1, locale } },
          },
        ],
  };
}

/** The registered functions of the gallery; `sleep` waits for milliseconds (the clock of the host). */
export function galleryCustoms(
  sleep: (ms: number) => Promise<void>,
): Readonly<Record<string, Custom>> {
  const slow: Custom = async (params) => {
    await sleep(numberOf(params, 'ms', 1_200));
    return { toast: safe(componentTexts(localeOf(params))('demo.slow.done'), LIMIT.reason) };
  };
  const fail: Custom = async (params) => {
    await sleep(numberOf(params, 'ms', 400));
    throw new Error(componentTexts(localeOf(params))('demo.fail.reason'));
  };
  const discard: Custom = (params) =>
    Promise.resolve<Outcome>({
      toast: safe(componentTexts(localeOf(params))('demo.discard.done'), LIMIT.reason),
    });
  const echo: Custom = (params) =>
    Promise.resolve<Outcome>({
      toast: safe(
        `${componentTexts(localeOf(params))('demo.custom.done')} ${JSON.stringify(params)}`,
        LIMIT.reason,
      ),
    });
  const advance: Custom = async (params, context) => {
    await sleep(numberOf(params, 'ms', 400));
    return { card: advanceCard(localeOf(params), numberOf(params, 'step', 1), context.now) };
  };
  return {
    'demo.slow': slow,
    'demo.fail': fail,
    'demo.discard': discard,
    'demo.echo': echo,
    'demo.advance': advance,
  };
}
