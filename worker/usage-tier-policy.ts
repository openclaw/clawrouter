import type { ReportSql } from "./usage-report-store.ts";

export function usageTierEmergency(sql: ReportSql): boolean {
  return (sql.databaseSize ?? 0) >= 9.25 * 1024 ** 3;
}

export function usageTierActive(sql: ReportSql, now: number): boolean {
  return now >= usageTierActivation(sql);
}

export function usageTierActivation(sql: ReportSql): number {
  if (usageTierEmergency(sql)) return 0;
  return Number(
    [...sql.exec("SELECT activate_ms FROM usage_tier_transition WHERE id = 1")][0].activate_ms,
  );
}
