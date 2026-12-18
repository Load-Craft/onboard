// `providerFailure`: the rows of LoadCraft's table of provider failures (`PROVIDER_FAILURE_MESSAGES`
// in `backend/domain/messages/provider_errors.py`), recognised only as a whole job text.

import { describe, expect, it } from 'vitest';

import { providerFailure } from '../../src/api/providerFailure.js';

// Each row as `user_failure_message` hands it out: the problem, one space, the hint.
const ROWS = [
  [
    'transient',
    'later',
    'The LLM provider stayed unavailable (rate limit, outage or timeout) after its own retries. Wait a few minutes, then try again.',
  ],
  [
    'interrupted',
    'later',
    "The LLM provider's answer kept breaking off, even after it was retried. Wait a few minutes, then try again.",
  ],
  [
    'read_timeout',
    'later',
    'The LLM model did not finish its answer: the provider sent nothing for 1.5 s, after 1 attempt. Try again; if it stops the same way again, make the request smaller (fewer operations, a smaller selection).',
  ],
  [
    'configuration',
    'operator',
    'The LLM provider does not accept the configuration: the API key is refused, a permission is missing, the model is unknown, or the account or the endpoint does not work. Fix the LLM provider settings (API key, model, account, endpoint), then try again.',
  ],
  [
    'quota_exhausted',
    'operator',
    'The LLM provider account has no quota or credits left, or its billing or payment details have a problem. Top up the provider account or fix its billing and payment details (in its billing settings), then try again.',
  ],
  [
    'spend_limit_reached',
    'operator',
    'The LLM provider account has reached its spend limit. Get a higher spend limit from the provider (a higher usage tier, or a limit increase requested in its console), or wait until it resets (the server log says when), then try again.',
  ],
  [
    'request_rejected',
    'input',
    "The LLM provider rejected the request as invalid. Sending it again unchanged is rejected the same way: change the input, or read the provider's answer in the server log.",
  ],
  [
    'context_overflow',
    'input',
    "The LLM provider rejected the request: it is larger than the model's context window. Make the input smaller (shorter or fewer items), or configure a model with a larger context window.",
  ],
  [
    'model_not_built',
    'operator',
    "The LLM model cannot be built from its configuration: LLM_PROVIDER is unknown or no longer supported, the provider's API key is not set, the configured model is one LoadCraft does not know, the model does not accept its configured reasoning effort or cannot honour a pinned temperature at it, or the request timeout in config.yaml is not a positive number of seconds. Fix the LLM configuration (LLM_PROVIDER, its API key, the model and its reasoning effort, llm.request_timeout_seconds in config.yaml; the server log names the setting), then try again.",
  ],
  [
    'output_budget_exhausted',
    'input',
    "The model's answer was cut off because the LLM output budget (max_tokens) is too small for it. Make the input smaller, or raise the LLM output budget (OPENAI_MAX_TOKENS when the provider is OpenAI), then try again.",
  ],
  [
    'content_filtered',
    'input',
    "The LLM provider's content filter stopped the model's answer. Change the input the filter objects to (the server log names the stop the provider reported), then try again.",
  ],
  [
    'answer_incomplete',
    'operator',
    "The LLM provider stopped the model's answer unfinished and gave no reason LoadCraft knows. The server log has the stop in the provider's words; LoadCraft has to learn that reason before the answer can be read. Report it.",
  ],
] as const;

describe('providerFailure', () => {
  it.each(ROWS)('recognises the %s row', (kind, remedy, text) => {
    expect(providerFailure(text)).toEqual({ kind, remedy, text });
  });

  it.each([
    ['nothing', undefined],
    ['an empty text', ''],
    ['an exception text', 'database is locked'],
    ['a row with text after it', `${ROWS[0][2]} key=order-example`],
    ['a row with text before it', `Traceback: ${ROWS[0][2]}`],
    ['a row on two lines', ROWS[0][2].replace('. Wait', '.\nWait')],
    ['a read timeout with no number', ROWS[2][2].replace('1.5 s', 'x s')],
  ])('is no row for %s', (_name, text) => {
    expect(providerFailure(text)).toBeUndefined();
  });
});
