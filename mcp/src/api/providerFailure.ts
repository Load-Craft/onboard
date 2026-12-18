// LoadCraft's own sentence for a failure of its LLM provider, recognised in the text of a failed job.
//
// The text of a failed job is withheld (`withheldJobText`): it may be an exception's own text. The
// one exception kept here is the table the backend names a provider failure by
// (`PROVIDER_FAILURE_MESSAGES` in `backend/domain/messages/provider_errors.py`, handed out by
// `user_failure_message`): fixed sentences, never the provider's text. A job text that is exactly
// one row is that row; anything else (a row with more text around it included) is no row.

/** The kind a row names, as the backend's `ProviderFailure` does. */
export type ProviderFailureKind =
  | 'transient'
  | 'interrupted'
  | 'read_timeout'
  | 'configuration'
  | 'quota_exhausted'
  | 'spend_limit_reached'
  | 'request_rejected'
  | 'context_overflow'
  | 'model_not_built'
  | 'output_budget_exhausted'
  | 'content_filtered'
  | 'answer_incomplete';

/**
 * Who removes the cause: `later` passes by itself (the backend's `recoverable_by_rerun`: the
 * `transient` and `interrupted` kinds, a read timeout among the first), `operator` is the LLM
 * setup of LoadCraft (a key, a model, an account), `input` is what the job was sent.
 */
export type ProviderFailureRemedy = 'later' | 'operator' | 'input';

export interface ProviderFailure {
  readonly kind: ProviderFailureKind;
  readonly remedy: ProviderFailureRemedy;
  /** The row as the job gave it: one of the fixed sentences, safe to show. */
  readonly text: string;
}

const WAIT_AND_RETRY = 'Wait a few minutes, then try again.';

/** A literal sentence of the table, escaped for a pattern. */
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

interface Row {
  readonly kind: ProviderFailureKind;
  readonly remedy: ProviderFailureRemedy;
  readonly pattern: RegExp;
}

/** A row without placeholders: its problem and its hint, one space apart (`ProviderFailureMessage.text`). */
function row(
  kind: ProviderFailureKind,
  remedy: ProviderFailureRemedy,
  problem: string,
  hint: string,
): Row {
  return { kind, remedy, pattern: new RegExp(`^${literal(`${problem} ${hint}`)}$`, 'u') };
}

// `{timeout_seconds}` is a number as Python's `:g` writes it, `{attempts}` "1 attempt" or "N attempts".
const SECONDS = '[0-9]+(?:\\.[0-9]+)?(?:e[+-][0-9]+)?';
const ATTEMPTS = '[0-9]+ attempts?';

const ROWS: readonly Row[] = [
  row(
    'transient',
    'later',
    'The LLM provider stayed unavailable (rate limit, outage or timeout) after its own retries.',
    WAIT_AND_RETRY,
  ),
  row(
    'interrupted',
    'later',
    "The LLM provider's answer kept breaking off, even after it was retried.",
    WAIT_AND_RETRY,
  ),
  {
    kind: 'read_timeout',
    remedy: 'later',
    pattern: new RegExp(
      `^${literal('The LLM model did not finish its answer: the provider sent nothing for ')}${SECONDS}` +
        `${literal(' s, after ')}${ATTEMPTS}${literal('. ')}` +
        `${literal('Try again; if it stops the same way again, make the request smaller (fewer operations, a smaller selection).')}$`,
      'u',
    ),
  },
  row(
    'configuration',
    'operator',
    'The LLM provider does not accept the configuration: the API key is refused, a permission is missing, the model is unknown, or the account or the endpoint does not work.',
    'Fix the LLM provider settings (API key, model, account, endpoint), then try again.',
  ),
  row(
    'quota_exhausted',
    'operator',
    'The LLM provider account has no quota or credits left, or its billing or payment details have a problem.',
    'Top up the provider account or fix its billing and payment details (in its billing settings), then try again.',
  ),
  row(
    'spend_limit_reached',
    'operator',
    'The LLM provider account has reached its spend limit.',
    'Get a higher spend limit from the provider (a higher usage tier, or a limit increase requested in its console), or wait until it resets (the server log says when), then try again.',
  ),
  row(
    'request_rejected',
    'input',
    'The LLM provider rejected the request as invalid.',
    "Sending it again unchanged is rejected the same way: change the input, or read the provider's answer in the server log.",
  ),
  row(
    'context_overflow',
    'input',
    "The LLM provider rejected the request: it is larger than the model's context window.",
    'Make the input smaller (shorter or fewer items), or configure a model with a larger context window.',
  ),
  row(
    'model_not_built',
    'operator',
    "The LLM model cannot be built from its configuration: LLM_PROVIDER is unknown or no longer supported, the provider's API key is not set, the configured model is one LoadCraft does not know, the model does not accept its configured reasoning effort or cannot honour a pinned temperature at it, or the request timeout in config.yaml is not a positive number of seconds.",
    'Fix the LLM configuration (LLM_PROVIDER, its API key, the model and its reasoning effort, llm.request_timeout_seconds in config.yaml; the server log names the setting), then try again.',
  ),
  row(
    'output_budget_exhausted',
    'input',
    "The model's answer was cut off because the LLM output budget (max_tokens) is too small for it.",
    'Make the input smaller, or raise the LLM output budget (OPENAI_MAX_TOKENS when the provider is OpenAI), then try again.',
  ),
  row(
    'content_filtered',
    'input',
    "The LLM provider's content filter stopped the model's answer.",
    'Change the input the filter objects to (the server log names the stop the provider reported), then try again.',
  ),
  row(
    'answer_incomplete',
    'operator',
    "The LLM provider stopped the model's answer unfinished and gave no reason LoadCraft knows.",
    "The server log has the stop in the provider's words; LoadCraft has to learn that reason before the answer can be read. Report it.",
  ),
];

/** The row of the table the whole text of a failed job is, or undefined when it is anything else. */
export function providerFailure(text: string | null | undefined): ProviderFailure | undefined {
  if (text === null || text === undefined) return undefined;
  const found = ROWS.find((item) => item.pattern.test(text));
  return found === undefined ? undefined : { kind: found.kind, remedy: found.remedy, text };
}
