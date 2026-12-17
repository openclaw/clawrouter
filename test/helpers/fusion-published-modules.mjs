import { readFile } from 'node:fs/promises';

// Historical result hashes identify the source used for those runs, not HEAD.
const workflowSha = 'ce10ffe437e351229bb3469591a8e7868f49ba23c68ad47c603fa18d9522308d';
const anchoredSha = 'e032f3e9f25e2533d75f65e5451c4eb67bc63cd4edb767ee50b5ee5af4f1e94f';
export function readPublishedModule(name, sha) {
  const frozen = {
    'fusion-verified-workflow.mjs': { sha: workflowSha, directory: workflowSha },
    'fusion-review-comparison.mjs': { sha: 'f56eb031c18a47ea48a4c2f5953a298b1fe0d5111e34215cda69b5141770f206', directory: workflowSha },
    'fusion-anchored-edits.mjs': { sha: anchoredSha, directory: anchoredSha },
  };
  const entry = frozen[name];
  const path = entry && entry.sha === sha
    ? `../fixtures/fusion/runtime/${entry.directory}/${name}` : `../../scripts/${name}`;
  return readFile(new URL(path, import.meta.url));
}
