/** Dependency-free: the module is bundled into the mod as well as the server. */

/** Kinds accepted by the `process_wait` tool. */
export const OPERATION_KINDS = [
  'setup_analysis',
  'refine',
  'batch_generation',
  'flow_generation',
  'har_generation',
  'har_split',
  'scenario_generation',
  'self_check',
  'record_run',
  'test_run',
  'analysis',
  'account_provision',
  'drift_check',
  'test_types_generation',
  'functional_run',
  'payload_generation',
  'dataset_generation',
] as const;
export type OperationKindName = (typeof OPERATION_KINDS)[number];
