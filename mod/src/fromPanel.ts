// `from_panel` marks a call as the panel's own. Only the mod sets it, through `$.mcp.call`, which the
// `tool.call` hooks never see; a call of the model that carries it is refused by those hooks.

/** What the model reads when it set `from_panel` itself. */
export const FROM_PANEL_DENIAL =
  'from_panel is set only by the LoadCraft panel; call again without it.';

/**
 * The `.catch` of the hook that refuses `from_panel` from the model: a guard that fails is otherwise
 * skipped and the call runs. Failed before the call, it refuses (fail-closed; an engine that does not say
 * `called` counts as before); failed after the call already ran (`next.called`), it passes the result on,
 * since a refusal would undo nothing.
 */
export async function fromPanelGuardFailed<E>(
  _: unknown,
  e: E,
  next: ((e: E) => Promise<unknown>) & { readonly called?: boolean },
): Promise<unknown> {
  return next.called === true ? next(e) : { deny: FROM_PANEL_DENIAL };
}
