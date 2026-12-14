// `project_set_profile` (module project): sets chosen fields of the bound project's profile and keeps the others.
// The name, the description, the class, the consent level, the annotations and the card and log templates are the
// catalog's (meta.generated.ts); this file holds the input, the reads, the write and the view.
// Consent: level 2, on the kit's card (docs/consent-card.md): the first call reads the profile and makes the card
// (each field with its current and its new value, nothing written); the repeat with the same arguments asks the
// person in the question the call ends with, and only their yes writes. There is no `confirm`: the strict schema refuses it.
// A profile or fields changed since the card is a new card. The previous values are kept in the log entry, so the
// change can be undone by the same tool.
// Arguments (the catalog's): fields (object, required): the profile fields to set, each with its contract's values.

import { canonical } from '../../consent/confirmCard.js';
import { ToolError } from '../../errors.js';
import type { ToolContext } from '../../context.js';
import {
  cardViewSetProfile,
  renderSetProfile,
  type FieldChange,
  type ProfileCardFacts,
  type ProfileSetData,
} from '../../render/views/projectProfile.js';
import { createResolver } from '../../resolve/handles.js';
import { masked } from '../moduleCall.js';
import { moduleTool } from '../moduleTool.js';
import { strictFields } from './environments.js';
import { PROJECT_SET_PROFILE } from './meta.generated.js';
import { nothingToSet, planProfile, SETTABLE, writeProfile } from './profile.js';

const FIELDS_HINT =
  'send profile fields only: app_architecture, api_protocol, auth_method, auth_token_endpoint, ' +
  'graphql_endpoint, has_* flags, uses_csrf, self_check_enabled, idp_domains, ' +
  'known_third_party_domains, additional_notes';

const fields = strictFields(FIELDS_HINT, {
  app_architecture: SETTABLE.app_architecture.optional().describe('How the client is built.'),
  api_protocol: SETTABLE.api_protocol.optional(),
  auth_method: SETTABLE.auth_method.optional().describe('How users sign in.'),
  auth_token_endpoint: SETTABLE.auth_token_endpoint
    .optional()
    .describe('Path of the sign-in request that returns the token; null clears it.'),
  graphql_endpoint: SETTABLE.graphql_endpoint.optional(),
  has_async_operations: SETTABLE.has_async_operations.optional(),
  has_file_uploads: SETTABLE.has_file_uploads.optional(),
  has_mfa: SETTABLE.has_mfa.optional(),
  has_multi_tenant: SETTABLE.has_multi_tenant.optional(),
  has_pagination: SETTABLE.has_pagination.optional(),
  has_presigned_urls: SETTABLE.has_presigned_urls.optional(),
  has_sse: SETTABLE.has_sse.optional(),
  has_websockets: SETTABLE.has_websockets.optional(),
  uses_csrf: SETTABLE.uses_csrf.optional(),
  self_check_enabled: SETTABLE.self_check_enabled.optional(),
  idp_domains: SETTABLE.idp_domains.optional().describe('Domains of the identity providers.'),
  known_third_party_domains: SETTABLE.known_third_party_domains.optional(),
  additional_notes: SETTABLE.additional_notes.optional(),
}).refine((value) => Object.values(value).some((item) => item !== undefined), {
  message: 'send at least one profile field',
});

/** A value as the card and the result show it: every text in it masked, its secrets registered. */
function shownValue(ctx: ToolContext, value: unknown): unknown {
  if (typeof value === 'string') return masked(ctx, value);
  if (Array.isArray(value)) return value.map((item) => shownValue(ctx, item));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, shownValue(ctx, item)]),
    );
  }
  return value;
}

/** The values of the fields as the person is shown them: the current ones are the backend's text, the new ones the model's. */
const shownChanges = (ctx: ToolContext, changes: readonly FieldChange[]): FieldChange[] =>
  changes.map((item) => ({
    field: item.field,
    current: shownValue(ctx, item.current),
    value: shownValue(ctx, item.value),
  }));

/** What the card froze: the same masked values on every call, so the frozen card still matches the repeat. */
const shownFacts = (ctx: ToolContext, facts: ProfileCardFacts): ProfileCardFacts => ({
  ...facts,
  changes: shownChanges(ctx, facts.changes),
});

export const projectSetProfile = moduleTool(PROJECT_SET_PROFILE, {
  title: 'Set fields of the profile of a LoadCraft project',
  input: {
    fields: fields.describe('The profile fields to set, with their new values; the others stay.'),
  },
  async card(ctx, args) {
    const project = await createResolver(ctx).project();
    const plan = await planProfile(ctx, project, args.fields);
    if (plan.facts.n === 0) {
      const none = nothingToSet(plan);
      return {
        ...none,
        unchanged: { ...none.unchanged, changes: shownChanges(ctx, none.unchanged.changes) },
      };
    }
    return { facts: shownFacts(ctx, plan.facts) };
  },
  cardView: cardViewSetProfile,
  async run(ctx, args, facts) {
    const project = await createResolver(ctx).project();
    const plan = await planProfile(ctx, project, args.fields);
    // what the yes was given to is what is written: a profile or fields changed since is a new card
    if (canonical(shownFacts(ctx, plan.facts)) !== canonical(facts)) {
      throw new ToolError('project_profile_changed', { params: { name: project.name } });
    }
    const done = await writeProfile(ctx, project, plan);
    return { ...done, data: { ...done.data, changes: shownChanges(ctx, done.data.changes) } };
  },
  render: (data: ProfileSetData, t) => renderSetProfile(data, t),
});
