/**
 * Generated file - do not edit.
 * Source: catalog/katalog.json, module process. Regenerate with "npm run gen:tools" (from mcp/).
 */

import type { ToolMeta } from '../moduleTool.js';

/** `process_get_status`: Get the process state: step, next action, running operations, problems. Start here and after /clear. */
export const PROCESS_GET_STATUS = {
  name: 'process_get_status',
  module: 'process',
  full_name: 'mcp__plugin_loadcraft_lc__process_get_status',
  tier: 'core',
  audience: 'model',
  always_load: true,
  kind: 'composite',
  class: 'read',
  safety: 'read',
  secret: false,
  consent: {
    level: 1,
    level3_reason: null,
    by_argument: null,
    escalate_to_3: [],
    target_traffic: null,
    scope: null,
    cost: null,
    card: null,
    resolve: [],
    snapshot: false,
    follow_ups: [],
    freeze: [],
    max_items: null,
  },
  undo: {
    reversible: null,
    ways: [],
    reason: null,
  },
  log: {
    args: 'detail={detail} view={view}',
    result: 'step {step}; {pending} pending, {running} running, {problems} problems',
  },
  route: null,
  description:
    'Get the process state: step, next action, running operations, problems. Start here and after /clear.',
  operations: [
    {
      operationId: 'get_meta_api_v1_meta_get',
      method: 'GET',
      path: '/api/v1/meta',
    },
    {
      operationId: 'readiness_ready_get',
      method: 'GET',
      path: '/ready',
    },
    {
      operationId: 'liveness_health_get',
      method: 'GET',
      path: '/health',
    },
    {
      operationId: 'get_current_principal_api_v1_auth_me_get',
      method: 'GET',
      path: '/api/v1/auth/me',
    },
    {
      operationId: 'get_auth_session_api_v1_auth_session_get',
      method: 'GET',
      path: '/api/v1/auth/session',
    },
    {
      operationId: 'list_api_tokens_api_v1_auth_api_tokens_get',
      method: 'GET',
      path: '/api/v1/auth/api-tokens',
    },
  ],
  also_calls: [
    'get_project_api_v1_projects__project_id__get',
    'get_project_stats_api_v1_projects__project_id__stats_get',
    'get_setup_status_api_v1_projects__project_id__setup_status_get',
  ],
  channels: [],
  state_reads: [
    'step',
    'ids',
    'choices',
    'steps',
    'operations',
    'problems',
    'log',
    'selfCheckViews',
    'pending',
  ],
  state_writes: ['problems', 'ids.env_id'],
  next_steps: [],
  pending_operations: null,
  requires_capability: null,
  requires_user_interaction: false,
  views: [
    {
      detail: 'flows',
      item: 'FlowListItem',
      page: {
        default: 20,
        max: 100,
      },
      args: ['offset', 'limit'],
      ref: 'suggestions:list:flows:<project_id>',
    },
    {
      detail: 'runs',
      item: 'RunListItem',
      page: {
        default: 20,
        max: 100,
      },
      args: ['offset', 'limit'],
      ref: 'suggestions:list:runs:<project_id>',
    },
  ],
  arguments: null,
  shows_content: null,
  install_allow: true,
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    override_reason: null,
  },
  known_debt: null,
} as const satisfies ToolMeta;

/** `process_wait`: Wait on a running operation by handle; returns the starting tool's result, or the handle again when the call times out. */
export const PROCESS_WAIT = {
  name: 'process_wait',
  module: 'process',
  full_name: 'mcp__plugin_loadcraft_lc__process_wait',
  tier: 'core',
  audience: 'model',
  always_load: true,
  kind: 'process',
  class: 'read',
  safety: 'read',
  secret: false,
  consent: {
    level: 1,
    level3_reason: null,
    by_argument: null,
    escalate_to_3: [],
    target_traffic: null,
    scope: null,
    cost: null,
    card: null,
    resolve: [],
    snapshot: false,
    follow_ups: [],
    freeze: [],
    max_items: null,
  },
  undo: {
    reversible: null,
    ways: [],
    reason: null,
  },
  log: {
    args: '{handle}',
    result: '{handle}: {status}',
  },
  route: null,
  description:
    "Wait on a running operation by handle; returns the starting tool's result, or the handle again when the call times out.",
  operations: [],
  also_calls: [],
  channels: [
    'projectSetup',
    'refine',
    'batch',
    'flowGeneration',
    'har',
    'describe',
    'scenario',
    'healthCheck',
    'gatlingFeeder',
    'gatlingExecution',
    'gatlingExecutionLive',
    'analysis',
    'testTypes',
    'execution',
    'payloadGen',
  ],
  state_reads: ['operations', 'pending'],
  state_writes: ['operations', 'steps', 'problems', 'pending'],
  next_steps: [],
  pending_operations: null,
  requires_capability: null,
  requires_user_interaction: false,
  views: null,
  arguments: null,
  shows_content: null,
  install_allow: true,
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    override_reason: null,
  },
  known_debt: null,
} as const satisfies ToolMeta;

/** `process_cancel`: Cancel a running operation by its handle (a load run also by its id); what was already built is kept. */
export const PROCESS_CANCEL = {
  name: 'process_cancel',
  module: 'process',
  full_name: 'mcp__plugin_loadcraft_lc__process_cancel',
  tier: 'core',
  audience: 'model',
  always_load: true,
  kind: 'atomic',
  class: 'write',
  safety: 'write',
  secret: false,
  consent: {
    level: 1,
    level3_reason: null,
    by_argument: {
      when: 'uchwyt wskazuje trwający przebieg obciążeniowy albo funkcjonalny (każdy wołający: zgodę daje pytanie serwera)',
      level: 3,
      why: 'stop',
      card: {
        title: 'Stop run {handle}',
        fields: [
          {
            label: 'Run',
            from: 'handle',
            source: 'args',
          },
          {
            label: 'Elapsed',
            from: '(from the last reading)',
            source: 'resolve',
          },
          {
            label: 'Requests sent',
            from: '(from the last reading)',
            source: 'resolve',
          },
        ],
        cost: 'the run ends now; its partial results are kept',
      },
    },
    escalate_to_3: [],
    target_traffic: null,
    scope: null,
    cost: null,
    card: null,
    resolve: [
      {
        card: 'alt',
        via: 'get',
        operationId:
          'get_execution_api_v1_projects__project_id__gatling_executions__execution_id__get',
        method: 'GET',
        path: '/api/v1/projects/{project_id}/gatling/executions/{execution_id}',
        provides: 'elapsed time and request counter of a load run',
        protected: false,
        hash: ['id', 'status'],
        volatile: ['elapsed', 'requests_sent'],
      },
      {
        card: 'alt',
        via: 'get',
        operationId: 'get_execution_api_v1_projects__project_id__executions__execution_id__get',
        method: 'GET',
        path: '/api/v1/projects/{project_id}/executions/{execution_id}',
        provides: 'elapsed time and request counter of a functional run',
        protected: false,
        hash: ['id', 'status'],
        volatile: ['elapsed', 'requests_sent'],
      },
    ],
    snapshot: true,
    follow_ups: [],
    freeze: [
      {
        path: 'ids.run_id',
        arg: 'run_id',
        explicit: true,
      },
      {
        path: 'ids.functional_run_id',
        arg: 'retry_of',
        explicit: true,
      },
      {
        path: 'ids.har_session_id',
        arg: 'har_session_id',
        explicit: true,
      },
    ],
    max_items: null,
  },
  undo: {
    reversible: 'no',
    ways: [],
    reason: 'a cancelled operation cannot be resumed; what was built is kept',
  },
  log: {
    args: '{handle}',
    result: '{handle}: cancelled',
  },
  route: null,
  description:
    'Cancel a running operation by its handle (a load run also by its id); what was already built is kept.',
  operations: [
    {
      operationId:
        'cancel_refine_api_v1_projects__project_id__flow_suggestions_refine__job_id__cancel_post',
      method: 'POST',
      path: '/api/v1/projects/{project_id}/flow-suggestions/refine/{job_id}/cancel',
    },
    {
      operationId:
        'cancel_scenario_api_v1_projects__project_id__scenario_from_description_runs__run_id__cancel_post',
      method: 'POST',
      path: '/api/v1/projects/{project_id}/scenario-from-description/runs/{run_id}/cancel',
    },
    {
      operationId:
        'cancel_har_session_api_v1_projects__project_id__har__har_session_id__cancel_post',
      method: 'POST',
      path: '/api/v1/projects/{project_id}/har/{har_session_id}/cancel',
    },
    {
      operationId:
        'cancel_execution_api_v1_projects__project_id__gatling_executions__execution_id__cancel_post',
      method: 'POST',
      path: '/api/v1/projects/{project_id}/gatling/executions/{execution_id}/cancel',
    },
    {
      operationId:
        'cancel_scenario_generation_api_v1_projects__project_id__gatling_scenarios_generate_async__run_id__cancel_post',
      method: 'POST',
      path: '/api/v1/projects/{project_id}/gatling/scenarios/generate-async/{run_id}/cancel',
    },
    {
      operationId:
        'cancel_scenario_regenerate_api_v1_projects__project_id__gatling_scenarios__scenario_id__regenerate_async__run_id__cancel_post',
      method: 'POST',
      path: '/api/v1/projects/{project_id}/gatling/scenarios/{scenario_id}/regenerate-async/{run_id}/cancel',
    },
    {
      operationId:
        'cancel_execution_api_v1_projects__project_id__executions__execution_id__cancel_post',
      method: 'POST',
      path: '/api/v1/projects/{project_id}/executions/{execution_id}/cancel',
    },
  ],
  also_calls: ['get_active_executions_api_v1_gatling_executions_active_get'],
  channels: ['flowGeneration', 'healthCheck'],
  state_reads: [
    'operations',
    'ids.run_id',
    'ids.functional_run_id',
    'ids.har_session_id',
    'pending',
  ],
  state_writes: ['operations', 'steps', 'pending'],
  next_steps: [],
  pending_operations: null,
  requires_capability: null,
  requires_user_interaction: true,
  views: null,
  arguments: null,
  shows_content: null,
  install_allow: false,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    override_reason: null,
  },
  known_debt: null,
} as const satisfies ToolMeta;

/** `process_set_choices`: Set user decisions (flow method, journeys, traffic split, environment, load profile, run target) that module tools use as defaults. */
export const PROCESS_SET_CHOICES = {
  name: 'process_set_choices',
  module: 'process',
  full_name: 'mcp__plugin_loadcraft_lc__process_set_choices',
  tier: 'core',
  audience: 'model',
  always_load: true,
  kind: 'atomic',
  class: 'write',
  safety: 'write',
  secret: false,
  consent: {
    level: 1,
    level3_reason: null,
    by_argument: null,
    escalate_to_3: [],
    target_traffic: null,
    scope: null,
    cost: null,
    card: null,
    resolve: [],
    snapshot: false,
    follow_ups: [],
    freeze: [],
    max_items: null,
  },
  undo: {
    reversible: 'yes',
    ways: [
      {
        tool: 'process_set_choices',
        how: 'the previous values (kept in the log entry)',
        for: 'update',
      },
    ],
    reason: null,
  },
  log: {
    args: '{keys}',
    result: '{changed}',
  },
  route: null,
  description:
    'Set user decisions (flow method, journeys, traffic split, environment, load profile, run target) that module tools use as defaults.',
  operations: [],
  also_calls: [],
  channels: [],
  state_reads: ['choices'],
  state_writes: ['choices'],
  next_steps: [],
  pending_operations: null,
  requires_capability: null,
  requires_user_interaction: false,
  views: null,
  arguments: [
    {
      name: 'choices',
      type: 'object',
      from_state: null,
      required: true,
      doc: 'The choices to set, grouped as the process state groups them (flows, scenario, run, data, functional); null clears a field.',
    },
  ],
  shows_content: null,
  install_allow: false,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    override_reason: null,
  },
  known_debt: null,
} as const satisfies ToolMeta;
