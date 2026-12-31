import { pathToFileURL } from 'node:url';
import { createApi } from './deploy-train-api.mjs';
import { versionId } from './deploy-train-policy.mjs';

export function deploymentReadback(deployment) {
  if (!Array.isArray(deployment?.versions) || !deployment.versions.length) throw new Error('Deployment allocation missing');
  return {
    id: versionId(deployment.id),
    versions: deployment.versions.map(({ version_id, percentage }) => {
      if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) throw new Error('Invalid deployment percentage');
      return { version_id: versionId(version_id), percentage };
    }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(deploymentReadback(await createApi().latest())));
}
