import { readFile } from 'node:fs/promises';

// Historical result hashes identify the source used for those runs, not HEAD.
const workflowSha = 'ce10ffe437e351229bb3469591a8e7868f49ba23c68ad47c603fa18d9522308d';
export function readPublishedModule(name, sha) {
  const frozen = { 'fusion-verified-workflow.mjs': workflowSha,
    'fusion-review-comparison.mjs': 'f56eb031c18a47ea48a4c2f5953a298b1fe0d5111e34215cda69b5141770f206' };
  const path = frozen[name] === sha
    ? `../fixtures/fusion/runtime/${workflowSha}/${name}` : `../../scripts/${name}`;
  return readFile(new URL(path, import.meta.url));
}
