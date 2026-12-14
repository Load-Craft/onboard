// The transitional mode of a module tool that asks. The consent card of the module blocks
// (`kit/consent.ts`, docs/consent-card.md) is being redesigned; until it is, a tool that asks moves onto
// the module structure (`tools/<module>/<object>.ts`, the catalog's name, module and log templates)
// WITHOUT the card, and its consent stays exactly as it is today: its own `confirm_*` arguments, the
// the question for the user (`ask.ts`), the dialog of the mod.
//
// What makes the mode safe to leave in the code:
// - one door: a tool is written in the mode only when its name is in `TRANSITIONAL_CONSENT`, one line
//   of reason each; any other name is refused when the tool is registered (the module loads with the
//   error), so the fail-closed guard of `moduleTool` is not touched: a tool that asks and has no card
//   stays a scaffold there;
// - a tool that asks nothing (level 1, no level by argument, no escalation) never needs the mode and
//   is refused: it is written with `moduleTool`;
// - the tool keeps today's surface: its own strict input (no `format` is added), title, description
//   and annotations are written in its file as they were; the human-interaction mark of `_meta` comes
//   from the catalog by the rule module tools use (`toolMetaOf`), so the client asks a person before
//   the same tools whichever way they are written;
// - the list only shrinks: a tool leaves it when it is written on the card, in the same commit. A new
//   name is never added (test/tools/kit/transitionalConsent.test.ts pins the count).

import type { ToolMeta, ModuleTool } from '../moduleTool.js';
import { asksNothing, toolMetaOf } from '../moduleTool.js';
import { defineTool, type ToolSpec } from '../../registry.js';
import type * as z from 'zod';

const REASON = 'card redesign, owner 30.11';

/** The tools allowed in the mode, each with the reason it is there. */
export const TRANSITIONAL_CONSENT: Readonly<Record<string, string>> = {
  data_create_accounts: REASON,
  data_create_dataset: REASON,
  data_suggest_actions: REASON,
  flows_describe_journeys: REASON,
  flows_generate_from_endpoints: REASON,
  flows_generate_from_har: REASON,
  flows_generate_from_suggestions: REASON,
  flows_import_har: REASON,
  flows_migrate_docs: REASON,
  flows_record_journeys: REASON,
  flows_suggest_journeys: REASON,
  process_cancel: REASON,
  project_analyze_setup: REASON,
  project_apply_setup: REASON,
  project_check_env: REASON,
  project_connect_telemetry: REASON,
  project_create: REASON,
  project_import_docs: REASON,
  project_save_env: REASON,
  results_analyze_run: REASON,
  scenario_check_self: REASON,
  scenario_generate: REASON,
  scenario_suggest_split: REASON,
};

/** What the tool's file writes by hand: all of today's definition but the name (the catalog gives it). */
export type TransitionalSpec<I extends z.ZodType, D> = Omit<ToolSpec<I, D>, 'name'>;

/**
 * A tool that asks, written on the module structure with its consent as it is today. The catalog entry
 * gives the name, the module and the log templates; the rest of the definition is the tool's own.
 */
export function transitionalModuleTool<I extends z.ZodType, D>(
  meta: ToolMeta,
  spec: TransitionalSpec<I, D>,
): ModuleTool {
  if (!Object.hasOwn(TRANSITIONAL_CONSENT, meta.name)) {
    throw new Error(
      `${meta.name} is not on the allow-list of the transitional consent mode (kit/transitionalConsent.ts)`,
    );
  }
  if (asksNothing(meta)) {
    throw new Error(
      `${meta.name} asks nothing: write it with moduleTool, not the transitional mode`,
    );
  }
  const extra = toolMetaOf(meta);
  return {
    ...defineTool({
      ...spec,
      name: meta.name,
      ...(extra === undefined ? {} : { meta: { ...spec.meta, ...extra } }),
    }),
    module: meta.module,
    catalog: meta,
    implemented: true,
    onCard: false,
    transitional: true,
  };
}
