// `project_set_profile`: sets chosen fields of the bound project's profile and keeps the others.
// The first call is a consent card (the fields with their current and new values, nothing
// written); the repeat opens the dialog of the client, and only the person's yes there writes them.
// The previous values are kept in the log entry, so the change can be undone by the same tool.

import * as z from 'zod';

import { canonical } from '../consent/confirmCard.js';
import { ToolError } from '../errors.js';
import { defineTool } from '../registry.js';
import {
  cardViewSetProfile,
  renderSetProfile,
  type ProfileCardFacts,
  type ProfileSetData,
} from '../render/views/projectProfile.js';
import { runOnACard, viewOfCarded } from './kit/consent.js';
import { PROJECT_SET_PROFILE } from './project/meta.generated.js';
import { createResolver } from '../resolve/handles.js';
import { nothingToSet, planProfile, SETTABLE, writeProfile } from './project/profile.js';
import { strictFields } from './project/environments.js';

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

const input = z.strictObject({
  fields: fields.describe('The profile fields to set, with their new values.'),
});

export const projectSetProfile = defineTool({
  name: 'project_set_profile',
  title: 'Set fields of the profile of a LoadCraft project',
  description:
    'Set fields of the project profile (architecture, auth, protocol, flags); other fields are ' +
    'kept. Changes how flows are generated. The first call writes nothing: it returns a card ' +
    'with the current and the new values for the user; call it again with the same fields: the user ' +
    'is then asked in a dialog of the client, and only their yes writes. Other fields or a profile ' +
    'changed since is a new card. Use it to correct the fields the setup analysis was unsure of.',
  input,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  run: (ctx, args) =>
    runOnACard(
      PROJECT_SET_PROFILE,
      {
        async card(cardCtx, cardArgs) {
          const project = await createResolver(cardCtx).project();
          const plan = await planProfile(cardCtx, project, cardArgs.fields);
          if (plan.facts.n === 0) return nothingToSet(plan);
          return { facts: plan.facts };
        },
        cardView: cardViewSetProfile,
        async run(runCtx, runArgs, facts) {
          const project = await createResolver(runCtx).project();
          const plan = await planProfile(runCtx, project, runArgs.fields);
          // what the yes was given to is what is written: a profile or fields changed since is a new card
          if (facts === null || canonical(plan.facts) !== canonical(facts)) {
            throw new ToolError('project_profile_changed', { params: { name: project.name } });
          }
          return writeProfile(runCtx, project, plan);
        },
      },
      ctx,
      args,
    ),
  render: viewOfCarded<ProfileCardFacts, ProfileSetData>(cardViewSetProfile, renderSetProfile),
});
