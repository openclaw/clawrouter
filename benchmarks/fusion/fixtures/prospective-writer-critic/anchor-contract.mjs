import { readFileSync } from 'node:fs';
import { applyAnchoredEdits, createAnchoredEditSchema } from '../../../../scripts/fusion-anchored-edits.mjs';

const task = { editPaths: ['index.js'] };
const mode = process.argv[2];
if (mode === 'schema') {
  console.log(JSON.stringify(createAnchoredEditSchema(task)));
} else if (mode === 'apply') {
  const { original, digest, patch } = JSON.parse(readFileSync(0, 'utf8'));
  let content = null;
  if (patch && Object.keys(patch).length === 1 && Object.hasOwn(patch, 'edits')) {
    try {
      const [file] = applyAnchoredEdits(task, [{ path: 'index.js', content: original }],
        { 'index.js': digest }, patch.edits);
      content = file.content;
    } catch (error) {
      // Source identity and infrastructure errors invalidate the experiment.
      if (error.code !== 'ERR_ASSERTION' || error.message.includes('digest')) throw error;
    }
  }
  console.log(JSON.stringify(content));
} else {
  throw new Error('expected schema or apply');
}
