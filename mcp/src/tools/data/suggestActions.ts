// `data_suggest_actions`: the data hub's suggestion for a scenario or composition, as the calls of the
// data tools that apply it, in its order. The hub may call a model (up to 3 calls), so it is asked
// only when a slot is missing, and only after the user's yes to a consent card in the dialog of the
// client: the first call returns the card and the plan without the hub; the repeat opens the dialog and
// only a yes there asks the hub (docs/consent-card.md; no token passes through the model).
// It applies nothing and never creates accounts (that is `data_create_accounts`).

import * as z from 'zod/v4';

import { suggestActions } from '../../api/data.js';
import { type ToolContext } from '../../context.js';
import {
  cardViewSuggest,
  renderSuggestion,
  type SuggestCardFacts,
  type SuggestionView,
} from '../../render/views/data.js';
import type { ConsentCardData } from '../../render/consentCard.js';
import { transitionalModuleTool } from '../kit/transitionalConsent.js';
import { runOnACard, viewOfCarded } from '../kit/consent.js';
import { DATA_PREFLIGHTS, planOf, readSlots, refusalsOf } from './readPlan.js';
import { DATA_SUGGEST_ACTIONS } from './meta.generated.js';
import { generationSteps, suggestionCalls } from './suggestion.js';
import {
  environmentField,
  projectArgs,
  projectField,
  resolveTarget,
  scenarioField,
} from './target.js';

const input = z.strictObject({
  scenario: scenarioField,
  environment: environmentField,
  project: projectField,
});
type Args = z.infer<typeof input>;

type Data = SuggestionView | ConsentCardData<SuggestCardFacts>;

/** What the call reads: the target, the plan of its slots, and whether a slot is missing. */
async function read(ctx: ToolContext, args: Args) {
  const { projectId, target, environment } = await resolveTarget(ctx, args);
  const request = {
    projectId,
    target,
    ...(environment === undefined ? {} : { environment }),
    refused: refusalsOf(ctx, projectId, target.id),
  };
  const slots = await readSlots(ctx, request);
  const base = { scenario: args.scenario, ...projectArgs(args.project) };
  const asked = slots.verdicts.some((verdict) => verdict.status === 'missing');
  return { projectId, target, request, slots, base, asked };
}

export const dataSuggestActions = transitionalModuleTool<typeof input, Data>(DATA_SUGGEST_ACTIONS, {
  title: 'Suggest the test data of a scenario',
  description:
    'Suggest the test data a scenario or composition needs (data hub LLM): proposed actions and ' +
    'the tool for each. Applies nothing. Answers with the data plan and the exact calls that ' +
    'apply the suggestion, in their order (data_set_bindings, data_create_dataset); accounts are ' +
    'left to data_create_accounts or a file. When every slot is filled the hub is not asked. ' +
    'Otherwise the first call returns a consent card and asks nothing; call it again with the ' +
    'same arguments: the user is then asked in a dialog of the client, and only their yes asks the hub.',
  input,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  // names and texts of LoadCraft's answers in the data are shown masked (FIX-76)
  maskNames: true,
  run: (ctx, args) =>
    runOnACard(
      DATA_SUGGEST_ACTIONS,
      {
        readsByPost: DATA_PREFLIGHTS,
        async card(cardCtx, cardArgs) {
          const got = await read(cardCtx, cardArgs);
          if (!got.asked) {
            const { view } = planOf(got.request, got.slots, { actions: [], reply: null });
            const data: SuggestionView = { ...view, steps: [], asked: false, skipped: [] };
            return {
              unchanged: data,
              update: { checks: { data: { planned: { ok: true } } } },
            };
          }
          const { view } = planOf(got.request, got.slots, { actions: [], reply: null });
          return {
            facts: {
              target: got.target.name,
              plan: { ...view, steps: generationSteps(got.base, view) },
            },
          };
        },
        cardView: cardViewSuggest,
        async run(runCtx, runArgs) {
          const got = await read(runCtx, runArgs);
          const hub = await suggestActions(runCtx, got.projectId, got.target);
          const { view } = planOf(got.request, got.slots, {
            actions: hub.actions,
            reply: hub.reply,
          });
          const { steps, skipped } = await suggestionCalls(
            runCtx,
            {
              projectId: got.projectId,
              target: got.target,
              base: got.base,
              extra: projectArgs(runArgs.project),
            },
            got.slots,
            view,
            hub.applicable,
          );
          const data: SuggestionView = { ...view, steps, asked: true, skipped };
          return { status: 'done', data, update: { checks: { data: { planned: { ok: true } } } } };
        },
      },
      ctx,
      args,
    ),
  render: viewOfCarded<SuggestCardFacts, SuggestionView>(cardViewSuggest, renderSuggestion),
});
