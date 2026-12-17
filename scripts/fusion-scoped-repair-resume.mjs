import {createHash} from 'node:crypto';
import {readFile, realpath, stat} from 'node:fs/promises';
import {resolve, sep} from 'node:path';

const hash = value => createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const fail = () => { throw new Error('invalid_scoped_resume'); };
const digests = files => Object.fromEntries(files.map(file => [file.path, hash(file.content)]));
const sameDigests = (left, right) => object(left) && Object.keys(left).length === Object.keys(right).length
  && Object.keys(right).every(key => Object.hasOwn(left, key) && left[key] === right[key]);

export async function readScopedRepairResume({directory, originals, contextFiles, budget}) {
  try {
    const root = await realpath(directory);
    if (!(await stat(root)).isDirectory()) fail();
    const hashes = {};
    const read = async name => {
      const path = await realpath(resolve(root, name));
      if (!path.startsWith(root.endsWith(sep) ? root : root + sep)) fail();
      const info = await stat(path);
      if (!info.isFile() || info.size > 8 * 1024 * 1024) fail();
      const bytes = await readFile(path);
      if (bytes.length > 8 * 1024 * 1024) fail();
      hashes[name] = hash(bytes);
      return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
    };
    const inputs = await read('inputs.json'), result = await read('result.json'), ledger = await read('ledger.json');
    const sourceDigests = digests(originals), contextDigests = digests(contextFiles);
    if (inputs?.version !== 1 || !sameDigests(inputs.sourceDigests, sourceDigests)
      || !sameDigests(inputs.contextDigests, contextDigests) || !sameDigests(result?.sourceDigests, sourceDigests)
      || result.passed !== false || result.files !== null || !object(result.failedCandidate)
      || !Array.isArray(result.failedCandidate.files)) fail();
    const files = result.failedCandidate.files;
    if (files.length !== originals.length || new Set(files.map(file => file?.path)).size !== files.length
      || files.some(file => !object(file) || Object.keys(file).sort().join(',') !== 'content,path'
        || !Object.hasOwn(sourceDigests, file.path) || typeof file.content !== 'string')
      || files.reduce((size, file) => size + Buffer.byteLength(file.content), 0) > 524288) fail();
    const prior = ledger?.budget;
    if (ledger?.version !== 1 || ledger.blocked !== false || !object(prior)
      || Object.keys(prior).sort().join(',') !== 'campaignBudgetMicros,priorCostMicros,trialBudgetMicros'
      || !Object.values(prior).every(count) || !prior.trialBudgetMicros
      || prior.trialBudgetMicros > prior.campaignBudgetMicros - prior.priorCostMicros
      || !Array.isArray(ledger.attempts) || ledger.attempts.length > 10000) fail();
    let total = 0;
    for (const attempt of ledger.attempts) {
      if (!object(attempt) || !count(attempt.costMicros) || !count(attempt.reservationMicros)
        || attempt.costMicros > attempt.reservationMicros) fail();
      total += attempt.costMicros;
      if (!count(total)) fail();
    }
    const spent = prior.priorCostMicros + total;
    if (!count(spent) || total > prior.trialBudgetMicros || spent > prior.campaignBudgetMicros
      || ledger.spentOrReservedMicros !== spent || result.costMicros !== total
      || budget.priorCostMicros < spent) fail();
    const candidateDigests = digests(files);
    return {candidate: {files, expectedDigests: candidateDigests},
      provenance: {inputSha256: hashes, spentOrReservedMicros: spent, candidateDigests}};
  } catch {
    fail();
  }
}
