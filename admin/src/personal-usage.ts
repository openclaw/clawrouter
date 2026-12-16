import type { UsageCostClass, UsageCostLane, UsageCostSummary, UsageGroupBy } from '../../shared/usage-report';

export const costClasses: UsageCostClass[] = ['calculated', 'fixed', 'estimated', 'upper_bound', 'partial', 'unknown', 'no_charge'];
export const costLanes: UsageCostLane[] = ['api', 'subscription', 'unattributed'];
export const costClassLabel: Record<UsageCostClass, string> = { calculated: 'Calculated', fixed: 'Fixed tariff', estimated: 'Estimate', upper_bound: 'Upper bound', partial: 'Partial', unknown: 'Unknown price', no_charge: 'No charge' };
export const laneLabel: Record<UsageCostLane, string> = { api: 'API', subscription: 'Subscription', unattributed: 'Unattributed' };
export type UsageFilters = Record<'model' | 'provider' | 'key' | 'status' | 'costClass' | 'lane', string>;
export interface PersonalUsageQuery { rollingDays?: 7 | 30; from: string; to: string; timezone: string; groupBy: UsageGroupBy; filters: UsageFilters }
export interface UsageKeyName { credentialId: string; name?: string | null }
export function usageKeyLabel(keyId: string | null, keys: readonly UsageKeyName[] = []): string {
  if (keyId === null) return 'Dashboard session';
  const name = keys.find(key => key.credentialId === keyId)?.name?.trim();
  return name ? name + ' · ' + keyId : keyId;
}
/** Page-local anchors do not assume ledger event IDs are globally unique or URI-safe. */
export function usageEventAnchor(page: number, index: number): string { return 'usage-event-' + page + '-' + index; }
export function usageGroupLabel(groupBy: UsageGroupBy, value: string | null): string {
  return value ?? (groupBy === 'key' ? 'Dashboard session' : 'Unattributed');
}
export const emptyFilters: UsageFilters = { model: '', provider: '', key: '', status: '', costClass: '', lane: '' };
export function usageMoney(micros: number | null): string {
  if (micros === null) return 'Unknown';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(micros / 1_000_000);
}
export function costCell(costs: UsageCostSummary[], lane: UsageCostLane, classes: UsageCostClass[]): string {
  const values = costs.filter(cost => cost.lane === lane && classes.includes(cost.costClass));
  if (!values.length) return '—';
  const calls = values.reduce((sum, value) => sum + value.calls, 0);
  if (classes.includes('unknown')) return calls + ' calls · price unknown';
  if (classes.includes('no_charge')) return calls + ' calls · no charge';
  return usageMoney(values.reduce((sum, value) => sum + value.amountMicros, 0)) + ' · ' + calls + ' calls';
}
