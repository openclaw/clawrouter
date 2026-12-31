export function compatibilityRepository(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const slug = value.trim();
  return /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?\/(?!\.{1,2}$)[a-zA-Z0-9_.-]{1,100}$/.test(slug) ? slug : null;
}

export type CheckResult = "passed" | "failed" | "pending" | "unverified";

export type CodexCheck = {
  version: string;
  job: number;
  attempt: number;
  routing: CheckResult;
  steering: CheckResult;
  files: CheckResult;
};

export type CompatibilityReport = {
  repository: string;
  checkedAt: string;
  latest: string | null;
  run: number;
  attempt: number;
  sha: string;
  startedAt: string;
  inProgress: boolean;
  checks: CodexCheck[];
};
