// Public diagnostic vocabulary for the synthetic-only setup, never error text.
export const fixtureSetupStages = ['claim', 'policy', 'credential', 'connection', 'grant_primary', 'grant_alternate', 'ready', 'alarm'] as const;
export const fixtureSetupErrors = ['worker_not_found', 'overloaded', 'retryable', 'unclassified'] as const;
export const fixtureSetupStageHeader = 'x-clawrouter-fixture-setup-stage';
export const fixtureSetupErrorHeader = 'x-clawrouter-fixture-setup-error';
export type FixtureSetupStage = typeof fixtureSetupStages[number];
export function fixtureSetupFailure(error: unknown): typeof fixtureSetupErrors[number] {
  if (!error || typeof error !== 'object') return 'unclassified';
  const value = error as { message?: unknown; overloaded?: unknown; retryable?: unknown };
  if (value.overloaded === true) return 'overloaded';
  if (value.message === 'Worker not found.') return 'worker_not_found';
  if (value.retryable === true) return 'retryable';
  return 'unclassified';
}
