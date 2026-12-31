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
  checkedAt: string;
  latest: string | null;
  run: number;
  attempt: number;
  sha: string;
  startedAt: string;
  inProgress: boolean;
  checks: CodexCheck[];
};
